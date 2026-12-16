"""Run offline integrity, chunking, cancellation and silence checks on macOS."""
import base64
import json
from pathlib import Path
import runpy
import subprocess
import tempfile

here = Path(__file__).resolve().parent
unpack = runpy.run_path(str(here / "install-streaming-asr.py"))["unpack"]
with tempfile.TemporaryDirectory() as tmp:
    fake = Path(tmp) / "model.tar.bz2"
    fake.write_bytes(b"invalid")
    try:
        unpack(fake, Path(tmp))
    except ValueError as error:
        assert "checksum" in str(error)
    else:
        raise AssertionError("Invalid archive accepted")

root = Path.home() / ".dsh/local-plugins/skydivekit-asr-v1"
lines = []


def send(key, op, pcm=b""):
    lines.append(json.dumps(dict(id=key, op=op, pcm=base64.b64encode(pcm).decode())))


send(1, "begin")
send(1, "audio", bytes(8960))
send(1, "cancel")
send(2, "begin")
send(1, "finish")
for _ in range(8):
    send(2, "audio", bytes(5120))
send(2, "finish")
send(3, "begin")
send(3, "audio", bytes(8962))
worker = here.parent / "app/streaming-asr.py"
result = subprocess.run([root / "env/bin/python", "-I", worker, root],
                        input="\n".join(lines), text=True, capture_output=True,
                        check=True, timeout=30)
assert [json.loads(line) for line in result.stdout.splitlines()] == [
    {"id": 0, "ready": True}, {"id": 2, "text": ""}, {"error": True}
]
print("Verified checksum rejection, local decoder, cancellation, silence and limits.")
