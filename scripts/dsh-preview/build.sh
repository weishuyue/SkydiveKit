#!/bin/bash
# Build only from tracked runtime sources. Never copy a user profile or model.
set -euo pipefail
cd "$(dirname "$0")/../.."
version=$(node -p 'require("./plugins/dsh-skydivekit/package.json").version')
name="SkydiveKit-DSH-$version-mac-arm64"
archive="dsh-skydivekit-$version.tgz"
out="$PWD/.local/preview-$version"
mkdir -p "$out"
scratch=$(mktemp -d "$out/build.XXXXXX")
trap 'rm -rf "$scratch"' EXIT
dir="$scratch/$name"
mkdir -p "$dir"
export COPYFILE_DISABLE=1 LC_ALL=en_US.UTF-8
git diff --quiet HEAD -- desktop/app desktop/assets desktop/package*.json desktop/scripts/install-*.{js,py} || { echo 'Commit desktop changes before packaging.' >&2; exit 1; }
git archive HEAD desktop/{app,assets,package.json,package-lock.json,.npmrc,LICENSE,scripts/install-dsh.js,scripts/install-streaming-asr.py} | tar -xf - -C "$dir"
npm pack ./plugins/dsh-skydivekit --silent --ignore-scripts --offline --pack-destination "$out"
cp "$out/$archive" "$dir/"
cp scripts/dsh-preview/{Install.command,README.md,install-plugin.cjs} LICENSE "$dir/"
chmod 755 "$dir/Install.command"
(
  cd "$dir"
  find . -type f ! -name SHA256SUMS -print | LC_ALL=C sort | while IFS= read -r file; do
    shasum -a 256 "$file"
  done > SHA256SUMS
)
(
  cd "$scratch"
  zip -qrX "$name.zip" "$name"
  mv "$name.zip" "$out/"
)
(cd "$out" && shasum -a 256 "$name.zip" "$archive" > SHA256SUMS)
echo "$out/$name.zip"
