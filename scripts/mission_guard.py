"""Short-lived input interlock for the supervised Windows lab.

The supervisor owns the permitted monitor, window, focus and content checks.
Use Guard on its dispatch thread. Call check() while waiting for the model.
Hooks run only inside the context and retain no user input.
"""
import ctypes as c
import secrets
import threading
import time


_DWORD, _WORD, _PTR = c.c_uint32, c.c_uint16, c.c_size_t
_HOOK = getattr(c, "WINFUNCTYPE", c.CFUNCTYPE)(c.c_ssize_t, c.c_int, _PTR, c.c_ssize_t)
_WINEVENT = getattr(c, "WINFUNCTYPE", c.CFUNCTYPE)(
    None, c.c_void_p, _DWORD, c.c_void_p, c.c_int32, c.c_int32, _DWORD, _DWORD)
_EVENT_SYSTEM_FOREGROUND = 0x0003
_WH_KEYBOARD_LL, _WH_MOUSE_LL = 13, 14
_KEY_INJECTED, _MOUSE_INJECTED = 0x10, 0x01
_MOVE_ABSOLUTE_VIRTUAL = 0x0001 | 0x8000 | 0x4000
_LEFTDOWN, _LEFTUP = 0x0002, 0x0004
_UNICODE, _KEYUP = 0x0004, 0x0002
_STOP = "Mission stopped by input guard"
_PUMP_TIMEOUT = 0.75


class GuardUnavailable(RuntimeError):
    """Hook initialization, heartbeat or acknowledgement failed closed."""


class _Point(c.Structure):
    _fields_ = [("x", c.c_int32), ("y", c.c_int32)]


class _Message(c.Structure):
    _fields_ = [("hwnd", c.c_void_p), ("message", _DWORD), ("wParam", _PTR),
                ("lParam", c.c_ssize_t), ("time", _DWORD), ("pt", _Point), ("private", _DWORD)]


class _KeyboardHook(c.Structure):
    _fields_ = [("vkCode", _DWORD), ("_unused", _DWORD), ("flags", _DWORD),
                ("time", _DWORD), ("dwExtraInfo", _PTR)]


class _MouseHook(c.Structure):
    _fields_ = [("_unused", _DWORD * 3), ("flags", _DWORD), ("time", _DWORD),
                ("dwExtraInfo", _PTR)]


class _Keyboard(c.Structure):
    _fields_ = [("vk", _WORD), ("scan", _WORD), ("flags", _DWORD),
                ("time", _DWORD), ("dwExtraInfo", _PTR)]


class _Mouse(c.Structure):
    _fields_ = [("dx", c.c_int32), ("dy", c.c_int32), ("mouseData", _DWORD),
                ("flags", _DWORD), ("time", _DWORD), ("dwExtraInfo", _PTR)]


class _Payload(c.Union):
    _fields_ = [("mouse", _Mouse), ("key", _Keyboard)]


class _Input(c.Structure):
    _anonymous_ = ("payload",)
    _fields_ = [("kind", _DWORD), ("payload", _Payload)]


def _win32():
    if not hasattr(c, "WinDLL"):
        raise RuntimeError("The mission guard requires Windows")
    user, kernel = c.WinDLL("user32"), c.WinDLL("kernel32")
    ptr, integer = c.c_void_p, c.c_int

    def bind(fn, result, *args):
        fn.restype, fn.argtypes = result, args

    bind(kernel.GetModuleHandleW, ptr, c.c_wchar_p)
    bind(user.SetThreadDpiAwarenessContext, ptr, ptr)
    bind(user.SetWindowsHookExW, ptr, integer, _HOOK, ptr, _DWORD)
    bind(user.UnhookWindowsHookEx, integer, ptr)
    bind(user.SetWinEventHook, ptr, _DWORD, _DWORD, ptr, _WINEVENT, _DWORD, _DWORD, _DWORD)
    bind(user.UnhookWinEvent, integer, ptr)
    bind(user.GetForegroundWindow, ptr)
    bind(user.CallNextHookEx, c.c_ssize_t, ptr, integer, _PTR, c.c_ssize_t)
    bind(user.PeekMessageW, integer, c.POINTER(_Message), ptr, _DWORD, _DWORD, _DWORD)
    bind(user.MsgWaitForMultipleObjectsEx, _DWORD, _DWORD, ptr, _DWORD, _DWORD, _DWORD)
    bind(user.GetAsyncKeyState, c.c_short, integer)
    bind(user.GetSystemMetrics, integer, integer)
    bind(user.MonitorFromPoint, ptr, _Point, _DWORD)
    bind(user.GetPhysicalCursorPos, integer, c.POINTER(_Point))
    bind(user.SendInput, _DWORD, _DWORD, c.POINTER(_Input), integer)
    return user, kernel.GetModuleHandleW(None)


