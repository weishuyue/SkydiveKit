"""Offline checks of work-area geometry and the strip. No native windows."""
import io
from contextlib import redirect_stdout
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from scripts import mission_loop

# The packaged host imports its sibling directly. Keep that alias local to import.
with patch.dict(sys.modules, {"mission_loop": mission_loop}):
    from scripts.mission_host import Host, MissionTiming, placements


class StripTests(unittest.TestCase):
    def host(self, **options):
        with patch("threading.Thread"):
            return Host(MissionTiming(0, clock=lambda: 0), **options)

    def test_press_released_before_hooks_revokes_approval_even_after_idle(self):
        api = Mock()
        api.GetLastInputInfo.return_value = 101
        api.GetTickCount.return_value = 6700
        with patch.dict(sys.modules, {"win32api": api}), patch.dict("os.environ", SKYDIVE_APPROVAL_TICK="100"):
            with self.assertRaisesRegex(mission_loop.Stop, "^input_interlock$"):
                self.host().release_delay(Mock())
            api.GetTickCount.assert_not_called()

    def test_missing_input_sample_fails_closed(self):
        with patch.dict(sys.modules, {"win32api": Mock()}), patch.dict("os.environ", clear=True):
            with self.assertRaisesRegex(mission_loop.Stop, "^guard_unresponsive$"):
                self.host().release_delay(Mock())

    def test_idle_includes_startup_and_tick_rollover(self):
        api, guard = Mock(), Mock()
        api.GetLastInputInfo.return_value = -1
        api.GetTickCount.return_value = 3500
        with patch.dict(sys.modules, {"win32api": api}), patch.dict("os.environ", SKYDIVE_APPROVAL_TICK="4294967295"):
            host = self.host()
            with patch.object(host.stop, "wait") as wait:
                host.release_delay(guard)
                wait.assert_not_called()
                self.assertEqual(guard.check.call_count, 2)

    def test_source_and_audio_are_distinct_from_upload_state(self):
        desktop = self.host().strip_text("Preparing")
        for label in ("SkydiveKit", "Desktop", "Chrome", "Notepad", "No upload", "Mic off"):
            self.assertIn(label, desktop)
        self.assertNotIn("DeepSeek", desktop)
        self.assertIn("合成语音 · Mic off", self.host(drill=True).strip_text("Checking"))
        hosted = self.host(from_harness=True, voice=True)
        with patch.object(hosted, "show") as show, redirect_stdout(io.StringIO()):
            hosted.progress("request")
            text = hosted.strip_text(show.call_args.args[0])
            for label in ("Harness", "Mic on", "DeepSeek Flash", "Calls 1", "Uploading"):
                self.assertIn(label, text)
            hosted.progress("click")
            self.assertIn("1 步", hosted.strip_text(show.call_args.args[0]))

    def test_stop_never_activates_a_window_or_permits_resume(self):
        host = self.host()
        gui = Mock()
        gui.PumpWaitingMessages.return_value = 0
        wc = SimpleNamespace(WM_MOUSEACTIVATE=33, MA_NOACTIVATE=3, WM_CLOSE=16,
                             WM_COMMAND=273, BN_CLICKED=0)
        with patch.dict(sys.modules, {"win32gui": gui, "win32con": wc}):
            host.button = 12
            self.assertEqual(host._window_proc(1, wc.WM_MOUSEACTIVATE, 0, 0), wc.MA_NOACTIVATE)
            host._window_proc(1, wc.WM_COMMAND, 2, 11)
            self.assertFalse(host.stop.is_set())
            host._window_proc(1, wc.WM_COMMAND, 2, host.button)
            for _ in range(2):
                with self.assertRaisesRegex(mission_loop.Stop, "^cancelled$"):
                    host.pump()
            gui.SetForegroundWindow.assert_not_called()

    def test_close_and_quit_are_also_stop_signals(self):
        gui = Mock()
        gui.PumpWaitingMessages.return_value = 1
        wc = SimpleNamespace(WM_MOUSEACTIVATE=33, WM_CLOSE=16)
        with patch.dict(sys.modules, {"win32gui": gui, "win32con": wc}):
            host = self.host()
            host._window_proc(1, wc.WM_CLOSE, 0, 0)
            self.assertTrue(host.stop.is_set())
            with self.assertRaisesRegex(mission_loop.Stop, "^cancelled$"):
                self.host().pump()


class PlacementTests(unittest.TestCase):
    def check_layout(self, work):
        left, top, right, bottom = work
        page, editor, strip = placements(work)
        for x, y, width, height in (page, editor, strip):
            for value in (x, y, width, height):
                self.assertIs(type(value), int)
            self.assertGreater(width, 0)
            self.assertGreater(height, 0)
            self.assertGreaterEqual(x, left)
            self.assertGreaterEqual(y, top)
            self.assertLessEqual(x + width, right)
            self.assertLessEqual(y + height, bottom)

        # mission-browser.cjs accepts three-digit outer dimensions of at least 840 × 790.
        self.assertTrue(840 <= page[2] <= 999)
        self.assertTrue(790 <= page[3] <= 999)
        self.assertLess(page[0] + page[2], editor[0])
        self.assertLess(page[1] + page[3], strip[1])
        self.assertLess(editor[1] + editor[3], strip[1])
        self.assertEqual(strip[0], page[0])
        self.assertEqual(strip[0] + strip[2], editor[0] + editor[2])
        return page, editor, strip

    def test_smallest_supported_work_area(self):
        self.assertEqual(self.check_layout((0, 0, 1560, 870)), (
            (16, 10, 854, 798),
            (895, 30, 649, 778),
            (16, 824, 1528, 36),
        ))

    def test_single_display_excludes_taskbar(self):
        # One 1920 × 1080 display with a 40-pixel taskbar at the bottom.
        _, _, strip = self.check_layout((0, 0, 1920, 1040))
        self.assertLess(strip[1] + strip[3], 1040)
        self.check_layout((48, 0, 1920, 1080))
        self.check_layout((0, 48, 1920, 1080))

    def test_moving_work_area_only_translates_positions(self):
        base = self.check_layout((0, 0, 1920, 1040))
        for left, top in [(-1920, 0), (0, -1080), (-2560, -1440), (-640, -120), (3840, 85)]:
            with self.subTest(left=left, top=top):
                shifted = self.check_layout((left, top, left + 1920, top + 1040))
                self.assertEqual(shifted, tuple((x + left, y + top, w, h) for x, y, w, h in base))

    def test_mixed_sizes_and_window_size_boundaries(self):
        for width in [1560, 1561, 1605, 1606, 1607, 1650, 1920, 2560, 3840]:
            for height in [870, 871, 872, 873, 961, 962, 963, 1040, 1440, 2160]:
                with self.subTest(width=width, height=height):
                    self.check_layout((0, 0, width, height))

    def test_rejects_one_pixel_short_and_invalid_rectangles(self):
        for work in [(0, 0, 1559, 1080), (0, 0, 1920, 869), (-1560, -870, -1, 0),
                     (200, 211, 1920, 1080), (0, 0, 0, 0), (1920, 1080, 0, 0)]:
            with self.subTest(work=work):
                with self.assertRaisesRegex(mission_loop.Stop, '^work_area_too_small$'):
                    placements(work)
