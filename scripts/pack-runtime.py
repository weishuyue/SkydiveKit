"""Build or verify the portable Windows x64 mission runtime with Python 3.10+.

Run python -I -B scripts/pack-runtime.py from a checkout. Ship the runtime/
directory and CPYTHON-COMPONENT-NOTICES.txt from .tools/portable-021.
Use --offline to require a warm cache, or --verify to check an existing
runtime without downloading or changing it.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile
import urllib.request
import zipfile


ROOT = Path(__file__).resolve().parents[1]
WORK = ROOT / ".tools/portable-021"
CACHE = WORK / "downloads"
RUNTIME = WORK / "runtime"
# Check this before executing any cached binary. Updating a dependency also
# requires reviewing the generated per-file manifest and replacing this pin.
MANIFEST_SHA256 = "b148e0572b66f18baf0c34555be101ea4fc9f528d41c23b05724e4897df18627"
NOTICES = WORK / "CPYTHON-COMPONENT-NOTICES.txt"
NOTICES_SHA256 = "5b2b63586ac47e1a041c2462facc4bcc29acc41b0e47281ae203846ef7928354"
SITE = "Lib/site-packages"
PYPI = "https://files.pythonhosted.org/packages/"
NPM = "https://registry.npmjs.org/"
# Digests from the CPython release page, PyPI wheel metadata and Node's
# SHASUMS256.txt. npm tarballs were also checked against dist.integrity (SHA512).
# The Node license comes from the matching upstream release tag.
SOURCES = {
    "CPython 3.13.17": (
        "https://www.python.org/ftp/python/3.13.17/python-3.13.17-embed-amd64.zip",
        "9e35319bffedab8b36ad44d8f377cb4f1733bcec257a0b6d04d94f01486ddb38",
        "python/LICENSE.txt"),
    "Pillow 13.0.0": (
        PYPI + "d7/ed/1b16fb66a37e1b9e41370b93b2c614c7da761a5b2a41dc333f7af4639962/"
        "pillow-13.0.0-cp313-cp313-win_amd64.whl",
        "9dda0788a9932776a75d8bcc020076edc308ce2508b51f6739a45e3158b3fc42",
        f"python/{SITE}/pillow-13.0.0.dist-info/licenses/LICENSE"),
    "psutil 7.2.2": (
        PYPI + "b4/90/e2159492b5426be0c1fef7acba807a03511f97c5f86b3caeda6ad92351a7/"
        "psutil-7.2.2-cp37-abi3-win_amd64.whl",
        "eb7e81434c8d223ec4a219b5fc1c47d0417b12be7ea866e24fb5ad6e84b3d988",
        f"python/{SITE}/psutil-7.2.2.dist-info/LICENSE"),
    "pywin32 312 (mission modules only)": (
        PYPI + "ba/db/36a78e3403099d31d9746d13fdcde5accc43c1155f375a34d15983a479a7/"
        "pywin32-312-cp313-cp313-win_amd64.whl",
        "c53e878d15a1c44788082bfe712a905433473aa38f86375b7cf8b45e3acbaaf9",
        f"python/{SITE}/win32/License.txt"),
    "Node.js 22.23.3": (
        "https://nodejs.org/dist/v22.23.3/win-x64/node.exe",
        "9c9245166b4a8e182e0b797da9c20136117ff24368eaff1fec8343a123c8db0e",
        "node/LICENSE"),
    "Node.js license": (
        "https://raw.githubusercontent.com/nodejs/node/v22.23.3/LICENSE",
        "c738ae413cf561f174e34f6961f8ca458aae2369a73640dda6234c629b98bcc4",
        "node/LICENSE"),
    "playwright 1.62.1": (
        NPM + "playwright/-/playwright-1.62.1.tgz",
        "1982556a882b246ccb7c16337fab5e4e790292b69f835a2db1011dddc440ed98",
        "node/node_modules/playwright/LICENSE"),
    "playwright-core 1.62.1": (
        NPM + "playwright-core/-/playwright-core-1.62.1.tgz",
        "954be1e183d0ddb9748fe0d2d08b0b66a9210c74dd75c397aeb70303b9f08a00",
        "node/node_modules/playwright-core/LICENSE"),
}
WIN32_MODULES = {
    "win32/License.txt", "win32/lib/pywintypes.py", "win32/lib/win32con.py",
    "win32/_win32sysloader.pyd", "win32/win32api.pyd", "win32/win32cred.pyd",
    "win32/win32gui.pyd", "win32/win32process.pyd", "win32/lib/win32timezone.py",
    "pywin32-312.dist-info/METADATA", "pywin32-312.dist-info/WHEEL",
}


def digest(path):
    sha = hashlib.sha256()
    with path.open("rb") as stream:
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            sha.update(block)
    return sha.hexdigest()


def fetch(url, sha, offline):
    path = CACHE / url.rsplit("/", 1)[1]
    if path.is_file() and digest(path) == sha:
        return path
    if path.name == "node.exe":
        local = shutil.which("node.exe")
        if local and digest(Path(local)) == sha:
            # Recheck the copied bytes before executing the packaged Node.
            shutil.copyfile(local, path)
            if digest(path) == sha:
                return path
    if offline:
        raise SystemExit(f"Missing or invalid cached input: {path.name}")
    print(f"Downloading {path.name}", flush=True)
    for attempt in range(3):
        try:
            with urllib.request.urlopen(url, timeout=60) as response, path.open("wb") as out:
                shutil.copyfileobj(response, out)
            break
        except OSError:
            if attempt == 2:
                raise
    if digest(path) != sha:
        raise SystemExit(f"SHA-256 mismatch: {path.name}")
    return path


def write_notices(offline):
    # CPython documents additional acknowledgements (expat, libmpdec, Unicode,
    # etc.) separately from the LICENSE.txt shipped in its embeddable ZIP.
    url = "https://raw.githubusercontent.com/python/cpython/v3.13.17/Doc/license.rst"
    sha = "952ac05720d7f1dcb63589b35eb0931b1442eb250230a4ad31198eddf0ad6abc"
    text = fetch(url, sha, offline).read_bytes()
    header = f"""CPython 3.13.17 component notices
