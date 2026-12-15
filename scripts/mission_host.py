"""Host lifetime, local progress strip and display geometry for supervised tasks."""
import ctypes as c
import json
import os
import threading
import time

from mission_loop import Stop, require


def placements(work):
    x, y, right, bottom = work
    w, h = right-x, bottom-y
    require(w >= 1560 and h >= 870, "work_area_too_small")
    # Coordinates are physical work-area pixels, including negative origins.
    page_w, page_h = min(900, w - 706), min(890, h - 72)
    page_x = x + min(30, (w - page_w - 640) // 4)
    page_y = y + min(42, (h - 52 - page_h) // 2)
    editor_x = page_x + page_w + min(40, (w - page_w - 630) // 3)
    editor_w = min(680, right - editor_x - 16)
    editor_h = min(780, page_h - 20)
    editor_y = page_y + min(42, page_h - editor_h)
    return ((page_x, page_y, page_w, page_h), (editor_x, editor_y, editor_w, editor_h),
            (page_x, bottom - 46, editor_x + editor_w - page_x, 36))


class SessionLock:
    """Never allow two supervised runs to drive the same Windows logon session."""
    def __enter__(self):
        self.dll = c.WinDLL("kernel32", use_last_error=True)
        self.dll.CreateMutexW.restype = c.c_void_p
        self.handle = self.dll.CreateMutexW(None, 0, "Local\\SkydiveKit-Mission-Session-v1")
        if not self.handle or c.get_last_error() == 183:
            if self.handle:
                self.dll.CloseHandle(c.c_void_p(self.handle))
            raise Stop("task_already_running")
        return self

    def __exit__(self, *_):
        self.dll.CloseHandle(c.c_void_p(self.handle))


class Host:
    def __init__(self):
        self.stop = threading.Event()
        self.window = None
        self.requests = 0
        self.step = 0
        self.begin = time.monotonic()

        def pipe():
            # Any byte, pipe error or host exit revokes permission.
            try:
                os.read(0, 1)
            except OSError:
                pass
            finally:
                self.stop.set()

        threading.Thread(target=pipe, daemon=True).start()

    def open(self, work):
        import win32con as wc
        import win32gui as gui
        style = wc.WS_EX_TOOLWINDOW | wc.WS_EX_TOPMOST | wc.WS_EX_NOACTIVATE
        self.window = gui.CreateWindowEx(style, "STATIC", "", wc.WS_POPUP | 1 | 0x200,
                                         *placements(work)[2], 0, 0, 0, None)
        require(self.window, "progress_unavailable")
        gui.ShowWindow(self.window, wc.SW_SHOWNOACTIVATE)
        self.show("Preparing windows")

    def show(self, label):
        import win32gui as gui
        require(not self.stop.is_set(), "cancelled")
        if self.window:
            gui.SetWindowText(self.window, f"SkydiveKit    /    {label}    /    {self.step} actions verified    /    {self.requests} requests    /    Esc or any input to stop")
            gui.UpdateWindow(self.window)
            gui.PumpWaitingMessages()

    def close(self):
        if self.window:
            import win32gui as gui
            gui.DestroyWindow(self.window)
            self.window = None

    def progress(self, event):
        if event == "request":
            self.requests += 1
            self.show("DeepSeek Flash")
        else:
            if event != "done":
                self.step += 1
            self.show({"click": "Page change confirmed", "switch": "Window verified",
                       "type": "Text verified", "done": "Checking final result"}[event])
        print(json.dumps(dict(progress=True, event=event, requests=self.requests)), flush=True)

    def release_delay(self, guard):
        # The approval click counts as input. Arm the takeover listener first
        # so another user action during this settling period cancels the run.
        deadline = self.begin + 3.3
        while time.monotonic() < deadline:
            guard.check()
            self.stop.wait(.04)
        guard.check()
