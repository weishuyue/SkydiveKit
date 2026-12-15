"""Offline checks of physical work-area geometry. No Win32 calls or host startup."""
import sys
import unittest
from unittest.mock import patch

from scripts import mission_loop

# The packaged host imports its sibling directly. Keep that alias local to import.
with patch.dict(sys.modules, {"mission_loop": mission_loop}):
    from scripts.mission_host import placements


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
