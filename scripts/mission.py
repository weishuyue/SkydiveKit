"""SkydiveKit Windows task lab. No access to existing tabs or user documents."""
import time

# Include module loading and argument parsing in the worker's elapsed time.
SCRIPT_START = time.monotonic()

import argparse
import ctypes
import getpass
import hashlib
import json
import os
from pathlib import Path
import queue
import re
import secrets
import shutil
import subprocess
import sys
import threading
from contextlib import ExitStack

sys.path.insert(0, str(Path(__file__).resolve().parent))
from mission_guard import Guard, GuardUnavailable
from mission_loop import Stop, elapsed, require, run
from mission_windows import Desktop, preflight, root
from mission_host import Host, MissionTiming, SessionLock, placements


def clean_environment():
    keep = ("SYSTEMROOT", "WINDIR", "SYSTEMDRIVE", "USERPROFILE", "PROGRAMDATA",
            "PROGRAMFILES", "PROGRAMFILES(X86)", "PROGRAMW6432", "PATHEXT", "PATH",
            "LOCALAPPDATA", "APPDATA", "TEMP", "TMP", "COMSPEC", "HOMEDRIVE",
            "HOMEPATH", "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS")
    return {k: v for k, v in os.environ.items() if k.upper() in keep}


class Child:
    def __init__(self, command, env, check, label):
        self.check, self.label = check, label
        self.process = subprocess.Popen(command, cwd=root, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                        stderr=subprocess.DEVNULL, env=env, creationflags=subprocess.CREATE_NO_WINDOW)
        self.responses = queue.Queue()
        threading.Thread(target=self._receive, daemon=True).start()

    def _receive(self):
        try:
            while line := self.process.stdout.readline(4 * 1024 * 1024):
                self.responses.put(json.loads(line))
        finally:
            self.responses.put(None)

    def ask(self, data=None, timeout=8):
        self.check()
        if data is not None:
            self.process.stdin.write(json.dumps(data, ensure_ascii=False).encode("utf-8") + b"\n")
            self.process.stdin.flush()
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            self.check()
            try:
                value = self.responses.get(timeout=.04)
            except queue.Empty:
                continue
            self.check()
            require(type(value) is dict, self.label + "_exited")
            if self.label == "browser" and "error" in value:
                # The helper returns fixed error labels only.
                safe = re.sub("[^a-z_]", "", value["error"].lower().replace(" ", "_"))[:48]
                raise Stop("browser_" + safe)
            return value
        raise Stop(self.label + "_timeout")

    def close(self):
        try:
            if self.label == "planner" and self.process.poll() is None:
                self.process.terminate()
            self.process.stdin.close()
            self.process.wait(timeout=6)
        except (OSError, subprocess.TimeoutExpired):
            if self.process.poll() is None:
                self.process.terminate()


def credential(use_vault):
    if use_vault:
        import win32cred
        blob = win32cred.CredRead("SkydiveKit/DeepSeek/Flash", win32cred.CRED_TYPE_GENERIC, 0)["CredentialBlob"]
        key = blob.decode("utf-16le") if isinstance(blob, bytes) else blob
    else:
        require(sys.stdin.isatty(), "no_protected_prompt")
        key = getpass.getpass("DeepSeek key (hidden): ")
    require(key.strip(), "empty_credential")
    return key.strip()


