"""Synthetic clock and task events only. No windows, processes or provider."""
import contextlib
import hashlib
import io
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

from scripts import mission_guard, mission_loop

# Supply only the dependencies needed to import the CLI on non-Windows CI.
with patch.object(sys, "path", sys.path.copy()), patch.dict(sys.modules, {
    "mission_guard": mission_guard, "mission_loop": mission_loop,
    "mission_windows": SimpleNamespace(Desktop=None, preflight=None, root=Path(".")),
}):
    from scripts import mission


class MissionTimingTests(unittest.TestCase):
    def setUp(self):
        self.ms = 15
        self.timing = mission.MissionTiming(100, clock=lambda: 100 + self.ms / 1000)
        self.report = dict(outcome="stopped", attempts=[])
        self.output = io.StringIO()
        self.browser = Mock()
        self.browser.ask.side_effect = self.browser_ready
        self.browser.close.side_effect = lambda: self.advance(1000)
        self.editor = Mock()
        self.editor.editor.side_effect = lambda _: self.advance(125)
        self.editor.bind.side_effect = lambda *_: self.advance(30)
        self.editor.observe.side_effect = self.readback

    def advance(self, ms):
        self.ms += ms

    def browser_ready(self, timeout):
        self.advance(400)
        return dict(ready=True, title="SkydiveKit Lab 11223344", ids=["RK-374"] * 9)

    def readback(self):
        self.advance(25)
        return SimpleNamespace(note="TEST42", state=dict(code="TEST42", selected="RK-374"))

    def simulated_loop(self, *args, progress):
        self.advance(20)
        self.timing.mark("first_frame")
        progress("request")
        self.advance(10)
        progress("request")  # retry, still no verified action
        self.advance(90)
        progress("click")
        self.advance(50)
        self.timing.mark("first_frame")
        progress("switch")
        progress("done")
        return "TEST42"

    def exercise(self):
        runner = SimpleNamespace(name="mission.exe", read_bytes=lambda: b"fake")
        args = SimpleNamespace(
            live=True, hosted=True, from_harness=False, approve_lab=True, voice_active=False, voice_drill=False,
            planner=SimpleNamespace(resolve=lambda: runner), sha256=hashlib.sha256(b"fake").hexdigest(),
            credential_manager=False, display=1, seed="11223344", goal="Look up RK-374", max_calls=8)
        with contextlib.ExitStack() as stack:
            stack.enter_context(contextlib.redirect_stdout(self.output))
            stack.enter_context(patch.multiple(
                mission, credential=Mock(return_value=""), clean_environment=dict,
                shutil=Mock(), ctypes=Mock(), sys=SimpleNamespace(stdin=io.StringIO()),
                Guard=Mock(return_value=contextlib.nullcontext()), SessionLock=contextlib.nullcontext,
                preflight=Mock(return_value=(None, (0, 0, 1920, 1080))),
                Desktop=Mock(return_value=self.editor), Child=Mock(side_effect=[self.browser, Mock()]),
                run=self.simulated_loop))
            stack.enter_context(patch.object(mission.Host, "open"))
            stack.enter_context(patch.object(mission.Host, "close"))
            stack.enter_context(patch.object(mission.Host, "show"))
            stack.enter_context(patch.object(mission.Host, "release_delay"))
            stack.enter_context(patch("threading.Thread"))
            mission.main(args, self.report, self.timing)

    def messages(self):
        return [json.loads(line) for line in self.output.getvalue().splitlines() if line.startswith("{")]

    def test_cumulative_times_survive_retries_without_adding_overlapping_durations(self):
        self.exercise()
        messages = self.messages()
        self.assertEqual(messages[0], {"sent_ms": 15})
        self.assertEqual(messages[1]["milestones"], {"editor_start": 15})
        requests = [m for m in messages if m.get("event") == "request"]
        self.assertEqual(len(requests), 2)
        for message in requests:
            self.assertNotIn("first_action", message["milestones"])
        expected = dict(editor_start=15, editor_ready=140, browser_start=140, browser_ready=540,
                        bound=570, first_frame=590, first_action=690, readback=765)
        self.assertEqual(messages[-1]["milestones"], expected)
        self.assertEqual(self.timing.snapshot(), {"milestones": expected, "sent_ms": 1765})
        self.assertTrue(all(type(ms) is int for ms in self.timing.milestones.values()))
        self.assertEqual(self.report["outcome"], "verified")

    def test_browser_timeout_keeps_partial_timing_and_excludes_teardown(self):
        def timeout(**_):
            self.advance(16000)
            raise mission.Stop("browser_timeout")
        self.browser.ask.side_effect = timeout
        with self.assertRaisesRegex(mission.Stop, "^browser_timeout$"):
            self.exercise()
        self.timing.mark("stopped")  # final CLI handler, after browser.close
        self.assertEqual(self.timing.snapshot(), dict(sent_ms=17140, milestones=dict(
            editor_start=15, editor_ready=140, browser_start=140, stopped=16140)))
        self.assertNotIn("readback", self.report)
        self.editor.bind.assert_not_called()

    def test_failed_final_observation_does_not_report_readback(self):
        self.editor.observe.side_effect = mission.Stop("foreground_changed")
        with self.assertRaisesRegex(mission.Stop, "^foreground_changed$"):
            self.exercise()
        self.assertEqual(self.timing.milestones["stopped"], 740)
        self.assertNotIn("readback", self.timing.milestones)
        self.assertNotIn("readback", self.report)
        self.assertEqual(self.report["outcome"], "stopped")

    def test_cancel_during_cleanup_never_returns_success(self):
        self.browser.close.side_effect = mission.Stop("cancelled")
        with self.assertRaisesRegex(mission.Stop, "^cancelled$"):
            self.exercise()
        self.assertIn("readback", self.timing.milestones)
        self.assertNotIn("readback", self.report)
        self.assertEqual(self.report["outcome"], "stopped")
