"""Host lifetime, local progress strip and display geometry for supervised tasks."""
import ctypes as c
import json
import os
import threading
import time

from mission_loop import Stop, require


class MissionTiming:
    """First occurrences, in cumulative ms since this Python script started."""
    def __init__(self, start, clock=time.monotonic):
        self.start, self.clock = start, clock
        self.milestones = {}

    def elapsed(self):
        return round((self.clock() - self.start) * 1000)

    def mark(self, name):
        if name not in self.milestones:
            self.milestones[name] = self.elapsed()

    def snapshot(self):
        # Rust aligns the first sent_ms with its approval clock once. No
        # absolute clock values, window details or missing-stage estimates.
        fields = dict(sent_ms=self.elapsed())
        if self.milestones:
            fields["milestones"] = self.milestones.copy()
        return fields

    def __enter__(self):
        return self

    def __exit__(self, exc_type, *_):
        # The outer ExitStack may spend seconds closing child processes.
        if exc_type is not None:
            self.mark("stopped")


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
    def __init__(self, timing, *, voice=False, drill=False, from_harness=False):
        self.timing = timing
        self.origin = "Harness" if from_harness else "Desktop"
        self.voice, self.drill = voice, drill
        self.stop = threading.Event()
        self.window = self.button = self.font = self.atom = None
        self.requests = 0
        self.step = 0

        def pipe():
            # Any byte, pipe error or host exit revokes permission.
            try:
                os.read(0, 1)
            except OSError:
                pass
            finally:
                self.stop.set()

        threading.Thread(target=pipe, daemon=True).start()

    def _window_proc(self, hwnd, message, wparam, lparam):
        import win32con as wc
        import win32gui as gui
        if message == wc.WM_MOUSEACTIVATE:
            return wc.MA_NOACTIVATE
        # Physical input already trips Guard, even during a blocked request.
        # Handle native Stop and Close directly as additional one-way signals.
        if message == wc.WM_CLOSE or (message == wc.WM_COMMAND and self.button
                and lparam == self.button and wparam >> 16 == wc.BN_CLICKED):
            self.stop.set()
            return 0
        return gui.DefWindowProc(hwnd, message, wparam, lparam)

    def open(self, work):
        import win32api as api
        import win32con as wc
        import win32gui as gui
        cls = gui.WNDCLASS()
        cls.hInstance = self.instance = api.GetModuleHandle(None)
        cls.lpszClassName = "SkydiveKitMissionStrip"
        cls.lpfnWndProc = self._window_proc
        cls.hbrBackground = wc.COLOR_BTNFACE + 1
        cls.hCursor = gui.LoadCursor(0, wc.IDC_ARROW)
        self.atom = gui.RegisterClass(cls)
        style = wc.WS_EX_TOOLWINDOW | wc.WS_EX_TOPMOST | wc.WS_EX_NOACTIVATE
        x, y, width, height = placements(work)[2]
        self.window = gui.CreateWindowEx(style, cls.lpszClassName, "SkydiveKit", wc.WS_POPUP | wc.WS_CLIPCHILDREN,
                                         x, y, width, height, 0, 0, self.instance, None)
        child = wc.WS_CHILD | wc.WS_VISIBLE
        self.label = gui.CreateWindowEx(0, "STATIC", "", child | wc.SS_CENTERIMAGE | wc.SS_CENTER,
                                        0, 0, width - 156, height, self.window, 1, self.instance, None)
        self.button = gui.CreateWindowEx(wc.WS_EX_NOACTIVATE, "BUTTON", "停止 / Stop · Esc", child | wc.BS_PUSHBUTTON,
                                         width - 152, 3, 144, height - 6, self.window, 2, self.instance, None)
        require(self.window and self.label and self.button, "progress_unavailable")
        # The layout is in physical pixels, including on scaled displays.
        font = gui.LOGFONT()
        font.lfHeight, font.lfFaceName = -16, "Microsoft YaHei UI"
        self.font = gui.CreateFontIndirect(font)
        for control in (self.label, self.button):
            gui.SendMessage(control, wc.WM_SETFONT, self.font, 1)
        gui.ShowWindow(self.window, wc.SW_SHOWNOACTIVATE)
        self.show("准备测试窗口  /  Preparing")

    def stage(self, name):
        self.show({"editor": "新建记事本  /  Notepad", "browser": "打开无痕页  /  Private Chrome",
                   "observing": "核对窗口  /  Checking", "closing": "完成核验  /  Verified"}[name])
        self.publish(stage=name, voice_test=self.drill and name == "observing")

    def publish(self, **fields):
        print(json.dumps({**fields, **self.timing.snapshot()}), flush=True)

    def strip_text(self, label):
        mode = ("合成语音 · Mic off" if self.drill else
                "本机麦克风 · Mic on" if self.voice else "麦克风关 · Mic off")
        uploads = f"DeepSeek Flash · 请求 Calls {self.requests}" if self.requests else "未上传 · No upload"
        return (f"SkydiveKit · {self.origin}   |   Chrome → 记事本 / Notepad   |   {mode}   |   "
                f"{uploads}   |   {self.step} 步 Steps · {label}   |   键鼠接管 / Take over")

    def pump(self):
        import win32gui as gui
        if gui.PumpWaitingMessages():
            self.stop.set()
        require(not self.stop.is_set(), "cancelled")

    def show(self, label):
        import win32gui as gui
        require(not self.stop.is_set(), "cancelled")
        if self.window:
            gui.SetWindowText(self.label, self.strip_text(label))
            gui.UpdateWindow(self.label)
            self.pump()

    def close(self):
        import win32gui as gui
        if self.window:
            gui.DestroyWindow(self.window)
            self.window = None
        if self.font:
            gui.DeleteObject(self.font)
            self.font = None
        if self.atom:
            gui.UnregisterClass(self.atom, self.instance)
            self.atom = None

    def progress(self, event):
        if event == "request":
            self.requests += 1
            self.show("上传测试图 / Uploading")
        else:
            if event != "done":
                self.step += 1
            self.show({"click": "页面更新 / Page updated", "switch": "窗口确认 / Window verified",
                       "type": "文字核验 / Text verified", "done": "核对结果 / Checking result"}[event])
        self.publish(progress=True, event=event, requests=self.requests)

    def release_delay(self, guard):
        # Hooks are now armed. Even a brief press/release during imports
        # invalidates approval. Never transmit the timestamp to children.
        import win32api as api
        approved = os.environ.pop("SKYDIVE_APPROVAL_TICK", "")
        require(approved.isascii() and approved.isdecimal() and len(approved) <= 10,
                "guard_unresponsive")
        guard.check()
        tick = api.GetLastInputInfo() & 0xffffffff
        require(tick == int(approved), "input_interlock")
        # Count time already spent starting up toward the 3 s idle check.
        idle_ms = (api.GetTickCount() - tick) & 0xffffffff
        deadline = time.monotonic() + max(0, 3300 - idle_ms) / 1000
        while time.monotonic() < deadline:
            guard.check()
            self.stop.wait(.04)
        guard.check()
