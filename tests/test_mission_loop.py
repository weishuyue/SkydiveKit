"""Offline mission contract. Both the planner and window observations are fakes."""
import json
import unittest
from unittest.mock import Mock, call, patch

from scripts import mission_guard as mg, mission_loop as loop
if __package__:
    from .test_mission_guard import FakeWindows
else:
    from test_mission_guard import FakeWindows


GOAL = "Copy the collection code for parcel P-17 into the empty Notepad document."
PARCEL = "P-17"
CODE = "BX27G4"
PRIVATE = "local-evidence-only"
CLICK = {"kind": "click", "x": 112, "y": 78}
SWITCH = {"kind": "switch", "target": "notepad", "memory": "Read the visible code."}
WRITE = {"kind": "type", "text": CODE}
DONE = {"kind": "done", "message": "Confirmed the note."}


def frame(revision=0, target="browser", note="", **state):
    evidence = dict(buttons=[dict(x=100, y=70, w=30, h=20)], selected=PARCEL, code=CODE,
                    trusted=True, local_marker=PRIVATE)
    evidence.update(state)
    return loop.Observation(target, f"png-{target}-{revision}", note, revision, evidence)


def fixture():
    frames = [frame(i, selected=None) for i in range(3)]
    frames.extend([frame(3), frame(3, "notepad"), frame(4, "notepad", CODE)])
    actions = [CLICK, dict(CLICK, x=104), dict(CLICK, y=81), SWITCH, WRITE, DONE]
    return frames, actions