Source {url}
Source SHA-256 {sha}

See runtime/python/LICENSE.txt for the interpreter license and additional
conditions for this Windows binary build. SkydiveKit changes python313._pth
to load bundled dependencies from Lib/site-packages with site disabled.
The original upstream component acknowledgements follow.

"""
    contents = header.encode() + text.split(b".. _OtherLicenses:\n\n")[1]
    if hashlib.sha256(contents).hexdigest() != NOTICES_SHA256:
        raise SystemExit("Unexpected CPython component notices")
    NOTICES.write_bytes(contents)


def assemble(out, offline):
    py, node = out / "python", out / "node"
    node.mkdir()
    records = {}
    for name, (url, sha, license_file) in SOURCES.items():
        artifact = fetch(url, sha, offline)
        records[name] = dict(url=url, sha256=sha, license=license_file)
        if artifact.suffix == ".zip":
            with zipfile.ZipFile(artifact) as archive:
                archive.extractall(py)
        elif artifact.suffix == ".whl":
            with zipfile.ZipFile(artifact) as archive:
                if name.startswith("pywin32"):
                    archive.extractall(py / SITE, members=WIN32_MODULES)
                    # The loader can find this DLL beside python.exe without
                    # site initialization, registry writes or PATH changes.
                    (py / "pywintypes313.dll").write_bytes(
                        archive.read("pywin32_system32/pywintypes313.dll"))
                else:
                    archive.extractall(py / SITE)
        elif artifact.suffix == ".tgz":
            base = node / "node_modules" / name.split()[0]
            with tarfile.open(artifact) as archive:
                for entry in archive:
                    relative = Path(entry.name).relative_to("package")
                    if not entry.isfile() or ".." in relative.parts or ":" in entry.name:
                        raise ValueError("Unexpected npm package entry")
                    target = base / relative
                    target.parent.mkdir(parents=True, exist_ok=True)
                    target.write_bytes(archive.extractfile(entry).read())
        else:
            shutil.copyfile(artifact, node / artifact.name)
    # Keep site disabled. Relative entries resolve against this runtime only.
    (py / "python313._pth").write_bytes(
        b"python313.zip\n.\nLib/site-packages\nLib/site-packages/win32\nLib/site-packages/win32/lib\n")
    (out / "SOURCES.json").write_bytes((json.dumps(records, indent=2) + "\n").encode())
    (out / "SHA256SUMS.txt").write_bytes(manifest(out))


def manifest(out):
    files = sorted(p for p in out.rglob("*") if p.is_file() and p != out / "SHA256SUMS.txt")
    return "".join(f"{digest(p)}  {p.relative_to(out).as_posix()}\n" for p in files).encode()


def check(out):
    sums = out / "SHA256SUMS.txt"
    if not sums.is_file() or digest(sums) != MANIFEST_SHA256 or sums.read_bytes() != manifest(out):
        raise SystemExit("Runtime contents do not match SHA256SUMS.txt")
    for _, _, license_file in SOURCES.values():
        if not (out / license_file).is_file():
            raise SystemExit(f"Missing license: {license_file}")
    windir = os.environ["SystemRoot"]
    env = dict(SystemRoot=windir, WINDIR=windir, PATH=str(Path(windir) / "System32"),
               NODE_PATH=str(out / "node/node_modules"))
    python = [out / "python/python.exe", "-I", "-B", "-X", "utf8"]
    subprocess.run([*python, "-c", """