class Guard:
    """Single-use context. A stopped guard can never resume dispatch."""

    def __init__(self, cancelled=None):
        self._external = cancelled
        # Some Windows input paths echo only the low DWORD, even in a
        # 64-bit process. Use a positive random tag and require exact equality.
        self.tag = secrets.randbelow(0x7fffffff) + 1
        self._stopped = threading.Event()
        self._intervention = threading.Event()
        self._focus_lost = threading.Event()
        self._bind_requested = threading.Event()
        self._focus_ready = threading.Event()
        self._focus_lock = threading.Lock()
        self._foreground = self._alternate = self._expected = None
        self._switched = threading.Event()
        self._ready = threading.Event()
        self._ack = threading.Event()
        self._thread = threading.Thread(target=self._listen, name="mission-guard", daemon=True)
        self._heartbeat = 0.0
        self._clean = True
        self._owner = None

    def __enter__(self):
        if self._owner is not None:
            raise RuntimeError("Use a new guard for each mission")
        self._owner = threading.current_thread()
        self._user, self._module = _win32()
        self._dpi = self._user.SetThreadDpiAwarenessContext(-4)  # per-monitor v2
        if not self._dpi:
            self._abort()
        try:
            self._thread.start()
            if not self._ready.wait(3):
                self._unavailable()
            self.check()
            # A modifier or button held before hook installation can change an
            # ordinary action into a shortcut or a drag. Do not start in that state.
            for key in (1, 2, 4, 5, 6, 0x10, 0x11, 0x12, 0x1B, 0x5B, 0x5C):
                if self._user.GetAsyncKeyState(key) & 0x8000:
                    self._intervention.set()
                    self._abort()
            self.check()
            return self
        except BaseException:
            self._close()
            raise

    def __exit__(self, *_):
        self._close()

    def _close(self):
        self._stopped.set()
        if self._thread.ident is not None:
            self._thread.join(2)
        if (not self._user.SetThreadDpiAwarenessContext(self._dpi)
                or self._thread.is_alive() or not self._clean):
            raise RuntimeError("Input guard cleanup failed")

    def _hook(self, structure, injected):
        @_HOOK
        def forward(code, message, address):
            if code == 0:  # HC_ACTION
                try:
                    event = c.cast(address, c.POINTER(structure)).contents
                    if (not event.flags & injected or event.dwExtraInfo != self.tag
                            or (structure is _KeyboardHook and event.vkCode == 0x1B)):
                        self._intervention.set()
                        self._stopped.set()
                    elif message in (0x0200, 0x0202, 0x0101):  # move, left up, key up
                        self._ack.set()
                except BaseException:
                    self._stopped.set()
            return self._user.CallNextHookEx(None, code, message, address)
        return forward

    def _foreground_event(self, hook, event, hwnd, obj, child, thread, tick):
        # No titles or input data. The event's HWND matters even when the
        # foreground has already changed back by the time we receive it.
        try:
            with self._focus_lock:
                if hwnd == self._foreground:
                    return
                if hwnd and hwnd == self._expected:
                    self._foreground, self._alternate = hwnd, self._foreground
                    self._expected = None
                    self._switched.set()
                    return
                self._focus_lost.set()
                self._stopped.set()
        except BaseException:
            self._stopped.set()

    def bind_foreground(self, browser, editor):
        """Arm once, after setup has verified the new private window pair."""
        self._verify(None)
        if self._bind_requested.is_set() or not browser or not editor or browser == editor:
            self._abort()
        self._foreground, self._alternate = browser, editor
        self._bind_requested.set()
        if not self._focus_ready.wait(_PUMP_TIMEOUT):
            self._unavailable()
        self.check()
        if self._user.GetForegroundWindow() != browser:
            self._focus_lost.set()
            self._unavailable()

    def expect_foreground(self, destination):
        """Allow exactly one transfer to the other bound window."""
        self._verify(None)
        with self._focus_lock:
            if not destination or destination != self._alternate or self._expected or self._switched.is_set():
                self._abort()
            self._expected = destination

    def confirm_foreground(self, destination):
        self._verify(None)
        if not self._switched.wait(_PUMP_TIMEOUT):
            self._unavailable()
        self.check()
        if self._foreground != destination or self._user.GetForegroundWindow() != destination:
            self._focus_lost.set()
            self._unavailable()
        self._switched.clear()
        self.check()

    def _listen(self):
        user, handles, foreground_hook = self._user, [], None
        try:
            msg = _Message()
            user.PeekMessageW(c.byref(msg), None, 0, 0, 0)  # create thread queue
            # Retain both callback objects until the hooks are removed.
            hooks = ((_WH_KEYBOARD_LL, self._hook(_KeyboardHook, _KEY_INJECTED)),
                     (_WH_MOUSE_LL, self._hook(_MouseHook, _MOUSE_INJECTED)))
            for kind, callback in hooks:
                handle = user.SetWindowsHookExW(kind, callback, self._module, 0)
                if not handle:
                    return
                handles.append(handle)
            self._heartbeat = time.monotonic()
            foreground_callback = _WINEVENT(self._foreground_event)
            while not self._stopped.is_set():
                if not foreground_hook and self._bind_requested.is_set():
                    # Install on the pumping thread only after setup. This
                    # avoids delivering stale startup events into the task.
                    foreground_hook = user.SetWinEventHook(
                        _EVENT_SYSTEM_FOREGROUND, _EVENT_SYSTEM_FOREGROUND, None,
                        foreground_callback, 0, 0, 0)  # WINEVENT_OUTOFCONTEXT
                    if not foreground_hook:
                        return
                    self._focus_ready.set()
                # Peek dispatches sent hook notifications. Bounded waits let
                # shutdown work without a window, thread ID or posted WM_QUIT.
                if user.MsgWaitForMultipleObjectsEx(0, None, 25, 0x04FF, 4) not in (0, 258):
                    return
                if user.PeekMessageW(c.byref(msg), None, 0, 0, 1) and msg.message == 0x12:
                    return
                now = time.monotonic()
                if now - self._heartbeat > _PUMP_TIMEOUT:
                    return
                self._heartbeat = now
                self._ready.set()
        except BaseException:
            self._stopped.set()
        finally:
            self._stopped.set()
            self._ready.set()
            self._focus_ready.set()
            if foreground_hook:
                try:
                    if not user.UnhookWinEvent(foreground_hook):
                        self._clean = False
                except BaseException:
                    self._clean = False
            for handle in reversed(handles):
                try:
                    if not user.UnhookWindowsHookEx(handle):
                        self._clean = False
                except BaseException:
                    self._clean = False

    def _abort(self):
        self._stopped.set()
        raise RuntimeError(_STOP)

    def _unavailable(self):
        self._stopped.set()
        if self._intervention.is_set():
            self._abort()
        if self._focus_lost.is_set():
            raise GuardUnavailable("focus_lost")
        raise GuardUnavailable("guard_unresponsive")

    def check(self):
        if self._external is not None and self._external.is_set():
            self._abort()
        if (self._stopped.is_set() or not self._thread.is_alive()
                or time.monotonic() - self._heartbeat > _PUMP_TIMEOUT):
            self._unavailable()

    def _verify(self, verify):
        self.check()
        if threading.current_thread() is not self._owner:
            self._abort()
        try:
            if verify is not None and verify() is False:
                self._abort()
        except BaseException:
            self._stopped.set()
            raise
        self.check()

    def _send(self, *packets):
        # Queue down and up together so physical input cannot split the pair.
        batch = (_Input * len(packets))(*packets)
        self._ack.clear()
        self.check()
        if self._bind_requested.is_set():
            # WinEvents are asynchronous. Verify the live foreground at the
            # input boundary as well. No input during an unconfirmed transfer.
            current = self._user.GetForegroundWindow()
            if current != self._foreground or self._switched.is_set():
                self._focus_lost.set()
                self._unavailable()
            self.check()
        try:
            sent = self._user.SendInput(len(batch), batch, c.sizeof(_Input))
        except BaseException:
            self._stopped.set()
            raise
        if sent != len(batch):
            self._stopped.set()
            if sent == 1 and len(batch) == 2:
                if self._user.SendInput(1, c.byref(batch[1]), c.sizeof(_Input)) != 1:
                    raise RuntimeError("Input guard could not release input")
            self._abort()
        # Detect a silently detached hook before dispatching another action.
        if not self._ack.wait(_PUMP_TIMEOUT):
            self._unavailable()
        self.check()

    def click(self, x, y, verify=None):
        """Jump to one physical point. Recheck the target before pressing."""
        self._verify(None)
        left, top, width, height = (self._user.GetSystemMetrics(i) for i in (76, 77, 78, 79))
        if (type(x) is not int or type(y) is not int
                or not left <= x < left + width or not top <= y < top + height
                or not self._user.MonitorFromPoint(_Point(x, y), 0)):
            self._abort()
        # Aim at the centre of the pixel's interval in the 16-bit coordinate space.
        dx = ((x - left) * 65536 + 32768) // width
        dy = ((y - top) * 65536 + 32768) // height
        self._send(_Input(mouse=_Mouse(dx, dy, 0, _MOVE_ABSOLUTE_VIRTUAL, 0, self.tag)))
        # A low-level notification can precede the actual cursor update.
        # Wait only for this point, never issue a correction or an extra move.
        point = _Point()
        deadline = time.monotonic() + 0.1
        while self._user.GetPhysicalCursorPos(c.byref(point)):
            if (point.x, point.y) == (x, y):
                break
            if time.monotonic() >= deadline:
                self._abort()
            self._stopped.wait(0.002)
            self.check()
        else:
            self._abort()
        self._verify(verify)
        if not self._user.GetPhysicalCursorPos(c.byref(point)) or (point.x, point.y) != (x, y):
            self._abort()
        self._send(*(_Input(mouse=_Mouse(flags=flag, dwExtraInfo=self.tag))
                     for flag in (_LEFTDOWN, _LEFTUP)))

    def type_text(self, ascii_code, verify=None):
        """Emit printable ASCII as Unicode packets without a clipboard or shortcuts."""
        if (type(ascii_code) is not str or not 1 <= len(ascii_code) <= 128
                or not ascii_code.isascii() or not ascii_code.isprintable()):
            self._abort()
        for char in ascii_code:
            self._verify(verify)
            self._send(*(_Input(kind=1, key=_Keyboard(0, ord(char), flags, 0, self.tag))
                         for flags in (_UNICODE, _UNICODE | _KEYUP)))