class MissionTests(unittest.TestCase):
    def setUp(self):
        self.windows = Mock(spec=loop.Observations)
        self.planner = Mock()
        self.log = []

    def mission(self, **kwargs):
        return loop.run(self.windows, self.planner, GOAL, PARCEL, self.log, **kwargs)

    def rejected(self, before, action, reason):
        self.windows.reset_mock()
        self.planner.reset_mock()
        self.windows.observe.return_value = before
        self.planner.return_value = {"action": action}
        with self.assertRaisesRegex(loop.Stop, "^" + reason + "$"):
            self.mission()
        self.windows.execute.assert_not_called()
        self.planner.assert_called_once()

    def test_five_actions_then_readback_without_local_evidence_in_requests(self):
        frames, actions = fixture()
        self.windows.observe.return_value = frames[0]
        self.windows.execute.side_effect = frames[1:]
        self.planner.side_effect = [{"action": action} for action in actions]
        self.assertEqual(self.mission(), CODE)
        self.assertEqual(self.windows.execute.call_args_list,
                         [call(action, before) for action, before in zip(actions[:-1], frames)])
        self.assertEqual(self.planner.call_count, 6)
        for i, proposal in enumerate(self.planner.call_args_list):
            request, = proposal.args
            self.assertEqual(set(request), {"goal", "target", "png", "history", "note", "feedback"})
            self.assertEqual(request["goal"], GOAL)
            self.assertEqual(request["target"], frames[i].target)
            self.assertEqual(request["png"], frames[i].png)
            self.assertEqual(request["note"], frames[i].note)
            self.assertEqual([json.loads(a) for a in request["history"]], actions[:i])
            self.assertNotIn(PRIVATE, json.dumps(request))
            if i < 5:  # plaintext only after an authorized write and visible readback
                self.assertNotIn(CODE, json.dumps(request))
        self.assertEqual([row["status"] for row in self.log], ["observed"] * 5 + ["verified"])
        for i, entry in enumerate(self.log):
            self.assertGreaterEqual(entry["proposal_ms"], 0)
            if i < 5:
                self.assertGreaterEqual(entry["dispatch_to_frame_ms"], 0)
        for value in (CODE, PRIVATE, SWITCH["memory"], DONE["message"], "png-"):
            self.assertNotIn(value, json.dumps(self.log))

    def test_invalid_proposal_then_missed_button_exhausts_single_retry(self):
        self.windows.observe.side_effect = [frame(0), frame(1)]
        self.planner.side_effect = [{"error": "invalid_action"}, {"action": dict(CLICK, x=130)}]
        with self.assertRaisesRegex(loop.Stop, "^proposal_retry_limit$"):
            self.mission()
        self.windows.execute.assert_not_called()
        self.assertEqual(self.windows.observe.call_count, 2)
        self.assertEqual(self.planner.call_count, 2)
        first, second = [c.args[0] for c in self.planner.call_args_list]
        self.assertNotEqual(first["png"], second["png"])
        self.assertTrue(second["feedback"])
        self.assertEqual(second["history"], [])

    def test_new_proposal_uses_new_frame_and_clears_feedback_after_input(self):
        frames, actions = fixture()
        self.windows.observe.side_effect = [frame(9), frames[0]]
        self.windows.execute.side_effect = frames[1:]
        self.planner.side_effect = [{"action": a} for a in [dict(CLICK, x=-1), *actions]]
        self.assertEqual(self.mission(), CODE)
        self.assertEqual(self.windows.execute.call_count, 5)
        self.assertEqual(self.windows.execute.call_args_list[0], call(CLICK, frames[0]))
        requests = [c.args[0] for c in self.planner.call_args_list]
        self.assertTrue(requests[1]["feedback"])
        self.assertFalse(requests[2]["feedback"])

    def test_model_latency_expires_observation_before_dispatch(self):
        with patch.object(loop, "monotonic", return_value=100.0) as clock:
            before = frame()
            before.captured = 100.0
            self.windows.observe.return_value = before

            def late_reply(_):
                clock.return_value += 36
                return {"action": CLICK}

            self.planner.side_effect = late_reply
            with self.assertRaisesRegex(loop.Stop, "^expired_observation$"):
                self.mission()
        self.windows.execute.assert_not_called()
        self.assertEqual(self.log[0]["proposal_ms"], 36000)

    def test_stale_frame_does_not_reach_the_planner(self):
        initial = frame()
        initial.captured -= 40
        self.windows.observe.return_value = initial
        with self.assertRaisesRegex(loop.Stop, "^expired_observation$"):
            self.mission()
        self.planner.assert_not_called()
        self.windows.execute.assert_not_called()

    def test_unstructured_reply_is_rejected_without_dispatch(self):
        self.windows.observe.return_value = frame()
        self.planner.return_value = [CLICK]
        with self.assertRaisesRegex(loop.Stop, "^invalid_response$"):
            self.mission()
        self.windows.execute.assert_not_called()

    def test_write_requires_exact_valid_code_trusted_parcel_and_empty_note(self):
        for before, action in (
            (frame(target="notepad"), dict(WRITE, text=CODE + "\n")),
            (frame(target="notepad"), dict(WRITE, text="XY1111")),
            (frame(target="notepad", note="occupied"), WRITE),
            (frame(target="notepad", trusted=False), WRITE),
            (frame(target="notepad", selected="P-99"), WRITE),
            (frame(target="notepad", code="ABC\t12"), dict(WRITE, text="ABC\t12")),
        ):
            with self.subTest(before=before, action=action):
                self.rejected(before, action, "write_not_authorized")
        self.rejected(frame(), WRITE, "action_not_authorized")

    def test_switch_only_to_other_bound_window(self):
        for target in ("browser", "terminal", ""):
            with self.subTest(target=target):
                self.rejected(frame(), dict(SWITCH, target=target), "switch_scope")
        self.rejected(frame(), dict(SWITCH, memory=""), "invalid_memory")
        self.rejected(frame(), dict(SWITCH, extra=1), "action_not_authorized")

    def test_uncertain_dispatch_is_never_replayed(self):
        self.windows.observe.return_value = frame()
        self.windows.execute.side_effect = loop.Stop("dispatch_uncertain")
        self.planner.return_value = {"action": CLICK}
        with self.assertRaisesRegex(loop.Stop, "^dispatch_uncertain$"):
            self.mission()
        self.windows.execute.assert_called_once()
        self.planner.assert_called_once()
        self.assertEqual(self.log[0]["status"], "dispatch_unconfirmed")
        self.assertGreaterEqual(self.log[0]["dispatch_to_frame_ms"], 0)

    def test_unverified_outcomes_do_not_trigger_more_input(self):
        for before, action, after, reason in (
            (frame(), CLICK, frame(2), "unverified_navigation"),
            (frame(), CLICK, frame(1, trusted=False), "unverified_navigation"),
            (frame(), SWITCH, frame(1), "unverified_switch"),
            (frame(target="notepad"), WRITE, frame(1, "notepad", "wrong"), "unverified_write"),
            (frame(target="notepad"), WRITE, frame(0, "notepad", CODE), "unverified_write"),
        ):
            with self.subTest(reason=reason):
                self.windows.reset_mock()
                self.planner.reset_mock()
                self.windows.observe.return_value = before
                self.windows.execute.return_value = after
                self.planner.return_value = {"action": action}
                with self.assertRaisesRegex(loop.Stop, "^" + reason + "$"):
                    self.mission()
                self.windows.execute.assert_called_once()
                self.planner.assert_called_once()

    def test_focus_lost_during_proposal_stops_before_input(self):
        self.windows.observe.return_value = frame()

        def lose_focus(_):
            self.windows.check.side_effect = loop.Stop("focus_lost")
            return {"action": CLICK}

        self.planner.side_effect = lose_focus
        with self.assertRaisesRegex(loop.Stop, "^focus_lost$"):
            self.mission()
        self.windows.execute.assert_not_called()
        self.planner.assert_called_once()

    def test_focus_returns_before_the_old_proposal_but_does_not_restore_approval(self):
        win = FakeWindows()
        with patch.object(mg, "_win32", return_value=(win, 123)), mg.Guard() as guard:
            guard.bind_foreground(11, 22)
            self.windows.observe.return_value = frame()
            self.windows.check.side_effect = guard.check

            def late_reply(_):
                win.activate(33)
                win.activate(11)
                self.assertEqual(win.GetForegroundWindow(), 11)
                return {"action": CLICK}

            self.planner.side_effect = late_reply
            with self.assertRaisesRegex(mg.GuardUnavailable, "^focus_lost$"):
                self.mission()
            self.assertRaisesRegex(mg.GuardUnavailable, "^focus_lost$", guard.click, *win.cursor)
        self.windows.execute.assert_not_called()
        self.planner.assert_called_once()
        self.assertEqual([row["status"] for row in self.log], ["request_started"])
        self.assertEqual(win.sent, [])
        self.assertEqual(win.documents, {})

    def test_takeover_after_two_characters_then_fresh_task_cannot_resume_old_write(self):
        win = FakeWindows()
        win.documents = {22: "", 33: "", 44: ""}

        def attempt(guard, editor, code, log, planner):
            frames, actions = fixture()
            for observation in frames:
                observation.state["code"] = code
            actions[4] = dict(WRITE, text=code)
            planner.side_effect = [{"action": action} for action in actions]
            win.foreground = 11
            guard.bind_foreground(11, editor)
            source = Mock(spec=loop.Observations)
            source.observe.return_value = frames[0]
            source.check.side_effect = guard.check
            following = iter(frames[1:])

            def execute(action, before):
                after = next(following)
                if action["kind"] == "click":
                    guard.click(*win.cursor)
                elif action["kind"] == "switch":
                    guard.expect_foreground(editor)
                    win.activate(editor)
                    guard.confirm_foreground(editor)
                else:
                    guard.type_text(action["text"], verify=lambda: win.GetForegroundWindow() == editor)
                    after.note = win.documents[editor]
                return after

            source.execute.side_effect = execute
            return loop.run(source, planner, GOAL, PARCEL, log)

        with patch.object(mg, "_win32", return_value=(win, 123)):
            win.takeover_at = 2
            with mg.Guard() as stopped:
                with self.assertRaisesRegex(RuntimeError, "Mission stopped by input guard"):
                    attempt(stopped, 22, CODE, self.log, self.planner)
                self.assertEqual(win.documents, {22: CODE[:2], 33: "", 44: ""})
                self.assertEqual(self.planner.call_count, 5)
                self.assertEqual([row["status"] for row in self.log], ["observed"] * 4 + ["dispatch_unconfirmed"])
            old_log = self.log.copy()
            win.takeover_at = None
            new_log, new_planner = [], Mock()
            with mg.Guard() as fresh:
                self.assertRaises(RuntimeError, stopped.type_text, CODE[2:])
                self.assertEqual(attempt(fresh, 44, "LK9012", new_log, new_planner), "LK9012")
                self.assertRaises(RuntimeError, stopped.type_text, CODE[2:])
        self.assertEqual(win.documents, {22: CODE[:2], 33: "", 44: "LK9012"})
        self.assertEqual(self.log, old_log)
        self.assertEqual(self.planner.call_count, 5)
        self.assertEqual(new_planner.call_args_list[0].args[0]["history"], [])
        self.assertEqual([row["status"] for row in new_log], ["observed"] * 5 + ["verified"])

    def test_takeover_while_host_updates_progress_blocks_request_or_success(self):
        for stage in ("request", "done"):
            with self.subTest(stage=stage):
                frames, actions = fixture()
                self.windows.check.side_effect = None
                self.windows.observe.return_value = frames[0]
                self.windows.execute.side_effect = frames[1:]
                self.planner.side_effect = [{"action": a} for a in actions]
                self.log.clear()

                def progress(event):
                    if event == stage:
                        self.windows.check.side_effect = loop.Stop("cancelled")

                with self.assertRaisesRegex(loop.Stop, "^cancelled$"):
                    self.mission(progress=progress)
                self.assertNotIn("verified", [row["status"] for row in self.log])
                if stage == "request":
                    self.planner.assert_not_called()
                    self.windows.execute.assert_not_called()

    def test_done_requires_verified_result_and_five_prior_actions(self):
        self.rejected(frame(target="notepad", note="wrong"), DONE, "result_not_verified")
        self.rejected(frame(target="notepad", note=CODE), DONE, "insufficient_actions")


if __name__ == "__main__":
    unittest.main()
