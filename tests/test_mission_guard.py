"""Mocked Win32 boundary only. No hooks, desktop access or input injection."""
import ctypes as c
import threading
import unittest
from unittest.mock import patch

from scripts import mission_guard as mg


class FakeWindows:
    def __init__(self):
        self.callbacks = {}
        self.removed = []
        self.dpi = []
        self.sent = []
        self.forwarded = 0
        self.cursor = (100, 715)
        self.held = self.fail_hook = None
        self.ack = True
        self.partial = False
        self.pump_failure = threading.Event()
        self.foreground = 11
        self.foreground_callback = None
        self.documents = {}
        self.takeover_at = None

    def SetThreadDpiAwarenessContext(self, dpi):
        self.dpi.append(dpi)
        return 99

    def GetAsyncKeyState(self, key):
        return 0x8000 if key == self.held else 0

    def PeekMessageW(self, *_):
        return 0

    def MsgWaitForMultipleObjectsEx(self, *_):
        return 0xFFFFFFFF if self.pump_failure.wait(0.005) else 258

    def SetWindowsHookExW(self, kind, callback, module, thread_id):
        if kind == self.fail_hook:
            return 0
        self.callbacks[kind] = callback
        return kind

    def UnhookWindowsHookEx(self, handle):
        self.removed.append(handle)
        return 1

    def SetWinEventHook(self, first, last, module, callback, pid, tid, flags):
        if (first, last, module, pid, tid, flags) != (3, 3, None, 0, 0, 0) or self.fail_hook == 3:
            return 0
        self.foreground_callback = callback
        return 35

    def UnhookWinEvent(self, handle):
        self.removed.append(handle)
        return 1

    def GetForegroundWindow(self):
        return self.foreground

    def activate(self, hwnd):
        self.foreground = hwnd
        self.foreground_callback(35, 3, hwnd, 0, 0, 0, 0)

    def CallNextHookEx(self, *_):
        self.forwarded += 1
        return 42

    def GetSystemMetrics(self, key):
        return {76: -1920, 77: -800, 78: 5760, 79: 1880}[key]

    def MonitorFromPoint(self, point, _):
        return int(point.y >= 0)

    def GetPhysicalCursorPos(self, address):
        point = c.cast(address, c.POINTER(mg._Point)).contents
        point.x, point.y = self.cursor
        return 1

    def event(self, kind, message, tag=0, flags=0, key=0):
        if kind == 13:
            data = mg._KeyboardHook(vkCode=key, flags=flags, dwExtraInfo=tag)
        else:
            data = mg._MouseHook(flags=flags, dwExtraInfo=tag)
        return self.callbacks[kind](0, message, c.addressof(data))

    def SendInput(self, count, inputs, size):
        if size != c.sizeof(mg._Input):
            raise AssertionError("Bad input size")
        if self.partial and count == 2:
            count = 1
        for i in range(count):
            packet = c.cast(inputs, c.POINTER(mg._Input))[i]
            self.sent.append(mg._Input.from_buffer_copy(packet))
            if not self.ack:
                continue
            if packet.kind == 0:
                message = {0xC001: 0x200, 2: 0x201, 4: 0x202}[packet.mouse.flags]
                self.event(14, message, packet.mouse.dwExtraInfo, 1)
            else:
                message = {4: 0x100, 6: 0x101}[packet.key.flags]
                self.event(13, message, packet.key.dwExtraInfo, 16, 0xE7)
                if message == 0x101:
                    self.documents[self.foreground] = self.documents.get(self.foreground, "") + chr(packet.key.scan)
                    if len(self.documents[self.foreground]) == self.takeover_at:
                        self.event(14, 0x200)
        return count


