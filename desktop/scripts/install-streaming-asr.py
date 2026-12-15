"""Install an optional, local X-ASR runtime for Mandarin DeepSeek voice turns."""
import argparse
import hashlib
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
import venv

NAME = "sherpa-onnx-x-asr-160ms-streaming-zipformer-transducer-zh-en-int8-2026-06-05"
URL = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/{NAME}.tar.bz2"
SHA256 = "bdf2c0f2474d34bf479871b0f298c74a6f6bf15f24a492dc5401aa3041811915"
FILES = {"encoder.int8.onnx", "decoder.onnx", "joiner.int8.onnx", "tokens.txt"}
WORDS = "向下滚动 向上滚动 往下滚动 往上滚动 再滚动一点 停下来 停止操作 停止监听 取消操作 不要 别 先别"


def unpack(source, root):
    with source.open("rb") as file:
        if hashlib.file_digest(file, "sha256").hexdigest() != SHA256:
            raise ValueError("Wrong X-ASR archive checksum")
        file.seek(0)
        with tarfile.open(fileobj=file, mode="r|bz2") as archive:
            remaining = {f"{NAME}/{name}": name for name in FILES}
            for item in archive:
                if item.name not in remaining or not item.isfile():
                    continue
                with (root / remaining.pop(item.name)).open("xb") as dest:
                    shutil.copyfileobj(archive.extractfile(item), dest)
            if remaining:
                raise ValueError("Incomplete X-ASR archive")
    # X-ASR's token table uses the SentencePiece word boundary on each character.
    phrases = [" ".join("▁" + token for token in word) for word in WORDS.split()]
    (root / "commands.txt").write_text("\n".join(phrases) + "\n", encoding="utf-8")


def install():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--archive", type=Path, help="previously downloaded X-ASR tar.bz2")
    args = parser.parse_args()
    if sys.version_info < (3, 11) or sys.platform != "darwin":
        parser.error("Use Python 3.11 or 3.12 on macOS")
    parent = Path.home() / ".dsh" / "local-plugins"
    parent.mkdir(parents=True, exist_ok=True)
    dest = parent / "skydivekit-asr-v1"
    if dest.exists() or dest.is_symlink():
        parser.error(f"Already present: {dest}")
    with tempfile.TemporaryDirectory(dir=parent, prefix="asr-") as temp:
        work = Path(temp)
        source = args.archive
        if not source:
            source = work / "model.tar.bz2"
            with urllib.request.urlopen(URL, timeout=120) as response, source.open("xb") as file:
                shutil.copyfileobj(response, file)
        model = work / "runtime"
        model.mkdir(mode=0o700)
        unpack(source, model)
        venv.create(model / "env", with_pip=True)
        python = model / "env/bin/python"
        subprocess.run([python, "-I", "-m", "pip", "install", "--no-input",
                        "--only-binary=:all:", "sherpa-onnx==2.0.4",
                        "sherpa-onnx-core==2.0.4", "numpy==2.2.6"], check=True)
        worker = Path(__file__).resolve().parents[1] / "app/streaming-asr.py"
        check = subprocess.run([python, "-I", worker, model], input=b"",
                               capture_output=True, timeout=45, check=True)
        if b'"ready":true' not in check.stdout:
            raise RuntimeError("X-ASR failed to initialize")
        # Launch only env/bin/python directly. The generated pip scripts use
        # absolute paths into staging and are never used after publication.
        model.rename(dest)
    print("Installed", dest)


if __name__ == "__main__":
    install()
