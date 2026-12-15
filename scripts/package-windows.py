"""Assemble the Windows release from verified CI binaries, runtime and command bundle.

Supply the extracted desktop artifact, its trusted executable hashes, and an
audited npm tarball. Nothing in the checkout's .local directory is packaged.
"""
import argparse
import hashlib
import io
from pathlib import Path
import re
import subprocess
import sys
import tarfile
import zipfile

ROOT = Path(__file__).resolve().parents[1]
NAME = "dsh-plugin-skydivekit-0.3.0.tgz"
FILES = ["LICENSE", "scripts/voice-windows.ps1", "scripts/harness-web.ps1", "scripts/mission.py",
         "scripts/mission_loop.py", "scripts/mission_guard.py", "scripts/mission_host.py",
         "scripts/mission_windows.py", "scripts/mission-browser.cjs", "docs/lab/dispatch.html",
         "docs/quickstart.md", "docs/quickstart.zh-CN.md"]


def sha(data):
    return hashlib.sha256(data).hexdigest()


def verified(path, expected):
    data = path.read_bytes()
    if sha(data) != expected.lower():
        raise ValueError("Unexpected digest for " + path.name)
    return data


def rust_notices(build):
    """Reject missing or changed license texts and drift in the covered crates."""
    docs = ROOT / "docs/licenses"
    # Pin the reviewed CI report and upstream texts, including their whitespace.
    report = verified(build / "THIRD-PARTY-NOTICES.txt",
                      "1ab4a5ba83effd548442134336b968591f3c49bb16776dafcdb0dd070f2b8048")
    extra = verified(docs / "supplemental-notices.txt",
                     "d44cfc4547d3a25891dc8c8900e38d9219a102fbf1c3d64464368791fd3757f4")
    sources = verified(docs / "supplemental-sources.txt",
                       "cec54f4edb394920578f3544388e34f1335c9fa7dbe7999b628373c0253a40a0")
    missing = report.decode().split("PACKAGES WITHOUT COLLECTED TEXT\n")[1].split("\n\n")[0]
    covered = []
    lock = (ROOT / "src-tauri/Cargo.lock").read_text(encoding="utf-8")
    for record in sources.decode().strip().split("\n\n")[1:]:
        title, _, archive, *_ = record.splitlines()
        name, version, _ = title.split()
        checksum = archive.removeprefix("Archive SHA-256: ")
        locked = (f'[[package]]\nname = "{name}"\nversion = "{version}"\n'
                  'source = "registry+https://github.com/rust-lang/crates.io-index"\n'
                  f'checksum = "{checksum}"\n')
        if locked not in lock:
            raise ValueError(f"Review supplemental license for {name} against Cargo.lock")
        covered.append(f"{name} {version}")
    if covered != missing.splitlines():
        raise ValueError("Supplemental licenses do not match the CI notice report")
    return {"THIRD-PARTY-NOTICES.txt": report, "SUPPLEMENTAL-NOTICES.txt": extra,
            "SUPPLEMENTAL-SOURCES.txt": sources}


def plugin(path):
    data = path.read_bytes()
    source = ROOT / "plugins/dsh-plugin-skydivekit"
    expected = {"package/" + name for name in
                ("package.json", "README.md", "cordis.patch.yml", "index.js", "bridge.js", "LICENSE")}
    with tarfile.open(fileobj=io.BytesIO(data), mode="r:gz") as pkg:
        if set(pkg.getnames()) != expected or len(pkg.getnames()) != len(expected):
            raise ValueError("Unexpected bundle contents")
        for item in pkg:
            if not item.isfile() or pkg.extractfile(item).read() != (source / Path(item.name).name).read_bytes():
                raise ValueError("Bundle differs from reviewed source")
    return data


def main():
    args = argparse.ArgumentParser(description=__doc__)
    args.add_argument("--build", type=Path, required=True)
    args.add_argument("--desktop-sha", required=True)
    args.add_argument("--planner-sha", required=True)
    args.add_argument("--bundle", type=Path, required=True)
    args.add_argument("--out", type=Path, required=True)
    opts = args.parse_args()
    subprocess.run([sys.executable, "-I", "-B", str(ROOT / "scripts/pack-runtime.py"), "--verify"], check=True)
    src = ROOT / ".tools/portable-021"
    contents = {p: (ROOT / p).read_bytes() for p in FILES}
    contents["skydivekit.exe"] = verified(opts.build / "skydivekit.exe", opts.desktop_sha)
    contents["bin/mission.exe"] = verified(opts.build / "mission.exe", opts.planner_sha)
    contents.update(rust_notices(opts.build))
    contents["CPYTHON-COMPONENT-NOTICES.txt"] = verified(
        src / "CPYTHON-COMPONENT-NOTICES.txt",
        "5b2b63586ac47e1a041c2462facc4bcc29acc41b0e47281ae203846ef7928354")
    contents["CPYTHON-EXTRA-NOTICES.txt"] = verified(
        ROOT / "docs/licenses/cpython-extra-notices.txt",
        "04e6e509c9fb53185e8aecf2ddcc2cb239781c0ca28a0c24910637e750842c4a")
    contents[NAME] = plugin(opts.bundle)
    contents["docs/harness.md"] = (ROOT / "plugins/dsh-plugin-skydivekit/README.md").read_bytes()
    contents["START-HERE.txt"] = (ROOT / "docs/windows-start.txt").read_bytes()
    for file in (src / "runtime").rglob("*"):
        if file.is_file():
            contents[file.relative_to(src).as_posix()] = file.read_bytes()
    for filename, data in contents.items():
        path = Path(filename)
        if path.is_absolute() or ".." in path.parts or set(path.parts) & {".local", ".git", ".tools", ".env"}:
            raise ValueError("Private path in release")
        if re.search(rb"(?i)(?:\bsk-[a-f0-9]{32}\b|github_pat_[A-Za-z0-9_]{25,}|gh[pousr]_[a-z0-9]{25,})", data):
            raise ValueError("Possible credential in " + filename)
        if any(bytes(str(p), "utf-8").lower() in data.lower() for p in (Path.home(), ROOT)):
            raise ValueError("Local path in " + filename)
    contents["SHA256SUMS.txt"] = "".join(f"{sha(b)}  {p}\n" for p,b in sorted(contents.items())).encode()
    opts.out.mkdir(parents=True, exist_ok=True)
    package = opts.out / "SkydiveKit-0.3.0-windows-x64.zip"
    with zipfile.ZipFile(package, "w") as z:
        for p, data in sorted(contents.items()):
            z.writestr(zipfile.ZipInfo(p, (2026,12,16,0,0,0)), data, compress_type=zipfile.ZIP_DEFLATED)
    with zipfile.ZipFile(package) as z:
        if z.testzip() or set(z.namelist()) != set(contents) or any(z.read(p)!=b for p,b in contents.items()):
            raise ValueError("Archive verification failed")
    (opts.out / NAME).write_bytes(contents[NAME])
    sums = f"{sha(package.read_bytes())}  {package.name}\n{sha(contents[NAME])}  {NAME}\n"
    (opts.out / "SHA256SUMS.txt").write_bytes(sums.encode())
    print("Verified", len(contents), "files")
    print(sums)


if __name__ == "__main__":
    main()