from pathlib import Path
import io, sys, psutil, win32cred, win32api, win32con, win32gui, win32process, pywintypes
from PIL import Image, ImageChops
base = Path(sys.executable).parent
assert sys.flags.isolated and sys.flags.no_user_site and sys.flags.no_site
assert all(Path(p).resolve().is_relative_to(base) for p in sys.path)
assert Path(pywintypes.__file__).resolve().parent == base
assert psutil.Process().pid == win32api.GetCurrentProcessId()
img = Image.new("RGB", (4, 4), "navy")
buf = io.BytesIO()
img.save(buf, "PNG")
assert ImageChops.difference(img, Image.open(buf)).getbbox() is None
print("Python", sys.version.split()[0], "isolated imports and PNG round trip OK")
"""], cwd=ROOT, env=env, check=True)
    subprocess.run([*python, "scripts/mission.py", "--help"], cwd=ROOT, env=env,
                   stdout=subprocess.DEVNULL, check=True)
    subprocess.run([out / "node/node.exe", "-e", """
const path = require('node:path'), assert = require('node:assert/strict');
for (const name of ['playwright', 'playwright-core']) {
  const file = require.resolve(name + '/package.json');
  assert.equal(file, path.join(process.env.NODE_PATH, name, 'package.json'));
  assert.equal(require(file).version, '1.62.1');
  assert.equal(require(name).chromium.name(), 'chromium');
}
console.log('Node', process.version, 'Playwright and Playwright Core imports OK');
"""], cwd=out, env=env, check=True)
    print("Mission --help OK. Runtime manifest SHA256", digest(sums))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--offline", action="store_true")
    parser.add_argument("--verify", action="store_true")
    args = parser.parse_args()
    if os.name != "nt":
        parser.error("Use a Windows x64 build host")
    if not NOTICES.is_file() or digest(NOTICES) != NOTICES_SHA256:
        if args.verify:
            raise SystemExit("Missing or invalid CPython component notices")
        CACHE.mkdir(parents=True, exist_ok=True)
        write_notices(args.offline)
    if args.verify or RUNTIME.exists():
        check(RUNTIME)
        return
    CACHE.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=WORK) as scratch:
        stage = Path(scratch) / "runtime"
        stage.mkdir()
        assemble(stage, args.offline)
        check(stage)
        stage.rename(RUNTIME)


if __name__ == "__main__":
    main()