class GuardTests(unittest.TestCase):
    def setUp(self):
        self.win = FakeWindows()
        fake = patch.object(mg, "_win32", return_value=(self.win, 123))
        fake.start()
        self.addCleanup(fake.stop)

    def test_ready_forward_partial_start_and_cleanup(self):
        with mg.Guard() as guard:
            self.assertEqual(set(self.win.callbacks), {13, 14})
            self.assertEqual(self.win.callbacks[13](-1, 0, 0), 42)
            guard.check()
        self.assertEqual(self.win.removed, [14, 13])
        self.assertEqual(self.win.dpi, [-4, 99])
        self.assertRaises(RuntimeError, guard.check)
        self.assertRaises(RuntimeError, guard.__enter__)
        self.win.fail_hook = 14
        with self.assertRaises(RuntimeError), mg.Guard():
            self.fail("Entered with only one hook")
        self.assertEqual(self.win.removed, [14, 13, 13])
        self.assertEqual(self.win.dpi, [-4, 99, -4, 99])

    def test_external_inputs_always_forward_and_latch(self):
        for kind, message, flags, key, own in (
            (13, 0x100, 0, 0x10, True),   # physical modifier with matching tag
            (13, 0x101, 16, 0x41, False), # foreign injection
            (13, 0x100, 16, 0x1B, True),  # Escape always stops
            (14, 0x200, 0, 0, False),     # physical motion
            (14, 0x20A, 0, 0, True),      # physical scroll
            (14, 0x201, 1, 0, False),     # foreign click
        ):
            with self.subTest(kind=kind, message=message), mg.Guard() as guard:
                tag = guard.tag if own else guard.tag ^ 1
                self.assertEqual(self.win.event(kind, message, tag, flags, key), 42)
                self.assertRaises(RuntimeError, guard.check)
                self.assertRaises(RuntimeError, guard.type_text, "X")
        self.assertEqual(self.win.forwarded, 6)
        self.assertFalse(self.win.sent)

    def test_foreground_transfer_is_one_shot_and_only_between_the_bound_pair(self):
        with mg.Guard() as guard:
            guard.bind_foreground(11, 22)
            for destination in (22, 11):
                guard.expect_foreground(destination)
                self.win.activate(destination)
                guard.confirm_foreground(destination)
            self.win.activate(22)
            self.assertRaisesRegex(mg.GuardUnavailable, "^focus_lost$", guard.check)
        self.assertEqual(self.win.removed, [35, 14, 13])
        self.win.foreground = 11
        with mg.Guard() as guard:
            guard.bind_foreground(11, 22)
            self.assertRaises(RuntimeError, guard.expect_foreground, 33)
            self.assertRaises(RuntimeError, guard.check)
        self.assertFalse(self.win.sent)

    def test_foreign_window_during_an_approved_transfer_cannot_be_ignored(self):
        with mg.Guard() as guard:
            guard.bind_foreground(11, 22)
            guard.expect_foreground(22)
            self.win.activate(33)
            self.win.activate(22)
            self.assertRaisesRegex(mg.GuardUnavailable, "^focus_lost$", guard.confirm_foreground, 22)
            self.assertRaisesRegex(mg.GuardUnavailable, "^focus_lost$", guard.type_text, "X")
        self.assertFalse(self.win.sent)

    def test_live_foreground_at_dispatch_blocks_pending_event_or_unconfirmed_transfer(self):
        with mg.Guard() as guard:
            guard.bind_foreground(11, 22)
            self.win.foreground = 33  # asynchronous notification still queued
            self.assertRaisesRegex(mg.GuardUnavailable, "^focus_lost$", guard.type_text, "X")
        self.win.foreground = 11
        with mg.Guard() as guard:
            guard.bind_foreground(11, 22)
            guard.expect_foreground(22)
            self.win.activate(22)  # no successful independent target check yet
            self.assertRaisesRegex(mg.GuardUnavailable, "^focus_lost$", guard.type_text, "X")
        self.assertFalse(self.win.sent)

    def test_foreground_watch_fails_closed(self):
        self.win.fail_hook = 3
        with mg.Guard() as guard:
            self.assertRaisesRegex(mg.GuardUnavailable, "^guard_unresponsive$", guard.bind_foreground, 11, 22)
            self.assertRaises(RuntimeError, guard.type_text, "X")
        self.win.fail_hook = None
        self.win.foreground = 33
        with mg.Guard() as guard:
            self.assertRaisesRegex(mg.GuardUnavailable, "^focus_lost$", guard.bind_foreground, 11, 22)
            self.assertRaises(RuntimeError, guard.type_text, "X")
        self.assertFalse(self.win.sent)

    def test_held_modifier_and_dead_listener(self):
        self.win.held = 0x11
        with self.assertRaises(RuntimeError), mg.Guard():
            self.fail("Started with Control down")
        self.win.held = None
        with mg.Guard() as guard:
            self.win.pump_failure.set()
            guard._thread.join(1)
            self.assertRaises(RuntimeError, guard.check)
            self.assertRaises(RuntimeError, guard.click, *self.win.cursor)
        self.assertFalse(self.win.sent)

    def test_broken_message_loop_does_not_signal_readiness(self):
        self.win.pump_failure.set()
        with self.assertRaises(RuntimeError), mg.Guard():
            self.fail("Started without a healthy message loop")
        self.assertEqual(self.win.removed, [14, 13])

    @patch.object(mg.secrets, "randbelow", side_effect=[0, 1 << (c.sizeof(mg._PTR) * 8 - 1)])
    def test_previous_run_tag_is_foreign(self, _):
        with mg.Guard() as first:
            first.check()
        with mg.Guard() as second:
            self.assertNotEqual(first.tag, second.tag)
            self.win.event(14, 0x200, second.tag, 1)
            second.check()
            self.win.event(14, 0x200, first.tag, 1)
            self.assertRaises(RuntimeError, second.check)

    def test_click_and_type(self):
        seen = []
        with mg.Guard() as guard:
            verify = lambda: seen.append(len(self.win.sent))
            guard.click(*self.win.cursor, verify=verify)
            guard.type_text("A-3", verify=verify)
            guard.check()
        self.assertEqual(seen, [1, 3, 5, 7])
        move = self.win.sent[0].mouse
        self.assertEqual(move.dx * 5760 // 65536 - 1920, self.win.cursor[0])
        self.assertEqual(move.dy * 1880 // 65536 - 800, self.win.cursor[1])
        self.assertEqual([v.mouse.flags for v in self.win.sent[:3]], [0xC001, 2, 4])
        self.assertEqual([v.key.flags for v in self.win.sent[3:]], [4, 6] * 3)
        self.assertEqual([chr(v.key.scan) for v in self.win.sent[3::2]], list("A-3"))
        self.assertEqual({(v.key if v.kind else v.mouse).dwExtraInfo for v in self.win.sent},
                         {guard.tag})
        self.assertEqual(self.win.forwarded, 9)

    def test_veto_takeover_or_cursor_mismatch_blocks_press(self):
        def intervene():
            self.win.event(14, 0x200)

        def diverted():
            self.win.cursor = (101, 715)

        for verify, x in ((lambda: False, 100), (intervene, 100), (None, 101), (diverted, 100)):
            with mg.Guard() as guard:
                self.assertRaises(RuntimeError, guard.click, x, 715, verify)
                self.assertRaises(RuntimeError, guard.check)
        self.assertEqual([v.mouse.flags for v in self.win.sent], [0xC001] * 4)

    def test_guard_checks_each_character(self):
        with mg.Guard() as guard:
            self.assertRaises(RuntimeError, guard.type_text, "ABC", lambda: not self.win.sent)
        self.assertEqual(len(self.win.sent), 2)

    def test_lost_feedback_cannot_press(self):
        self.win.ack = False
        with mg.Guard() as guard:
            self.assertRaises(mg.GuardUnavailable, guard.click, *self.win.cursor)
        self.assertEqual(len(self.win.sent), 1)

    def test_takeover_is_distinct_from_hook_failure(self):
        with mg.Guard() as guard:
            self.win.event(14, 0x200)
            with self.assertRaises(RuntimeError) as stopped:
                guard.check()
        self.assertNotIsInstance(stopped.exception, mg.GuardUnavailable)

    def test_partial_delivery_still_releases(self):
        self.win.partial = True
        with mg.Guard() as guard:
            self.assertRaises(RuntimeError, guard.click, *self.win.cursor)
        self.assertEqual([v.mouse.flags for v in self.win.sent], [0xC001, 2, 4])
        with mg.Guard() as guard:
            self.assertRaises(RuntimeError, guard.type_text, "A")
        self.assertEqual([v.key.flags for v in self.win.sent[3:]], [4, 6])

    def test_bad_target_or_text_never_sent(self):
        for pos in ((-1921, 0), (100, -10), (0, 1080), (3840, 0), (False, 0)):
            with mg.Guard() as guard:
                self.assertRaises(RuntimeError, guard.click, *pos)
        for value in ("", "ok\t", "a\nb", "\x1b", "中", "a" * 129):
            with mg.Guard() as guard:
                self.assertRaises(RuntimeError, guard.type_text, value)
        self.assertFalse(self.win.sent)


if __name__ == "__main__":
    unittest.main()
