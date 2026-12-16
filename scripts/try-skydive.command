#!/bin/zsh
set -eu
cd "${0:A:h}/.."
runtime="/Applications/DeepSeek Harness.app/Contents/Resources/runtime"
export PATH="$runtime/primary-runtime/dependencies/node/bin:$runtime/cli/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
if ! command -v dsh >/dev/null || ! command -v node >/dev/null; then
  echo "请先安装 DeepSeek Harness 和 Node.js。"
  exit 1
fi
if [[ "${1:-}" != --check && -z "${DEEPSEEK_API_KEY:-}" ]]; then
  read -rs 'DEEPSEEK_API_KEY?输入 DeepSeek API Key，直接回车仅试用本地功能 > '
  echo
  export DEEPSEEK_API_KEY
fi
exec node scripts/try-skydive.mjs "$@"
