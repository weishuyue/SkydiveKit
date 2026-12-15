"""Optional, loopback-only Mandarin dictation for the SkydiveKit sidebar."""
import argparse
import json
import os
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

PORT = 17653
RATE = 16000
MAX_BYTES = 2 * RATE * 9


def local_origin(value):
    match = re.fullmatch(r"http://(?:127\.0\.0\.1|localhost):([1-9]\d{0,4})", value)
    if not match or int(match[1]) > 65535:
        raise argparse.ArgumentTypeError("Expected a local DSH origin without a path or token")
    return value


PROMPTS = {
    "/library": "星空、潮汐。",
    "/dialogue": "普通话，简体中文。",
}


def recognize(model, body, prompt=None):
    import numpy as np
    samples = np.frombuffer(body, dtype="<i2").astype(np.float32) / 32768
    # Ignore short clicks and silence before invoking the recognizer.
    frames = samples[:len(samples) // 320 * 320].reshape(-1, 320)
    if np.count_nonzero(np.mean(frames ** 2, axis=1) > 0.008 ** 2) < 8:
        return ""
    segments, _ = model.transcribe(samples, language="zh", beam_size=3, initial_prompt=prompt,
                                   condition_on_previous_text=False)
    return "".join(s.text for s in segments if s.no_speech_prob < 0.65).strip()


class Handler(BaseHTTPRequestHandler):
    def setup(self):
        super().setup()
        self.connection.settimeout(5)

    def log_message(self, *args):
        pass

    def allowed(self):
        return (self.path in ("/ready", "/transcribe", *PROMPTS)
                and self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"
                and self.headers.get_all("Origin") == [self.server.origin])

    def reply(self, status, data=None):
        payload = b"" if data is None else json.dumps(data).encode()
        self.send_response(status)
        if self.allowed():
            self.send_header("Access-Control-Allow-Origin", self.server.origin)
            self.send_header("Access-Control-Allow-Methods", "POST")
            self.send_header("Access-Control-Allow-Headers", "Content-Type, X-SkydiveKit")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(payload)))
        self.end_headers()
        if payload:
            self.wfile.write(payload)

    def do_OPTIONS(self):
        self.reply(204 if self.allowed() else 403)

    def do_POST(self):
        if not self.allowed() or self.headers.get("X-SkydiveKit") != "voice-v1":
            return self.reply(403)
        if self.path == "/ready":
            return self.reply(200, {"ready": True})
        size = self.headers.get("Content-Length", "")
        if (not re.fullmatch(r"[0-9]{1,6}", size) or self.headers.get("Transfer-Encoding")
                or self.headers.get("Content-Type") != "application/octet-stream"
                or not 6400 <= int(size) <= MAX_BYTES or int(size) % 2):
            return self.reply(400)
        if not self.server.busy.acquire(blocking=False):
            return self.reply(429)
        try:
            body = self.rfile.read(int(size))
            if len(body) != int(size):
                return self.reply(400)
            try:
                text = recognize(self.server.model, body, PROMPTS.get(self.path))
            except Exception:
                return self.reply(500)
            self.reply(200, {"text": text})
        finally:
            self.server.busy.release()


def serve(origin, model):
    with ThreadingHTTPServer(("127.0.0.1", PORT), Handler) as server:
        server.origin = origin
        server.model = model
        server.busy = threading.Lock()
        print("SkydiveKit voice ready", flush=True)
        server.serve_forever()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--origin", required=True, type=local_origin)
    parser.add_argument("--model", default="tiny", help="cached faster-whisper name or local directory")
    args = parser.parse_args()
    os.environ["HF_HUB_OFFLINE"] = "1"
    from faster_whisper import WhisperModel
    try:
        recognizer = WhisperModel(args.model, device="cpu", compute_type="int8",
                                  local_files_only=True, cpu_threads=4)
        serve(args.origin, recognizer)
    except KeyboardInterrupt:
        pass
