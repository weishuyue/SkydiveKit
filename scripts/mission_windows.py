"""Two short-lived Windows bindings. Only window-relative lab content may leave this process."""
import base64
import ctypes as c
import io
import os
from pathlib import Path
import re
import secrets
import subprocess
import time

from PIL import Image, ImageChops
import psutil
import win32api as api
import win32con as wc
import win32gui as gui
import win32process as wp
from mission_loop import Observation, Stop, require
from mission_host import placements

user = c.WinDLL("user32", use_last_error=True)
root = Path(__file__).resolve().parents[1]


def layout(n):
    monitors = [api.GetMonitorInfo(h) for h, _, _ in api.EnumDisplayMonitors()]
    matches = [m for m in monitors if m["Device"] == r"\\.\DISPLAY" + str(n)]
    require(len(matches) == 1, "display_missing")
    x, y, r, b = matches[0]["Monitor"]
    placements(matches[0]["Work"])
    return (x, y, r, b), matches[0]["Work"], tuple(sorted((m["Device"], m["Monitor"]) for m in monitors))


def preflight(n):
    cfg = layout(n)
    x, y, r, b = cfg[1]
    require((api.GetTickCount() - api.GetLastInputInfo()) % (2 ** 32) >= 3000, "input_busy")
    return cfg


def inside(a, b):
    return a[0] <= b[0] < b[2] <= a[2] and a[1] <= b[1] < b[3] <= a[3]


def pid(h):
    return wp.GetWindowThreadProcessId(h)[1]


def windows():
    result = []
    gui.EnumWindows(lambda h, _: result.append(h) or True, None)
    return result


def children(h):
    result = []
    gui.EnumChildWindows(h, lambda child, _: result.append(child) or True, None)
    return result


def visible(h, rect):
    require(gui.IsWindowVisible(h) and not gui.IsIconic(h) and not user.IsZoomed(c.c_void_p(h)), "window_hidden")
    other = h
    for _ in range(512):
        other = gui.GetWindow(other, wc.GW_HWNDPREV)
        if not other:
            return
        if not gui.IsWindowVisible(other) or gui.IsIconic(other):
            continue
        l, t, r, b = gui.GetWindowRect(other)
        if max(l, rect[0]) >= min(r, rect[2]) or max(t, rect[1]) >= min(b, rect[3]):
            continue
        cloaked = c.c_uint32()
        hr = c.windll.dwmapi.DwmGetWindowAttribute(c.c_void_p(other), 14, c.byref(cloaked), 4)
        # A transparent pointer/status overlay may span every display. Still
        # stop, but explain why without publishing its class, title or owner.
        if (hr == 0 and not cloaked.value and inside((l, t, r, b), rect) and
                gui.GetWindowLong(other, wc.GWL_EXSTYLE) & wc.WS_EX_LAYERED):
            raise Stop("overlay_present")
        require(hr == 0 and cloaked.value, "occluded")
    raise Stop("z_order_limit")


def text(edit, *, changing=False):
    # An in-flight Unicode packet may land between WM_GETTEXTLENGTH and
    # WM_GETTEXT. Read the changing prefix in one message. The extra slot
    # makes even truncated strings longer than the six-character limit.
    buf = c.create_unicode_buffer(8)
    count = user.SendMessageW(c.c_void_p(edit), wc.WM_GETTEXT, 8, c.byref(buf))
    require(count == len(buf.value) and re.fullmatch("[A-Z0-9]{0,6}", buf.value), "unexpected_editor_content")
    if not changing:
        require(gui.SendMessage(edit, wc.WM_GETTEXTLENGTH, 0, 0) == count, "unexpected_text_length")
    return buf.value


class ThreadInfo(c.Structure):
    _fields_ = [("size", c.c_uint), ("flags", c.c_uint)] + [
        (name, c.c_void_p) for name in ("active", "focus", "capture", "menu", "move", "caret")
    ] + [("rect", c.c_int32 * 4)]


