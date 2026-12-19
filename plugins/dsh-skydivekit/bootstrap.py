"""Prepare the npm desktop payload on an explicit launch. Runs under DSH Python."""
import fcntl
import hashlib
import json
import time
import errno
import importlib.util
from pathlib import Path
import shutil
import signal
import subprocess
import sys
import tempfile
import urllib.request
import urllib.error

ELECTRON = "electron-v45.7.0-darwin-arm64.zip"
URL = "https://github.com/electron/electron/releases/download/v45.7.0/" + ELECTRON
SHA = "6ccded869a1211225ae94258a0988429fe02aedbdafd979e09fb91c9445a01b3"
PYTHON = "cpython-3.12.16%2B20261215-aarch64-apple-darwin-install_only_stripped.tar.gz"
PYTHON_URL = "https://github.com/astral-sh/python-build-standalone/releases/download/20261215/" + PYTHON
PYTHON_SHA = "608715a9847420a9928bdf8d2fb8138b85fdd688880a5f957c25513160597255"
BASE = Path.home() / ".dsh" / "local-plugins"
CACHE = Path.home() / "Library" / "Caches" / "SkydiveKit"


def download(name, url, digest):
    CACHE.mkdir(mode=0o700, parents=True, exist_ok=True)
    target = CACHE / name
    def valid(path):
        with path.open("rb") as f:
            return hashlib.file_digest(f, "sha256").hexdigest() == digest
    if target.is_file() and valid(target):
        return target
    with tempfile.TemporaryDirectory(dir=CACHE) as tmp:
        source = Path(tmp) / name
        with urllib.request.urlopen(url, timeout=90) as response, source.open("xb") as f:
            total = int(response.headers.get("Content-Length") or 0)
            received, reported = 0, 0
            while chunk := response.read(256 * 1024):
                f.write(chunk)
                received += len(chunk)
                now = time.monotonic()
                if now - reported >= 1:
                    print(json.dumps({"download": received, "total": total}), flush=True)
                    reported = now
            print(json.dumps({"download": received, "total": total}), flush=True)
        if not valid(source):
            raise ValueError("Checksum mismatch")
        source.replace(target)
    return target


def install(dest):
    BASE.mkdir(mode=0o700, parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=BASE) as tmp:
        root = Path(tmp) / "desktop"
        root.mkdir(mode=0o700)
        subprocess.run(["/usr/bin/tar", "-xzf", Path(__file__).with_name("desktop.tar.gz"), "-C", root], check=True)
        dist = root / "node_modules/electron/dist"
        print("electron", flush=True)
        archive = download(ELECTRON, URL, SHA)
        subprocess.run(["/usr/bin/ditto", "-x", "-k", archive, dist], check=True)
        # Upstream Electron uses an ad hoc linker signature. Authenticate the
        # entire archive by its pinned SHA-256 before extracting it.
        subprocess.run([dist / "Electron.app/Contents/MacOS/Electron", "-e", "require('koffi')"],
                       env={"ELECTRON_RUN_AS_NODE": "1"}, cwd=root, check=True, timeout=30)
        print("speech", flush=True)
        asr = BASE / "skydivekit-asr-v1"
        if not asr.exists():
            script = root / "scripts/install-streaming-asr.py"
            spec = importlib.util.spec_from_file_location("asr", script)
            model = importlib.util.module_from_spec(spec)
            spec.loader.exec_module(model)
            weights = download(model.NAME + ".tar.bz2", model.URL, model.SHA256)
            print("python", flush=True)
            # The signed DSH interpreter cannot load third-party native wheels.
            # Keep the standalone interpreter in a stable location for the venv.
            prefix = BASE / ("skydivekit-python-" + PYTHON_SHA[:12])
            python = prefix / "bin/python3"
            if not python.exists():
                archive = download(PYTHON, PYTHON_URL, PYTHON_SHA)
                subprocess.run(["/usr/bin/tar", "-xzf", archive, "-C", tmp], check=True)
                (Path(tmp) / "python").rename(prefix)
            subprocess.run([python, "-I", script, "--archive", weights], check=True)
        print("check", flush=True)
        check = subprocess.run([asr / "env/bin/python", "-I", root / "app/streaming-asr.py", asr],
                               input=b"", capture_output=True, timeout=60, check=True)
        if b'"ready":true' not in check.stdout:
            raise ValueError("Speech model unavailable")
        root.rename(dest)


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(1))
    try:
        BASE.mkdir(mode=0o700, parents=True, exist_ok=True)
        # Serialize separate DSH hosts, including a restart after cancellation.
        # Closing the process releases the lock even after SIGKILL.
        with (BASE / ".skydivekit-install.lock").open("a") as lock:
            print("waiting", flush=True)
            fcntl.flock(lock, fcntl.LOCK_EX)
            dest = BASE / sys.argv[1]
            if not dest.exists():
                install(dest)
    except Exception as exc:
        if isinstance(exc, urllib.error.HTTPError):
            reason = "http"
        elif isinstance(exc, (urllib.error.URLError, TimeoutError, ConnectionError)):
            reason = "network"
        elif isinstance(exc, OSError) and exc.errno == errno.ENOSPC:
            reason = "disk"
        elif isinstance(exc, ValueError) and str(exc) == "Checksum mismatch":
            reason = "checksum"
        else:
            reason = "setup"
        print(json.dumps({"error": reason}), flush=True)
        sys.exit(1)
