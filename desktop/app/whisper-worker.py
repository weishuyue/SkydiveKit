"""Offline PCM transcription for the desktop client. No audio files or HTTP listener."""
import base64
import json
import os
import sys

os.environ["HF_HUB_OFFLINE"] = "1"
import numpy as np
from faster_whisper import WhisperModel

model = WhisperModel(os.environ.get("SKYDIVEKIT_WHISPER_MODEL", "tiny"), device="cpu",
                     compute_type="int8", cpu_threads=4, local_files_only=True)
print('{"id":0,"ready":true}', flush=True)

for line in sys.stdin:
    try:
        request = json.loads(line)
        wav = base64.b64decode(request["audio"], validate=True)
        if not (wav.startswith(b"RIFF") and wav[36:40] == b"data" and
                44 < len(wav) <= 960044 and int.from_bytes(wav[24:28], "little") == 16000):
            raise ValueError()
        samples = np.frombuffer(wav, dtype="<i2", offset=44).astype(np.float32) / 32768
        language = request["language"]
        segments, _ = model.transcribe(samples, language=None if language == "auto" else language,
                                       condition_on_previous_text=False, beam_size=3,
                                       initial_prompt="普通话，简体中文。桌面、窗口、计算器、浏览器、滚动条。" if language == "zh" else None)
        text = "".join(s.text for s in segments if s.no_speech_prob < 0.65).strip()
        print(json.dumps({"id": request["id"], "text": text}), flush=True)
    except Exception:
        print('{"error":true}', flush=True)