def focused(h, edit=None, releasing=False):
    data = ThreadInfo()
    data.size = c.sizeof(data)
    require(user.GetGUIThreadInfo(0, c.byref(data)) and data.active == h and
            gui.GetForegroundWindow() == h, "foreground_changed")
    require(not data.menu and not data.move and not data.flags & 0x1e, "menu_or_drag_active")
    require(not data.capture or (releasing and
            (data.capture == h or gui.IsChild(h, data.capture))), "pointer_captured")
    require(data.focus == h or gui.IsChild(h, data.focus or 0), "foreign_focus")
    if edit:
        require(data.focus == edit, "editor_not_focused")


def editor_pixels(edit):
    # A DC for the editor control alone. Never obtain the desktop DC or use
    # full-screen capture. Discard the scroll bars and all surrounding chrome.
    _, _, width, height = gui.GetClientRect(edit)
    width, height = min(width - 30, 640), min(height - 20, 180)
    require(width >= 480 and height >= 120, "editor_too_small")
    dc = gui.GetDC(edit)
    require(dc, "no_editor_dc")
    gdi = c.WinDLL("gdi32")
    gdi.CreateCompatibleDC.restype = gdi.CreateDIBSection.restype = gdi.SelectObject.restype = c.c_void_p
    src = c.c_void_p(dc)
    copy = c.c_void_p(gdi.CreateCompatibleDC(src))
    bitmap = c.c_void_p()
    old = None
    try:
        import struct
        header = struct.pack("<IiiHHIIiiII", 40, width, -height, 1, 32, 0, 0, 0, 0, 0, 0)
        bits = c.c_void_p()
        bitmap = c.c_void_p(gdi.CreateDIBSection(src, header, 0, c.byref(bits), None, 0))
        require(bitmap.value and copy.value and bits.value, "no_editor_bitmap")
        old = gdi.SelectObject(copy, bitmap)
        require(old and gdi.BitBlt(copy, 0, 0, width, height, src, 0, 0, wc.SRCCOPY)
                and gdi.GdiFlush(), "editor_copy_failed")
        data = c.string_at(bits, width * height * 4)
        return Image.frombytes("RGB", (width, height), data, "raw", "BGRX")
    finally:
        if old:
            gdi.SelectObject(copy, c.c_void_p(old))
        if bitmap.value:
            gdi.DeleteObject(bitmap)
        if copy.value:
            gdi.DeleteDC(copy)
        gui.ReleaseDC(edit, dc)


def png64(image):
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    return base64.b64encode(buffer.getvalue()).decode("ascii")


def wait_for(check, read, timeout, reason):
    end = time.monotonic() + timeout
    while time.monotonic() < end:
        check()
        result = read()
        if result:
            return result
        time.sleep(.025)
    raise Stop(reason)


