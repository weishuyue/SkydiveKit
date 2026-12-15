"""Collect notices for locked Windows registry dependencies after a Cargo build."""

from __future__ import annotations

import json
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

TARGET = "x86_64-pc-windows-msvc"
ROOT = Path(__file__).resolve().parents[1] / "src-tauri"
CARGO_HOME = Path(os.environ.get("CARGO_HOME") or Path.home() / ".cargo")
REGISTRY = (ROOT / CARGO_HOME / "registry" / "src").absolute()
LICENSE_DIRS = {"license", "licenses", "licence", "licences", "notices", "legal"}
LICENSE_NAME = re.compile(r"^(?:licen[sc]es?|copying|notices?|unlicense)(?:[._ -]|$)", re.I)
CRATES_IO = {
    "registry+https://github.com/rust-lang/crates.io-index",
    "sparse+https://index.crates.io/",
}


def metadata() -> list[dict]:
    result = subprocess.run(
        ["cargo", "metadata", "--locked", "--format-version", "1",
         "--filter-platform", TARGET, "--offline"],
        cwd=ROOT, capture_output=True, check=False,
    )
    if result.returncode:
        raise RuntimeError("Offline cargo metadata failed. Build the locked Windows target first.")
    packages = json.loads(result.stdout)["packages"]
    crates = [p for p in packages if (p.get("source") or "").startswith(("registry+", "sparse+"))]
    if not crates:
        raise RuntimeError("No registry dependencies found in the locked Windows graph.")
    return sorted(crates, key=lambda p: (p["name"], p["version"]))


def ordinary(path: Path, directory: bool = False) -> bool:
    """Reject symlinks, Windows junctions, devices and other special files."""
    info = path.lstat()
    if getattr(info, "st_file_attributes", 0) & stat.FILE_ATTRIBUTE_REPARSE_POINT:
        return False
    return (stat.S_ISDIR if directory else stat.S_ISREG)(info.st_mode)


def license_files(package: dict):
    manifest = Path(package["manifest_path"])
    root = manifest.parent
    if (manifest.name != "Cargo.toml" or root.name != f"{package['name']}-{package['version']}"
            or root.parent.parent != REGISTRY or not ordinary(REGISTRY, True)
            or not ordinary(root.parent, True) or not ordinary(root, True) or not ordinary(manifest)):
        raise RuntimeError("Unexpected registry layout or unsafe crate path.")

    # Never follow license_file as a path. It may only select an existing file
    # enumerated within this package root or the allowlisted license directories.
    declared = Path(package.get("license_file") or "")
    for entry in sorted(root.iterdir(), key=lambda p: p.name):
        if entry.name.lower() in LICENSE_DIRS and ordinary(entry, True):
            for child in sorted(entry.iterdir(), key=lambda p: p.name):
                if (not child.name.startswith(".") and ordinary(child)
                        and (child.suffix.lower() in {"", ".txt", ".md", ".rst", ".license"}
                             or child == root / declared or LICENSE_NAME.match(child.name))):
                    yield child.relative_to(root).as_posix(), child
        elif (LICENSE_NAME.match(entry.name) or entry == root / declared) and ordinary(entry):
            yield entry.name, entry


def read_text(path: Path) -> str | None:
    # Retain original line endings, whitespace, and any UTF-8 BOM.
    data = path.read_bytes()
    if not data.strip() or b"\0" in data:
        return None
    try:
        return data.decode("utf-8")
    except UnicodeDecodeError:
        return data.decode("latin-1")


def render(packages: list[dict]) -> tuple[str, int, int]:
    texts: dict[str, int] = {}
    missing = []
    lines = [
        "SkydiveKit third-party notices",
        f"Cargo registry dependencies for {TARGET}, including build dependencies.",
        "The package index refers to verbatim license texts by number.",
        "Identical texts are included once. NOASSERTION means no license expression was supplied.",
        "", "PACKAGE INDEX", "",
    ]
    for package in packages:
        name, version = package["name"], package["version"]
        if (not re.fullmatch(r"[A-Za-z0-9_-]+", name)
                or not re.fullmatch(r"[0-9A-Za-z.+-]+", version)):
            raise RuntimeError("Invalid crate identifier.")
        # Do not publish Cargo source IDs, local manifest paths, or private registry URLs.
        if package["source"] not in CRATES_IO:
            raise RuntimeError("Review the source URL of a non-crates.io registry dependency.")
        title = f"{name} {version}"
        lines.extend([title, "SPDX: " + (package.get("license") or "NOASSERTION"),
                      f"Source: https://crates.io/crates/{name}/{version}"])
        references = []
        for filename, path in license_files(package):
            text = read_text(path)
            if text is not None:
                number = texts.setdefault(text, len(texts) + 1)
                references.append(f"  [{number:04d}] {filename}")
        if not references:
            missing.append(title)
            references.append("  No license text found in the scanned package locations.")
        lines.extend([*references, ""])

    lines.extend(["PACKAGES WITHOUT COLLECTED TEXT", *(missing or ["None"]), "", "LICENSE TEXTS"])
    for text, number in texts.items():
        lines.extend(["", f"===== [{number:04d}] =====", text])
    return "\n".join(lines) + "\n", len(texts), len(missing)


def main() -> None:
    packages = metadata()
    report, unique, missing = render(packages)
    target = ROOT / "target"
    target.mkdir(exist_ok=True)
    if not ordinary(target, True):
        raise RuntimeError("Unsafe target directory.")
    output = target / "THIRD-PARTY-NOTICES.txt"
    if os.path.lexists(output) and not ordinary(output):
        raise RuntimeError("Unsafe notices output.")
    output.write_bytes(report.encode("utf-8"))
    print(f"{len(packages)} registry packages, {unique} unique texts, {missing} without collected text.")


if __name__ == "__main__":
    try:
        main()
    except RuntimeError as error:
        sys.exit(str(error))
    except (OSError, ValueError, KeyError) as error:
        sys.exit(f"Failed to collect notices ({type(error).__name__}).")
