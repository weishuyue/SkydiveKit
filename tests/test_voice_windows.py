"""Opt-in integration checks against the installed offline Windows zh-CN engine.

From PowerShell set $env:SKYDIVEKIT_TEST_SPEECH='1' and run
python -I -B tests/test_voice_windows.py -v. No microphone or playback.
"""
from contextlib import contextmanager
import json
import os
from pathlib import Path
from queue import Empty, Queue
import subprocess
import sys
from threading import Thread
import unittest


ROOT = Path(__file__).resolve().parents[1]
WORKER = ROOT / "scripts" / "voice-windows.ps1"
OPT_IN = sys.platform == "win32" and os.environ.get("SKYDIVEKIT_TEST_SPEECH") == "1"


@contextmanager
def run_voice(mode=None):
    if mode not in (None, "DemoStart", "DemoStop", "DemoArmed"):
        raise ValueError("Synthetic fixtures only")
    # Match the desktop launcher's restricted environment. Keep stdin open.
    system = Path(os.environ["SystemRoot"]) / "System32"
    keys = ("SystemRoot", "WINDIR", "SystemDrive", "USERPROFILE", "LOCALAPPDATA",
            "APPDATA", "ProgramFiles", "ProgramData", "TEMP", "TMP", "COMSPEC",
            "PROCESSOR_ARCHITECTURE", "NUMBER_OF_PROCESSORS")
    env = {k: os.environ[k] for k in keys if k in os.environ}
    env["PATH"] = str(system)
    args = [str(system / "WindowsPowerShell/v1.0/powershell.exe"), "-NoLogo",
            "-NoProfile", "-NonInteractive", "-File", str(WORKER)]
    if mode:
        args.extend(["-Mode", mode])
    with subprocess.Popen(args, env=env, cwd=ROOT, stdin=subprocess.PIPE,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                          creationflags=subprocess.CREATE_NO_WINDOW) as child:
        lines = Queue()

        def read():
            for line in child.stdout:
                lines.put(line)
            lines.put(None)

        thread = Thread(target=read, daemon=True)
        thread.start()
        try:
            yield child, lines
        finally:
            if not child.stdin.closed:
                child.stdin.close()
            try:
                child.wait(3)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait(5)
            thread.join(2)


@unittest.skipUnless(OPT_IN, "Set SKYDIVEKIT_TEST_SPEECH=1 on Windows with zh-CN speech")
class WindowsSpeech(unittest.TestCase):
    def event(self, lines, event, reason=None):
        row = lines.get(timeout=24)
        self.assertIsNotNone(row, "Worker exited before emitting an event")
        expected = {"event": event}
        if reason is not None:
            expected["reason"] = reason
        self.assertEqual(json.loads(row), expected)

    def exited(self, child, lines, code=0):
        self.assertEqual(child.wait(timeout=5), code)
        self.assertIsNone(lines.get(timeout=2), "Stale or duplicate event")
        self.assertEqual(child.stderr.read(), b"")

    def test_no_implicit_microphone(self):
        with run_voice() as (child, lines):
            self.event(lines, "error", "voice_mode_required")
            self.exited(child, lines, 1)

    def test_local_start_wave(self):
        with run_voice("DemoStart") as (child, lines):
            self.event(lines, "ready")
            self.event(lines, "start")
            self.exited(child, lines)

    def test_local_stop_wave(self):
        with run_voice("DemoStop") as (child, lines):
            self.event(lines, "ready")
            self.event(lines, "stop")
            self.exited(child, lines)

    def test_rehearsal_waits_for_go(self):
        with run_voice("DemoArmed") as (child, lines):
            self.event(lines, "ready")
            with self.assertRaises(Empty):
                lines.get(timeout=.4)
            child.stdin.write(b"go\n")
            child.stdin.flush()
            self.event(lines, "stop")
            self.exited(child, lines)

    def test_supervisor_exit_revokes_pending_wave(self):
        with run_voice("DemoArmed") as (child, lines):
            self.event(lines, "ready")
            child.stdin.close()
            self.exited(child, lines)

    def test_unexpected_input_revokes_pending_wave(self):
        with run_voice("DemoArmed") as (child, lines):
            self.event(lines, "ready")
            child.stdin.write(b"grant\n")
            child.stdin.flush()
            self.event(lines, "error", "voice_pipe_invalid")
            self.exited(child, lines, 1)


if __name__ == "__main__":
    unittest.main()
