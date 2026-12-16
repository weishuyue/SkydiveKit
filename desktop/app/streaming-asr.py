"""Offline X-ASR worker. One active 16 kHz mono PCM16 stream per client."""
import base64
import json
from pathlib import Path
import sys

import numpy as np
import sherpa_onnx

root = Path(sys.argv[1])
recognizer = sherpa_onnx.OnlineRecognizer.from_transducer(
    tokens=str(root / "tokens.txt"),
    encoder=str(root / "encoder.int8.onnx"),
    decoder=str(root / "decoder.onnx"),
    joiner=str(root / "joiner.int8.onnx"),
    sample_rate=16000,
    num_threads=2,
    decoding_method="modified_beam_search",
    hotwords_file=str(root / "commands.txt"),
    hotwords_score=1.45,
)


def decode(stream):
    while recognizer.is_ready(stream):
        recognizer.decode_stream(stream)


print('{"id":0,"ready":true}', flush=True)
active = stream = None
for line in sys.stdin:
    try:
        message = json.loads(line)
        key = message["id"]
        op = message["op"]
        if op == "begin":
            active = key
            # Bias explicit dictation prefixes alongside the existing commands.
            stream = recognizer.create_stream(hotwords="▁原 ▁样 ▁输 ▁入/▁听 ▁写/▁输 ▁入 ▁以 ▁下 ▁文 ▁字")
            size = 0
        elif key != active or stream is None:
            continue
        elif op == "cancel":
            active = stream = None
        elif op == "audio":
            pcm = base64.b64decode(message["pcm"], validate=True)
            size += len(pcm)
            if not 0 < len(pcm) <= 8960 or size > 960000:
                raise ValueError()
            samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
            stream.accept_waveform(16000, samples)
            decode(stream)
        elif op == "finish":
            # Flush delayed tokens after the VAD boundary. These samples are
            # synthesized locally and do not extend microphone capture.
            stream.accept_waveform(16000, np.zeros(15360, dtype=np.float32))
            stream.input_finished()
            decode(stream)
            text = recognizer.get_result(stream).strip()
            print(json.dumps({"id": key, "text": text}), flush=True)
            active = stream = None
        else:
            raise ValueError()
    except Exception:
        print('{"error":true}', flush=True)
        break