def main(args, report, timing):
    if args.hosted:
        print(json.dumps(timing.snapshot()), flush=True)
    runner = None
    if args.live and not args.voice_drill:
        require(args.planner and args.sha256 and args.approve_lab, "explicit_authorization_required")
        runner = args.planner.resolve()
        require(runner.name.lower() == "mission.exe" and
                hashlib.sha256(runner.read_bytes()).hexdigest() == args.sha256.lower(), "unverified_planner")
        report["planner_sha256"] = args.sha256.lower()
        key = credential(args.credential_manager)
    clean = clean_environment()
    node = shutil.which("node.exe")
    require(node, "missing_node")
    env = {**clean, **{k: os.environ[k] for k in ("CHROME_PATH", "NODE_PATH") if k in os.environ}}
    require(ctypes.windll.user32.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4)), "dpi_failed")
    # Give a terminal user a moment to release Enter. Never restart a run
    # after a guard trips, including during window setup.
    if sys.stdin.isatty():
        print("Release the keyboard and mouse. Starting the idle check in 4 seconds.", flush=True)
        time.sleep(4)
    with ExitStack() as stack, timing:
        stack.enter_context(SessionLock())
        require(not (args.voice_drill or args.voice_active) or args.hosted, "voice_unavailable")
        host = Host(timing, voice=args.voice_active, drill=args.voice_drill,
                    from_harness=args.from_harness) if args.hosted else None
        guard = stack.enter_context(Guard(host.stop if host else None))
        if host:
            host.release_delay(guard)
        cfg = preflight(args.display)
        seed = args.seed or secrets.token_hex(4)
        require(re.fullmatch("[a-f0-9]{8}", seed), "seed_format")
        report["seed"] = seed
        print("Display verified, input idle. Esc or any physical input stops the run.", flush=True)
        if host:
            stack.callback(host.close)
            host.open(cfg[1])
        desk = Desktop(guard, args.display, cfg, timing=timing, pump=host.pump if host else None)
        timing.mark("editor_start")
        if host:
            host.stage("editor")
        desk.editor(clean)
        timing.mark("editor_ready")
        print("New isolated editor bound.", flush=True)
        x, y, w, h = placements(cfg[1])[0]
        timing.mark("browser_start")
        if host:
            host.stage("browser")
        browser = Child([node, str(root / "scripts/mission-browser.cjs"), str(x), str(y), seed, str(w), str(h)],
                        env, desk.check, "browser")
        stack.callback(browser.close)
        ready = browser.ask(timeout=16)
        require(ready.get("ready") and ready.get("title") == "SkydiveKit Lab " + seed, "browser_not_ready")
        timing.mark("browser_ready")
        if host:
            host.publish()
        desk.bind(browser, ready)
        timing.mark("bound")
        report["incognito"] = True
        print("Private browser bound. Window checks enabled.", flush=True)
        ids = ready["ids"]
        require(len(ids) == 9 and all(re.fullmatch("[A-Z]{2}-[0-9]{3}", id_) for id_ in ids), "invalid_fixture")
        if args.goal:
            ids_in_goal = re.findall(r"[A-Z]{2}-[0-9]{3}", args.goal)
            require(len(ids_in_goal) == 1 and ids_in_goal[0] in ids and len(args.goal) <= 250, "unknown_parcel")
            parcel, goal = ids_in_goal[0], args.goal
        else:
            parcel = secrets.choice(ids)
            goal = f"Find the collection code for parcel {parcel} and write only that code in Notepad."
        report["parcel"] = parcel
        if host:
            host.stage("observing")
            if args.voice_drill:
                # Real bindings, synthetic local speech. Deliberately unreachable
                # planner and dispatch even when the recognizer fails or hangs.
                deadline = time.monotonic() + 10
                while time.monotonic() < deadline:
                    desk.check()
                    host.stop.wait(.02)
                raise Stop("voice_test_timeout")
        if not runner:
            frame = desk.observe()
            require(frame.revision == 0 and frame.png, "invalid_first_frame")
            report["outcome"] = "preflight_only"
            return
        desk.check()
        require(hashlib.sha256(runner.read_bytes()).hexdigest() == args.sha256.lower(), "planner_changed")
        planner = Child([str(runner)], {**clean, "DEEPSEEK_API_KEY": key}, desk.check, "planner")
        del key
        stack.callback(planner.close)
        report["task_started"] = True
        def propose(request):
            answer = planner.ask(request, timeout=34)
            status = answer.get("error")
            if status in ("blocked", "invalid_request", "invalid_image", "provider_error"):
                raise Stop(status)
            return answer
        def progress(event):
            # The loop emits these events only after dispatch AND verification.
            if event in ("click", "switch", "type"):
                timing.mark("first_action")
            if host:
                host.progress(event)

        start = time.monotonic()
        try:
            note = run(desk, propose, goal, parcel, report["attempts"], args.max_calls,
                       progress=progress)
        finally:
            report["task_ms"] = elapsed(start)
        desk.check()
        final = desk.observe()
        require(final.note == note == final.state["code"] and final.state["selected"] == parcel,
                "final_verification_failed")
        timing.mark("readback")
        if host:
            host.stage("closing")
        desk.check()
    # A cancellation or cleanup error must never leak a success result.
    require(not host or not host.stop.is_set(), "cancelled")
    report.update(outcome="verified", readback=note)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--display", type=int, required=True, help="Display number with 1560 x 870 available pixels")
    parser.add_argument("--hosted", action="store_true", help="Require supervisor pipe and enable progress strip")
    parser.add_argument("--from-harness", action="store_true", help="Label a hosted request as originating in Harness")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--voice-drill", action="store_true")
    mode.add_argument("--voice-active", action="store_true")
    parser.add_argument("--seed", help="Use eight lowercase hex digits to reproduce a lab layout")
    parser.add_argument("--goal", help="One short instruction for a synthetic parcel, no personal data")
    parser.add_argument("--planner", type=Path)
    parser.add_argument("--sha256", help="Independently verified SHA-256 of mission.exe")
    parser.add_argument("--live", action="store_true")
    parser.add_argument("--approve-lab", action="store_true", help="Authorize billable DeepSeek requests and scoped real input")
    parser.add_argument("--credential-manager", action="store_true", help="Use the existing SkydiveKit/DeepSeek/Flash Windows credential")
    parser.add_argument("--max-calls", type=int, choices=range(1, 13), default=10)
    args = parser.parse_args()
    report = dict(outcome="stopped", attempts=[])
    timing = MissionTiming(SCRIPT_START)
    try:
        main(args, report, timing)
    except (Stop, GuardUnavailable) as exc:
        report["reason"] = str(exc)
    except (Exception, KeyboardInterrupt) as exc:
        # Do not serialize exception text, paths, titles, images or provider output.
        import traceback
        frames = traceback.extract_tb(exc.__traceback__)
        report["reason"] = ("input_interlock" if type(exc) is RuntimeError and
                            str(exc) == "Mission stopped by input guard" else type(exc).__name__)
        # pywin32's exception class is just "error". Never expose exception
        # strings or file names to the renderer or a requesting plugin.
        number = getattr(exc, "winerror", None)
        if type(exc).__name__ == "error" or number is not None:
            report["reason"] = {5: "setup_access_denied", 1400: "window_gone",
                                1460: "setup_timeout"}.get(number, "setup_window_error")
        report["location"] = [f"{f.name}:{f.lineno}" for f in frames if Path(f.filename).name.startswith("mission")]
    if "reason" in report:
        timing.mark("stopped")
        report["outcome"] = "stopped"
    report.update(timing.snapshot())
    report["elapsed_ms"] = report["sent_ms"]
    print(json.dumps(report, ensure_ascii=True), flush=True)
    sys.exit(1 if report["outcome"] == "stopped" else 0)
