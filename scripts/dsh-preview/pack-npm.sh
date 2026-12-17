#!/bin/bash
# Build a self-contained app payload, excluding Electron itself and speech weights.
set -euo pipefail
cd "$(dirname "$0")/../.."
[[ $(uname -sm) == "Darwin arm64" && $(node -p process.arch) == arm64 ]]
out="$PWD/.local/npm"
mkdir -p "$out"
tmp=$(mktemp -d "$out/build.XXXXXX")
trap 'rm -rf "$tmp"' EXIT
export COPYFILE_DISABLE=1 LC_ALL=en_US.UTF-8
git archive HEAD desktop/{app,assets,package.json,package-lock.json,.npmrc,LICENSE,scripts/install-streaming-asr.py} | tar -xf - -C "$tmp"
(
  cd "$tmp/desktop"
  npm ci --omit=dev --ignore-scripts --no-fund --no-audit --prefer-offline
  test -d node_modules/@koromix/koffi-darwin-arm64
  test ! -d node_modules/electron
  node -e 'const lock=require("./package-lock.json"); if(lock.packages["node_modules/electron"].version!=="45.7.0") throw Error("Refresh Electron checksum in bootstrap.py")'
)
# DSH can install directly from the GitHub subdirectory, too.
python3 - "$tmp/desktop" "$tmp/desktop.tar.gz" <<'PYTHON'
import gzip, os, sys, tarfile
os.chdir(sys.argv[1])
def stable(info):
    info.uid = info.gid = info.mtime = 0
    info.uname = info.gname = ""
    return info
with open(sys.argv[2], "wb") as f, gzip.GzipFile(filename="", fileobj=f, mode="wb", mtime=0) as gz:
    with tarfile.open(fileobj=gz, mode="w") as archive:
        for path in ["app", "assets", "node_modules", "LICENSE", "package.json", "scripts/install-streaming-asr.py"]:
            archive.add(path, filter=stable)
PYTHON
mv "$tmp/desktop.tar.gz" plugins/dsh-skydivekit/desktop.tar.gz
npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination "$out"
