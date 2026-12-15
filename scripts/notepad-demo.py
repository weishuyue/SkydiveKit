"""Interactive Windows lab. Only the disposable Notepad document is eligible.
Requires Python 3.10+, pywin32, psutil and Pillow. No desktop-wide screenshots.
"""
import argparse
import base64
import ctypes
import hashlib
import io
import json
import os
import pathlib
import queue
import secrets
import subprocess
import sys
import threading
import time

import psutil
import win32con
import win32gui as gui
import win32process
from PIL import Image, ImageChops

user = ctypes.WinDLL("user32", use_last_error=True)
user.SetThreadDpiAwarenessContext(ctypes.c_void_p(-4))
ROOT = pathlib.Path(__file__).resolve().parents[1]
STEPS = ["", "你好世界", "你好世", "你好世！"]


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def pid_of(hwnd):
    return win32process.GetWindowThreadProcessId(hwnd)[1]


def cancelled():
    return bool(user.GetAsyncKeyState(0x1B) & 0x8000)


def launch(reuse=False):
    # Accept only a new process or a dedicated previous instance of this lab.
    previous = {p.pid for p in psutil.process_iter(["name"]) if (p.info["name"] or "").lower() == "notepad.exe"}
    folder = ROOT / ".local" / "notepad"
    folder.mkdir(exist_ok=True, parents=True)
    known = {file.stem for file in folder.glob("SkydiveKit-????????????????.txt")}
    other_editors = []
    def lab_instance(h, _):
        if gui.IsWindowVisible(h) and gui.GetClassName(h) == "Notepad":
            title = gui.GetWindowText(h).removeprefix("*").lstrip()
            if title.split(" ", 1)[0].removesuffix(".txt") in known:
                previous.discard(pid_of(h))
            else:
                other_editors.append(h)
        return True
    gui.EnumWindows(lab_instance, None)
    require(not other_editors, "Please use a dedicated Notepad session without personal windows")
    if reuse:
        files = sorted(folder.glob("SkydiveKit-????????????????.txt"), key=lambda f:f.stat().st_mtime_ns)
        require(files and files[-1].stat().st_size == 0, "Expected a blank probe document")
        path = files[-1]
    else:
        path = folder / ("SkydiveKit-" + secrets.token_hex(8) + ".txt")
        with path.open("xb"):
            pass
        env = {k: v for k, v in os.environ.items() if k.upper() not in {"DEEPSEEK_API_KEY", "OPENAI_API_KEY"}}
        command = pathlib.Path(os.environ["SystemRoot"]) / "System32" / "notepad.exe"
        subprocess.Popen([str(command), str(path)], env=env)
    limit = time.monotonic() + 25
    stage = "window discovery"
    activated = False
    while time.monotonic() < limit:
        time.sleep(0.2)
        require(not cancelled(), "Stopped")
        candidates = []
        def inspect(h, _):
            if gui.IsWindowVisible(h) and gui.GetClassName(h) == "Notepad" and gui.GetWindowText(h).startswith(path.stem):
                candidates.append(h)
            return True
        gui.EnumWindows(inspect, None)
        if len(candidates) != 1:
            continue
        hwnd = candidates[0]
        stage = "process verification"
        pid = pid_of(hwnd)
        if (not reuse and pid in previous) or psutil.Process(pid).name().lower() != "notepad.exe":
            continue
        if not gui.GetWindowText(hwnd).startswith(path.stem):
            continue
        controls = []
        stage = "editor discovery"
        gui.EnumChildWindows(hwnd, lambda h, _: controls.append(h) or True, None)
        edits = [h for h in controls if gui.GetClassName(h).lower() in ("edit", "richeditd2dpt", "richedit50w")
                 and pid_of(h) == pid and gui.IsWindowVisible(h)]
        if len(edits) == 1:
            stage = "foreground activation"
            # Restore only our pristine lab window, at most once. Once observation
            # starts, any loss of focus cancels the run instead of reacquiring it.
            if gui.GetForegroundWindow() != hwnd and not activated:
                require(gui.SendMessage(edits[0], win32con.WM_GETTEXTLENGTH, 0, 0) == 0, "Not empty")
                activated = True
                gui.ShowWindow(hwnd, win32con.SW_MINIMIZE)
                time.sleep(0.35)
                if gui.GetWindowText(hwnd).startswith(path.stem) and pid_of(hwnd) == pid:
                    gui.ShowWindow(hwnd, win32con.SW_RESTORE)
                    time.sleep(0.5)
            if gui.GetForegroundWindow() != hwnd and activated:
                user.SetForegroundWindow(ctypes.c_void_p(hwnd))
                time.sleep(0.2)
            if gui.GetForegroundWindow() != hwnd:
                continue
            # Center the disposable window on one monitor, away from taskbars.
            width = min(1100, user.GetSystemMetrics(0) - 96)
            height = min(720, user.GetSystemMetrics(1) - 160)
            require(width >= 720 and height >= 420, "Insufficient desktop space")
            gui.SetWindowPos(hwnd, win32con.HWND_TOP, (user.GetSystemMetrics(0)-width)//2,
                             (user.GetSystemMetrics(1)-height)//2, width, height, win32con.SWP_SHOWWINDOW)
            time.sleep(1.1)
            return (hwnd, pid, edits[0], path)
    raise RuntimeError("No isolated foreground Notepad editor at " + stage)


def verify(target, expected):
    hwnd, pid, edit, path = target
    require(not cancelled() and gui.GetForegroundWindow() == hwnd, "Focus lost or cancelled")
    require(pid_of(hwnd) == pid == pid_of(edit) and gui.IsChild(hwnd, edit), "Invalid window owner")
    title = gui.GetWindowText(hwnd).removeprefix("*").lstrip()
    require(title.startswith(path.stem) and gui.IsWindowVisible(edit), "Document changed")
    require(gui.SendMessage(edit, win32con.WM_GETTEXTLENGTH, 0, 0) == len(expected), "Unexpected text length")
    buf = ctypes.create_unicode_buffer(32)
    user.SendMessageW(ctypes.c_void_p(edit), win32con.WM_GETTEXT, len(buf), ctypes.byref(buf))
    require(buf.value == expected, "Text verification failed")
    require(gui.GetForegroundWindow() == hwnd and not cancelled(), "Focus changed")


def probe(reuse):
    target = launch(reuse)
    verify(target, "")
    hwnd, pid, edit, path = target
    x, y, right, bottom = gui.GetWindowRect(edit)
    print("Verified empty document, new process and editor", gui.GetClassName(edit), right-x, bottom-y)
    # A pristine document in this exact window is safe to close after probing.
    verify(target, "")
    gui.PostMessage(hwnd, win32con.WM_CLOSE, 0, 0)


def authorize():
    """Only the test binary receives the secret. No command line values or .env files."""
    import tkinter as tk
    from tkinter import ttk
    root = tk.Tk()
    root.title("SkydiveKit · DeepSeek Flash")
    root.resizable(False, False)
    panel = ttk.Frame(root, padding=24)
    panel.grid()
    ttk.Label(panel, text="SkydiveKit  /  Windows 记事本测试", font=("Microsoft YaHei UI", 14, "bold")).grid(sticky="w")
    ttk.Label(panel, text="仅限新建的空白测试文档。最多 4 次 DeepSeek Flash 请求。\n"
              "只发送编辑区图片和对应指令。每步核验批准范围与实际文本。\n"
              "允许的动作：点击编辑区中部 → 输入「你好世界」 → 退格 → 输入「！」。\n"
              "切换窗口或按住 Esc 可中断。API 按用量计费。", justify="left").grid(sticky="w", pady=14)
    ttk.Label(panel, text="DeepSeek API Key  ·  仅用于本次进程，不写入文件").grid(sticky="w")
    entry = ttk.Entry(panel, width=56, show="●", exportselection=False)
    entry.grid(sticky="ew", pady=8)
    result = []
    def accept():
        value = entry.get().strip()
        if len(value) < 10 or any(ch.isspace() for ch in value):
            return
        result.append(value)
        entry.delete(0, "end")
        root.destroy()
    row = ttk.Frame(panel)
    row.grid(sticky="e", pady=8)
    ttk.Button(row, text="取消", command=root.destroy).pack(side="left", padx=8)
    ttk.Button(row, text="批准上述 4 步并开始", command=accept).pack(side="left")
    entry.focus_set()
    root.after(600000, root.destroy)
    root.mainloop()
    require(result, "No API test authorized")
    return result.pop()


def frame(value):
    data = base64.b64decode(value, validate=True)
    with Image.open(io.BytesIO(data)) as png:
        require(png.format == "PNG" and png.mode == "RGB", "Invalid frame")
        require(png.width * png.height <= 16 * 1024 * 1024, "Oversized frame")
        width, height = png.size
        png.verify()
    return data, width, height


def allowed(step, action, width, height):
    if step == 0:
        x, y = action.get("x"), action.get("y")
        return (type(x) is int and type(y) is int and action == {"kind": "click", "x": x, "y": y}
                and width // 4 <= x < 3 * width // 4 and height // 4 <= y < 3 * height // 4)
    return action == [None, {"kind": "type", "text": "你好世界"},
                      {"kind": "key", "key": "backspace"}, {"kind": "type", "text": "！"}][step]


def supervise(binary, mode, record, reuse, reference, approved_sha256=None):
    require(binary.is_file() and binary.name.lower() in {"notepad.exe", "skydivekit-notepad-test.exe"},
            "Select the compiled SkydiveKit test binary")
    require(binary.parent != pathlib.Path(os.environ["SystemRoot"]) / "System32", "Do not select Windows Notepad")
    if mode == "deepseek":
        require(not reuse, "Use a new test document with DeepSeek")
        require(reference and reference.is_dir(), "Review a recorded manual run and pass --reference DIRECTORY")
    if approved_sha256 is not None:
        # Noninteractive opt-in for this exact four-action test only. Both the
        # reviewed reference and an independently verified build are required.
        require(mode == "deepseek", "Hash approval requires DeepSeek mode")
        require(hashlib.sha256(binary.read_bytes()).hexdigest() == approved_sha256.lower(),
                "Test binary does not match the approved SHA-256")
        key = os.environ.pop("DEEPSEEK_API_KEY", "").strip()
        require(key, "No DeepSeek credential in this process")
    else:
        key = authorize() if mode == "deepseek" else None
    target = launch(reuse)
    verify(target, "")
    hwnd, pid, edit, path = target
    env = {k: v for k, v in os.environ.items() if k.upper() not in {"DEEPSEEK_API_KEY", "OPENAI_API_KEY"}}
    env.update(SKYDIVE_NOTE_HWND=str(hwnd), SKYDIVE_NOTE_PID=str(pid), SKYDIVE_NOTE_EDIT=str(edit),
               SKYDIVE_NOTE_NAME=path.name, SKYDIVE_NOTE_MODE=mode)
    if key:
        env["DEEPSEEK_API_KEY"] = key
    proc = subprocess.Popen([str(binary), "--ignored", "--exact", "notepad", "--nocapture", "--test-threads=1"],
                            stdin=subprocess.PIPE, stdout=subprocess.PIPE, env=env)
    del env, key
    events = queue.Queue()
    def read():
        for line in proc.stdout:
            if line.startswith(b"SKY "):
                events.put(line.decode("utf-8").strip().split(" ", 2)[1:])
        events.put(["END", ""])
    threading.Thread(target=read, daemon=True).start()

    def receive(expected):
        end = time.monotonic() + 100
        while time.monotonic() < end:
            require(gui.GetForegroundWindow() == hwnd and not cancelled(), "Cancelled or focus lost")
            try:
                kind, value = events.get(timeout=.05)
            except queue.Empty:
                continue
            require(kind == expected, "Test stopped while waiting for " + expected)
            return value
        raise RuntimeError("Timed out waiting for " + expected)

    def send(token):
        proc.stdin.write((token + "\n").encode("ascii"))
        proc.stdin.flush()

    trace = []
    try:
        for i, after in enumerate(STEPS):
            expected = "" if i == 0 else STEPS[i-1]
            before, w, h = frame(receive("FRAME"))
            verify(target, expected)
            require(w <= 4096 and h <= 2160, "Use a smaller editor")
            if mode == "deepseek":
                # The confirmed offline run constrains the whole crop before each upload.
                # Only a blinking caret may differ. Always send the fresh image.
                with Image.open(reference / f"{i+1}-before.png") as ref, Image.open(io.BytesIO(before)) as live:
                    require(ref.size == live.size and ref.mode == live.mode, "Reference size changed")
                    box = ImageChops.difference(ref, live).getbbox()
                    require(box is None or (box[2]-box[0] <= 3 and box[3]-box[1] <= 48),
                            "The live editor differs from the approved sample. Nothing sent for this step.")
            start = time.monotonic()
            send("SEND")
            action = json.loads(receive("PROPOSE"))
            ms = round((time.monotonic() - start) * 1000)
            require(allowed(i, action, w, h), "Rejected unexpected proposal")
            print(mode, i+1, "approved by fixture policy", json.dumps(action, ensure_ascii=False), flush=True)
            verify(target, expected)
            send("APPROVE")
            result, rw, rh = frame(receive("AFTER"))
            require((w, h) == (rw, rh), "Editor resized")
            verify(target, after)
            if i:
                require(result != before, "No visible edit")
            trace.append((before, result, {"mode": mode, "step": i+1, "proposal_ms": ms, "action": action,
                                           "verified_text": after, "size": [w,h]}))
            print("Verified", i+1, "editor characters", len(after), "proposal_ms", ms, flush=True)
            send("VERIFIED")
        require(proc.wait(timeout=8) == 0, "Driver did not complete")
    finally:
        if proc.poll() is None:
            proc.kill()
            proc.wait(timeout=5)
    if record:
        output = ROOT / ".local" / ("review-" + mode + "-" + secrets.token_hex(4))
        output.mkdir()
        for i, (before, result, _) in enumerate(trace):
            (output / f"{i+1}-before.png").write_bytes(before)
            (output / f"{i+1}-after.png").write_bytes(result)
        (output / "trace.json").write_text(json.dumps([e for _, _, e in trace], ensure_ascii=False, indent=2), "utf-8")
        print("Editor-only frames for local review:", output.name)
    print("PASS", mode, "4/4, verified via editor text and fresh images")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--probe", action="store_true")
    parser.add_argument("--reuse-probe", action="store_true")
    parser.add_argument("--binary", type=pathlib.Path)
    parser.add_argument("--mode", choices=["manual", "deepseek"], default="manual")
    parser.add_argument("--record", action="store_true", help="Keep editor-only images for private review")
    parser.add_argument("--reference", type=pathlib.Path, help="Inspected manual run with matching editor crops")
    parser.add_argument("--approve-four-steps-for-sha256", metavar="SHA256",
                        help="Authorize up to four billable DeepSeek calls for this verified test binary, "
                             "using DEEPSEEK_API_KEY. Only the four documented actions are allowed.")
    args = parser.parse_args()
    if args.probe:
        probe(args.reuse_probe)
    elif args.binary:
        supervise(args.binary.resolve(), args.mode, args.record, args.reuse_probe, args.reference,
                  args.approve_four_steps_for_sha256)
    else:
        parser.error("Specify --probe or --binary")
