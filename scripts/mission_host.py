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
    def __init__(self, *, voice=False, drill=False):
        self.voice, self.drill = voice, drill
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
        self.show("准备测试窗口  /  Preparing")

    def stage(self, name):
        self.show({"editor": "新建记事本  /  Notepad", "browser": "打开无痕页  /  Private Chrome",
                   "observing": "核对窗口  /  Checking", "closing": "完成核验  /  Verified"}[name])
        print(json.dumps(dict(stage=name, voice_test=self.drill and name == "observing")), flush=True)

    def show(self, label):
        import win32gui as gui
        require(not self.stop.is_set(), "cancelled")
        if self.window:
            mode = "合成语音演练 · Mic off" if self.drill else "麦克风开启 · 说「停止」 / Mic on" if self.voice else "Mic off"
            gui.SetWindowText(self.window, f"SkydiveKit    |    {label}    |    {self.step} 步 / steps    ·    {self.requests} 请求 / calls    |    {mode}    |    Esc 或键鼠接管 / Take over")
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
            self.show({"click": "页面更新 / Page updated", "switch": "窗口确认 / Window verified",
                       "type": "文字核验 / Text verified", "done": "核对结果 / Checking result"}[event])
        print(json.dumps(dict(progress=True, event=event, requests=self.requests)), flush=True)

    def release_delay(self, guard):
        # The approval click counts as input. Arm the takeover listener first
        # so another user action during this settling period cancels the run.
        deadline = self.begin + 3.3
        while time.monotonic() < deadline:
            guard.check()
            self.stop.wait(.04)
        guard.check()
