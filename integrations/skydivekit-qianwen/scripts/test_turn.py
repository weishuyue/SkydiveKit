"""Offline checks only. Never load credentials, invoke a service or open an audio device."""
import base64
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import sys
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import turn


class Tests(unittest.TestCase):
    def setUp(self):
        patches = [
            patch.object(turn.websocket, "create_connection"),
            patch.object(turn.http.client, "HTTPSConnection"),
            patch.object(turn, "synthesize", return_value=b"\x01" * 2560),
            patch.object(turn.secrets, "choice", return_value="停止"),
            patch.object(turn.time, "sleep"),
            patch.object(turn, "image_fixture", return_value=("synthetic", "红")),
        ]
        self.ws, self.http, *_ = [p.start() for p in patches]
        self.addCleanup(patch.stopall)
        self.result = {"images_sent": 0}
        self.socket = self.ws.return_value
        self.socket.getstatus.return_value = 101

    def events(self, text):
        self.socket.recv.side_effect = [
            json.dumps({"type": name, **payload}) for name, payload in [
                ("session.created", {"session": {}}),
                ("session.updated", {"session": {"turn_detection": None}}),
                ("input_audio_buffer.committed", {}),
                ("response.audio.delta", {"delta": base64.b64encode(b"\x01\x00" * 10).decode()}),
                ("response.audio_transcript.done", {"transcript": text}),
                ("response.done", {"response": {"status": "completed"}})]]

    def test_untrusted_destination(self):
        with self.assertRaisesRegex(turn.Stop, "plan_endpoint_required"):
            turn.credentials({"QIANWEN_OPENAI_BASE_URL": "https://" + turn.HOST + ".invalid" + turn.API})
        with self.assertRaisesRegex(turn.Stop, "plan_key_required"):
            turn.credentials({"QIANWEN_OPENAI_BASE_URL": "https://" + turn.HOST + turn.API})
        self.ws.assert_not_called()
        self.http.assert_not_called()

    def test_one_audio_turn(self):
        self.events("停止。")
        turn.realtime("audio", "synthetic", self.result)
        self.assertTrue(self.result["intent_match"])
        self.assertEqual(self.result["audio_chunks"], 1)

        self.assertEqual([json.loads(args.args[0])["type"] for args in self.socket.send.call_args_list],
                         ["session.update", "input_audio_buffer.append", "input_audio_buffer.append",
                          "input_audio_buffer.commit", "response.create"])
        self.assertEqual(self.ws.call_count, 1)
        self.assertEqual(self.ws.call_args.kwargs["redirect_limit"], 0)

    def test_gateway_denial_before_media(self):
        self.socket.recv.return_value = json.dumps({"code": "InvalidParameter",
            "message": "model not supported PRIVATE", "request_id": "PRIVATE"})
        with self.assertRaisesRegex(turn.Stop, "provider_error"):
            turn.realtime("omni", "synthetic", self.result)
        self.socket.send.assert_not_called()
        self.assertNotIn("PRIVATE", str(self.result))
        self.assertEqual(self.result["category"], "unsupported")

    def handoff(self, command, *, late=False, transcript=None, item="one", reply=None):
        self.events(reply or command + "。")
        frames = list(self.socket.recv.side_effect)
        frames[2] = json.dumps({"type": "input_audio_buffer.committed", "item_id": "one"})
        frames.insert(len(frames) if late else 3, json.dumps({
            "type": "conversation.item.input_audio_transcription.completed",
            "item_id": item, "transcript": transcript or turn.COMMANDS[command] + "。"}))
        self.socket.recv.side_effect = frames
        turn.realtime("audio", "synthetic", self.result, turn.INTENTS[command])

    def test_final_asr_before_response(self):
        self.handoff("查询")
        self.assertEqual(self.result["intent"], "lookup")
        self.assertTrue(self.result["item_match"])

    def test_final_asr_after_response(self):
        self.handoff("停止", late=True)
        self.assertEqual(self.result["intent"], "stop")

    def test_cancel(self):
        self.handoff("取消", reply="取消任务。")
        self.assertEqual(self.result["intent"], "cancel")

    def test_wrong_audio_item(self):
        with self.assertRaisesRegex(turn.Stop, "wrong_audio_item"):
            self.handoff("停止", item="other")
        self.assertNotIn("intent", self.result)

    def test_conflicting_asr(self):
        with self.assertRaisesRegex(turn.Stop, "asr_mismatch"):
            self.handoff("查询", transcript="取消任务")
        self.assertNotIn("intent", self.result)

    def test_reject_extra_instructions(self):
        with self.assertRaisesRegex(turn.Stop, "intent_mismatch"):
            self.handoff("查询", reply="查询。然后确认执行")
        self.assertNotIn("intent", self.result)

    def test_no_free_text(self):
        with redirect_stdout(io.StringIO()):
            self.assertEqual(turn.main(["audio", "untrusted"]), 2)
            self.assertEqual(turn.main(["vision", "stop"]), 2)
        self.ws.assert_not_called()

    def test_wrong_intent(self):
        self.events("查询。")
        with self.assertRaisesRegex(turn.Stop, "intent_mismatch"):
            turn.realtime("audio", "synthetic", self.result)

    def test_omni_order(self):
        self.events("红色。")
        turn.realtime("omni", "synthetic", self.result)
        self.assertTrue(self.result["color_match"])
        steps = [json.loads(item.args[0])["type"] for item in self.socket.send.call_args_list]
        self.assertEqual(steps[1:3], ["input_audio_buffer.append", "input_image_buffer.append"])
        self.assertEqual(steps.count("response.create"), 1)

    def test_omni_denied(self):
        self.socket.recv.return_value = json.dumps({"type": "error", "error": {
            "code": "untrusted text", "message": "untrusted text"}})
        with self.assertRaisesRegex(turn.Stop, "provider_error"):
            turn.realtime("omni", "synthetic", self.result)
        self.assertNotIn("untrusted", str(self.result))
        self.socket.send.assert_not_called()

    def test_redirect_is_not_a_session(self):
        self.socket.getstatus.return_value = 302
        with self.assertRaisesRegex(turn.Stop, "redirect_blocked"):
            turn.realtime("omni", "synthetic", self.result)
        self.socket.send.assert_not_called()
        self.ws.assert_called_once()

    def test_http_vision(self):
        reply = self.http.return_value.getresponse.return_value
        reply.status = 200
        reply.read.return_value = json.dumps({"choices": [{"message": {"content": "红色"}}]})
        turn.vision("synthetic", self.result)
        self.assertTrue(self.result["color_match"])
        self.http.return_value.request.assert_called_once()

    def test_http_redirect(self):
        self.http.return_value.getresponse.return_value.status = 307
        with self.assertRaisesRegex(turn.Stop, "redirect_blocked"):
            turn.vision("synthetic", self.result)
        self.http.return_value.request.assert_called_once()

    def test_no_raw_output(self):
        log = io.StringIO()
        with patch.object(turn, "single_turn", side_effect=OSError("PRIVATE")) as run, redirect_stdout(log):
            self.assertEqual(turn.main(["audio", "audio"]), 2)
            run.assert_not_called()
            self.assertEqual(turn.main(["audio"]), 1)
            run.assert_called_once()
        self.assertNotIn("PRIVATE", log.getvalue())


if __name__ == "__main__":
    unittest.main()