class Desktop:
    def __init__(self, guard, display, cfg, *, timing=None, pump=None):
        self.timing, self.pump = timing, pump
        self.guard, self.display, self.cfg = guard, display, cfg
        self.target = None
        self.pinned = {}
        self.note = ""
        self.blank = None
        self.bound = False
        self.swapping = False
        self.releasing = False

    def check(self):
        self.guard.check()
        if self.pump:
            self.pump()
            self.guard.check()
        require(layout(self.display) == self.cfg, "layout_changed")
        for name, (h, owner, rect) in self.pinned.items():
            require(gui.IsWindow(h) and pid(h) == owner and gui.GetWindowRect(h) == rect and
                    inside(self.cfg[1], rect), "window_binding_changed")
            require(gui.GetWindowText(h).lstrip("* \u200e").startswith(
                self.stem if name == "notepad" else self.title), "document_changed")
            if self.bound:
                visible(h, rect)
        if self.bound:
            require(pid(self.edit) == self.pinned["notepad"][1] and
                    gui.IsChild(self.pinned["notepad"][0], self.edit) and gui.IsWindowVisible(self.edit)
                    and gui.GetWindowRect(self.edit) == self.edit_rect, "editor_changed")
            if self.swapping:
                require(gui.GetForegroundWindow() in [v[0] for v in self.pinned.values()], "focus_lost")
            else:
                focused(self.pinned[self.target][0], self.edit if self.target == "notepad" else None,
                        self.releasing)
            if self.pointer_owned:
                x, y = gui.GetCursorPos()
                require(inside(self.cfg[0], (x, y, x + 1, y + 1)), "pointer_out_of_bounds")
        self.guard.check()

    def editor(self, clean_env):
        self.check()
        initial = gui.GetForegroundWindow()
        x, y, r, b = self.cfg[1]
        # Leave a clear strip along the right edge for floating input tools.
        pos = placements(self.cfg[1])[1]
        self.stem = "SkydiveKit-" + secrets.token_hex(8)
        folder = root / ".local" / "notepad"
        folder.mkdir(parents=True, exist_ok=True)
        # Windows 11 may put a fresh document in a new tab in an existing
        # process. Never reuse a pre-existing control or a personal window.
        existing = set()
        for h in windows():
            if gui.GetClassName(h) != "Notepad":
                continue
            match = re.match(r"^\*?\s*(SkydiveKit-[a-f0-9]{16})(?:\.txt)?(?: |$)", gui.GetWindowText(h))
            require(match and (folder / (match.group(1) + ".txt")).is_file()
                    and inside(self.cfg[1], gui.GetWindowRect(h)), "other_editor_open")
            existing.update(children(h))
        file = folder / (self.stem + ".txt")
        file.touch(exist_ok=False)
        program = Path(os.environ["SystemRoot"]) / "System32" / "notepad.exe"
        start = wp.STARTUPINFO()
        start.dwFlags = wc.STARTF_USEPOSITION | wc.STARTF_USESIZE | wc.STARTF_USESHOWWINDOW
        start.dwX, start.dwY, start.dwXSize, start.dwYSize = pos
        start.wShowWindow = wc.SW_HIDE
        wp.CreateProcess(str(program), subprocess.list2cmdline([str(program), str(file)]),
                         None, None, False, 0, clean_env, str(folder), start)

        def find():
            hits = [h for h in windows() if gui.GetClassName(h) == "Notepad" and
                    gui.GetWindowText(h).startswith(self.stem)]
            if not hits:
                return
            require(len(hits) == 1, "ambiguous_editor")
            h = hits[0]
            require(psutil.Process(pid(h)).name().lower() == "notepad.exe", "unknown_editor")
            edits = [e for e in children(h) if e not in existing and pid(e) == pid(h) and
                     (gui.IsWindowVisible(e) or not gui.IsWindowVisible(h)) and
                     gui.GetClassName(e).lower() in ("edit", "richeditd2dpt", "richedit50w")]
            if not edits:
                return
            require(len(edits) == 1 and text(edits[0]) == "", "editor_not_empty")
            return h, edits[0]

        h, self.edit = wait_for(self.check, find, 12, "no_isolated_editor")
        owner = pid(h)
        self.check()
        require(gui.GetWindowText(h).startswith(self.stem), "unexpected_document")
        gui.SetWindowPos(h, wc.HWND_TOP, *pos, wc.SWP_SHOWWINDOW)
        rect = gui.GetWindowRect(h)
        require(inside(self.cfg[1], rect), "editor_placement")
        self.pinned["notepad"] = (h, owner, rect)
        self.check()
        # A launcher running in the background might not activate the new
        # document. Establish focus once during setup, never after binding.
        if gui.GetForegroundWindow() != h:
            require(gui.GetForegroundWindow() == initial, "setup_foreground_changed")
            self.guard.check()
            gui.ShowWindow(h, wc.SW_MINIMIZE)
            self.guard.check()
            require(gui.GetForegroundWindow() == initial, "setup_interrupted")
            gui.ShowWindow(h, wc.SW_RESTORE)
            wait_for(self.check, lambda: gui.GetForegroundWindow() == h, 2, "editor_not_foreground")

    def bind(self, browser, ready):
        self.browser = browser
        self.title = ready["title"]
        require(ready.get("incognito") is True, "not_private")

        def find():
            owned = {p.pid for p in psutil.Process(browser.process.pid).children(recursive=True)}
            hits = [h for h in windows() if pid(h) in owned and gui.IsWindowVisible(h)
                    and gui.GetClassName(h).startswith("Chrome_WidgetWin") and
                    gui.GetWindowText(h).startswith(self.title)]
            require(len(hits) <= 1, "ambiguous_browser")
            return hits[0] if hits else None

        h = wait_for(self.check, find, 6, "no_browser_window")
        x, y, r, b = self.cfg[1]
        require(inside(self.cfg[0], gui.GetWindowRect(h)), "browser_placement")
        self.check()
        gui.SetWindowPos(h, wc.HWND_TOP, *placements(self.cfg[1])[0], wc.SWP_SHOWWINDOW)
        self.pinned["browser"] = (h, pid(h), gui.GetWindowRect(h))
        browser.ask({"op": "focus"})
        if gui.GetForegroundWindow() != h:
            # Before binding, Chrome may leave our new blank editor active.
            # Only transition between these two verified lab windows.
            self.check()
            require(gui.GetForegroundWindow() == self.pinned["notepad"][0], "setup_foreground_changed")
            user.SetForegroundWindow(c.c_void_p(h))
            if gui.GetForegroundWindow() != h:
                visible(h, gui.GetWindowRect(h))
                self.guard.check()
                gui.ShowWindow(h, wc.SW_MINIMIZE)
                self.guard.check()
                require(gui.GetForegroundWindow() == self.pinned["notepad"][0], "setup_interrupted")
                gui.ShowWindow(h, wc.SW_RESTORE)
        wait_for(self.check, lambda: gui.GetForegroundWindow() == h, 3, "browser_not_foreground")
        self.edit_rect = gui.GetWindowRect(self.edit)
        self.target, self.bound, self.pointer_owned = "browser", True, False
        self.guard.bind_foreground(h, self.pinned["notepad"][0])
        self.check()
        require(text(self.edit) == "", "editor_changed")
        self.state = None
        self.geometry = self.page(False)["geometry"]
        self.origin = self.viewport()
        self.check()

    def viewport(self):
        data = self.geometry
        h, _, rect = self.pinned["browser"]
        w, height = data["innerWidth"], data["innerHeight"]
        views = {gui.GetWindowRect(e) for e in children(h) if gui.IsWindowVisible(e)
                 and gui.GetClassName(e) == "Chrome_RenderWidgetHostHWND"}
        exact = [v for v in views if v[2] - v[0] == w and v[3] - v[1] == height]
        if len(exact) == 1:
            a, b = exact[0][:2]
        else:
            border = (data["outerWidth"] - w) // 2
            a = data["screenX"] + border
            b = data["screenY"] + data["outerHeight"] - height - border
        require(inside(rect, (a, b, a + 780, b + 620)), "unsafe_viewport")
        return a, b

    def page(self, capture):
        self.check()
        result = self.browser.ask({"op": "observe" if capture else "state"})
        self.check()
        if hasattr(self, "geometry"):
            require(result["geometry"] == self.geometry and self.viewport() == self.origin,
                    "browser_layout_changed")
        return result

    def editor_image(self):
        self.check()
        require(self.target == "notepad" and text(self.edit) == self.note, "text_changed")
        image = editor_pixels(self.edit)
        self.check()
        require(text(self.edit) == self.note, "text_changed")
        # Reject an unexpected background, overlay or material outside the first line.
        base = Image.new("RGB", image.size, image.getpixel((image.width - 4, image.height - 4)))
        bbox = ImageChops.difference(image, base).getbbox()
        require(not bbox or (bbox[2] <= 420 and bbox[3] <= 105), "unexpected_editor_pixels")
        if not self.note:
            require(not bbox or bbox[2] - bbox[0] <= 5, "blank_check_failed")
        return image, bbox

    def observe(self):
        self.check()
        require(text(self.edit) == self.note, "unexpected_edit")
        if self.target == "browser":
            data = self.page(True)
            self.state = data["state"]
            png = data["png"]
        else:
            require(self.page(False)["state"] == self.state, "page_changed")
            image, box = self.editor_image()
            if not self.note:
                self.blank = image
            else:
                require(box and box[2] - box[0] > 8, "editor_not_painted")
            png = png64(image)
        self.check()
        frame = Observation(self.target, png, self.note, self.state["revision"], self.state)
        if self.timing is not None and png:
            self.timing.mark("first_frame")
        return frame

    def execute(self, action, before):
        self.check()
        require(self.target == before.target and self.note == text(self.edit), "stale_target")
        require(self.page(False)["state"] == before.state, "stale_page")
        if self.target == "browser":
            require(self.page(True)["png"] == before.png, "stale_image")
        else:
            self.editor_image()
        require(time.monotonic() - before.captured < 35, "expired_observation")
        if action["kind"] == "click":
            self.click(action, before)
        elif action["kind"] == "switch":
            self.activate(action["target"])
        elif action["kind"] == "type":
            self.write(action["text"])
        else:
            raise Stop("dispatch_refused")
        return self.observe()

    def point(self, target, pt):
        self.check()
        h, _, rect = self.pinned[target]
        x, y = pt
        require(inside(rect, (x, y, x + 1, y + 1)) and
                gui.GetAncestor(gui.WindowFromPoint(pt), 2) == h, "unsafe_hit_test")

    def click(self, action, before):
        x, y = action["x"], action["y"]
        pt = (self.origin[0] + x, self.origin[1] + y)
        self.point("browser", pt)

        def verify():
            self.pointer_owned = True
            self.point("browser", pt)
            def matches():
                data = self.page(False)
                require(data["state"] == before.state, "page_changed")
                return data["pointer"] == [x, y]
            wait_for(self.check, matches, .65, "pointer_mapping_failed")
            self.point("browser", pt)

        self.guard.click(*pt, verify=verify)
        # The hook observes mouse-up before the target processes its queue.
        # Do not observe or dispatch again until its own pointer capture ends.
        def released():
            h = self.pinned["browser"][0]
            info = ThreadInfo()
            info.size = c.sizeof(info)
            require(user.GetGUIThreadInfo(0, c.byref(info)) and info.active == h
                    and gui.GetForegroundWindow() == h, "foreground_changed")
            if not info.capture:
                return True
            require(info.capture == h or gui.IsChild(h, info.capture), "foreign_pointer_capture")
            return False
        self.releasing = True
        def updated():
            data = self.page(False)["state"]
            return data["revision"] != before.revision and released()
        wait_for(self.check, updated, 2, "click_readback_timeout")
        self.releasing = False
        self.check()

    def activate(self, target):
        # The switch is a focus operation on one of the two verified bindings.
        # No Alt+Tab, blind shortcuts or activation of unrelated windows.
        self.check()
        h = self.pinned[target][0]
        self.guard.expect_foreground(h)
        if target == "browser":
            self.swapping = True
            self.browser.ask({"op": "focus"})
        else:
            require(not self.note and text(self.edit) == "", "nonempty_destination")
            a, b, r, d = self.edit_rect
            pt = ((a + r) // 2, (b + d) // 2)
            def empty():
                self.point(target, pt)
                require(gui.WindowFromPoint(pt) == self.edit and text(self.edit) == "", "unsafe_editor_point")
            empty()
            self.guard.click(*pt, verify=empty)
            self.pointer_owned = True
            self.swapping = True
        # While Windows transfers activation there may be no foreground
        # handle at all. Pause here without any capture or further input.
        def acquired():
            current = gui.GetForegroundWindow()
            if not current:
                return False
            require(current in [v[0] for v in self.pinned.values()], "foreign_foreground")
            if current != h:
                return False
            info = ThreadInfo()
            info.size = c.sizeof(info)
            return (user.GetGUIThreadInfo(0, c.byref(info)) and info.active == h
                    and not info.capture and (target == "browser" or info.focus == self.edit))
        wait_for(self.guard.check, acquired, .85, "focus_transfer_failed")
        self.guard.confirm_foreground(h)
        self.target, self.swapping = target, False
        self.check()

    def write(self, code):
        require(self.target == "notepad" and not self.note and self.blank is not None, "write_scope")
        for i, ch in enumerate(code):
            def verify():
                self.check()
                require(text(self.edit) == code[:i], "unexpected_prefix")
            self.guard.type_text(ch, verify=verify)
            def complete():
                prefix = text(self.edit, changing=True)
                require(prefix in (code[:i], code[:i+1]), "unexpected_text")
                return prefix == code[:i+1]
            wait_for(self.check, complete, .7, "text_readback_timeout")
        require(text(self.edit) == code, "unexpected_result")
        self.note = code
        def painted():
            image, box = self.editor_image()
            return box and box[2] - box[0] > 8 and ImageChops.difference(image, self.blank).getbbox()
        wait_for(self.check, painted, 2, "no_visual_change")
