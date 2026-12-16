"""Exercise the local voice protocol using only synthetic PCM and a stub decoder."""
import argparse
import http.client
import importlib.util
import json
from pathlib import Path
import threading
from types import SimpleNamespace
import unittest

path = Path(__file__).resolve().parents[1] / "plugins/dsh-skydivekit/voice.py"
spec = importlib.util.spec_from_file_location("voice", path)
voice = importlib.util.module_from_spec(spec)
spec.loader.exec_module(voice)
ORIGIN = "http://127.0.0.1:9211"


class VoiceTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = voice.ThreadingHTTPServer(("127.0.0.1", 0), voice.Handler)
        cls.server.origin = ORIGIN
        cls.server.busy = threading.Lock()
        cls.server.model = SimpleNamespace(transcribe=cls.transcribe)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()

    def setUp(self):
        VoiceTest.calls = 0

    @classmethod
    def transcribe(cls, samples, **opts):
        cls.calls += 1
        cls.prompt = opts.get('initial_prompt')
        return [SimpleNamespace(text="早上", no_speech_prob=0.1),
                SimpleNamespace(text="噪音", no_speech_prob=0.99)], {}

    def request(self, body=b"\x00\x10" * 4000, path="/transcribe", method="POST", **headers):
        client = http.client.HTTPConnection("127.0.0.1", self.server.server_port, timeout=5)
        try:
            client.request(method, path, body, {
                "Origin": ORIGIN, "Content-Type": "application/octet-stream",
                "X-SkydiveKit": "voice-v1", **headers,
            })
            reply = client.getresponse()
            return reply.status, reply.getheader("Access-Control-Allow-Origin"), reply.read()
        finally:
            client.close()

    def test_origin_requires_loopback_without_credentials_or_path(self):
        self.assertEqual(voice.local_origin(ORIGIN), ORIGIN)
        for value in ["http://localhost:0", "http://localhost:65536", "http://example.com:80",
                      ORIGIN + "/?token=omit", ORIGIN + "/"]:
            with self.assertRaises(argparse.ArgumentTypeError):
                voice.local_origin(value)

    def test_origin_host_and_protocol(self):
        self.assertEqual(self.request(method="OPTIONS")[:2], (204, ORIGIN))
        self.assertEqual(self.request(path="/ready", body=b"")[:2], (200, ORIGIN))
        for headers in [{"Origin": "http://localhost:9211"}, {"Host": "elsewhere.test"}]:
            self.assertEqual(self.request(**headers)[:2], (403, None))
        self.assertEqual(self.request(**{"X-SkydiveKit": "invalid"})[0], 403)
        self.assertEqual(self.calls, 0)

    def test_oversize_odd_short_or_wrong_content_never_reaches_model(self):
        for body in [bytes(6398), bytes(6401)]:
            self.assertEqual(self.request(body)[0], 400)
        # The server must reject the header before attempting to read audio.
        # Sending a large body races its early close on macOS.
        oversized = {"Content-Length": str(voice.MAX_BYTES + 2)}
        self.assertEqual(self.request(b"", **oversized)[0], 400)
        self.assertEqual(self.request(**{"Content-Type": "text/plain"})[0], 400)
        self.assertEqual(self.calls, 0)

    def test_silence_clicks_and_concurrent_requests(self):
        with self.server.busy:
            self.assertEqual(self.request()[0], 429)
        for body in [bytes(32000), b"\x00\x10" * 200 + bytes(31800)]:
            self.assertEqual(json.loads(self.request(body)[2]), {"text": ""})
        self.assertEqual(self.calls, 0)

    def test_prompts_are_scoped_to_the_current_mode(self):
        for path, expected in [("/library", "星空、潮汐。"), ("/dialogue", "普通话，简体中文。"),
                               ("/transcribe", None)]:
            self.assertEqual(self.request(path=path)[0], 200)
            self.assertEqual(self.prompt, expected)
        self.assertEqual(self.request(path="/extra")[0], 403)

    def test_only_voiced_segments(self):
        status, allowed, body = self.request()
        self.assertEqual((status, allowed), (200, ORIGIN))
        self.assertEqual(json.loads(body), {"text": "早上"})
        self.assertEqual(self.calls, 1)


if __name__ == "__main__":
    unittest.main()
