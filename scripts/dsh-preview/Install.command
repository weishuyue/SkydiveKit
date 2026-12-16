#!/bin/zsh
# Run from the extracted preview. No shell evaluation of package metadata.
set -euo pipefail
umask 077
export LC_ALL=en_US.UTF-8
cd "${0:A:h}"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
runtime="/Applications/DeepSeek Harness.app/Contents/Resources/runtime"
fail() { print -u2 -- "$1"; exit 1; }
[[ "$(uname -sm)" == "Darwin arm64" ]] || fail '此预览版仅测试了 Apple 芯片 Mac。'
[[ -x "$runtime/cli/bin/dsh" ]] || fail '请先将 DeepSeek Harness 安装到“应用程序”，打开一次后退出。'
[[ "${DSH_HOME:-$HOME/.dsh}" == "$HOME/.dsh" ]] || fail '预览版仅支持默认 DSH 目录 ~/.dsh。'
export DSH_HOME="$HOME/.dsh"
plugins="$DSH_HOME/local-plugins"
asr="$plugins/skydivekit-asr-v1"
for tool in node npm; do
  command -v "$tool" >/dev/null || fail '请先安装 Node.js 22.13 或更高版本和 npm。'
done
node -e 'const [a,b]=process.versions.node.split(".").map(Number);process.exit(a>22||a===22&&b>=13?0:1)' || fail '请升级到 Node.js 22.13 或更高版本。'
archives=(dsh-skydivekit-*.tgz(N))
(( ${#archives} == 1 )) || fail '未找到唯一的插件安装包，请重新解压。'
archive=$archives[1]
/usr/bin/shasum -a 256 -c SHA256SUMS >/dev/null || fail '文件校验失败，请重新下载完整压缩包。'
if [[ ! -d "$asr" ]]; then
  python=""
  for candidate in python3.12 python3.11 python3; do
    if command -v "$candidate" >/dev/null && "$candidate" -c 'import sys;sys.exit(sys.version_info[:2] not in [(3,11),(3,12)])'; then
      python=$candidate
      break
    fi
  done
  [[ -n "$python" ]] || fail '首次安装本机语音识别需要 Python 3.11 或 3.12。'
fi
if [[ "${1:-}" == --check ]]; then
  print '安装文件和依赖检查通过。'
  exit 0
fi
[[ -f "$DSH_HOME/profiles/desktop/package.json" ]] || fail '请先打开 DeepSeek Harness 初始化桌面配置，再完全退出。'
[[ $# == 0 ]] || fail '仅支持 --check 或不带参数启动。'
print '准备安装 SkydiveKit 桌面语音，使用 DeepSeek 官方 API。'
print '语音在本机转写。复杂指令会把文字和屏幕画面发送到 DeepSeek，可能产生费用。'
print '请先保存工作并完全退出 DeepSeek Harness。'
if /usr/bin/pgrep -x 'DeepSeek Harness' >/dev/null; then
  fail '请按 ⌘Q 退出 DeepSeek Harness 后再运行安装程序。'
fi
# Resolve the runtime without enabling third-party package lifecycle hooks.
print '正在安装桌面运行时…'
(
  cd desktop
  npm ci --ignore-scripts --no-fund --no-audit --prefer-offline
  node node_modules/electron/install.js
  node -e 'require("node:fs").accessSync(require("electron"),1)'
)
if [[ ! -d "$asr" ]]; then
  print '正在安装本机普通话识别模型…'
  "$python" desktop/scripts/install-streaming-asr.py
fi
"$asr/env/bin/python" -I desktop/app/streaming-asr.py "$asr" </dev/null | grep -q '"ready":true' || fail '本机识别模型未就绪。'
if ! /usr/bin/security find-generic-password -s org.skydivekit.desktop.deepseek -a DeepSeek >/dev/null 2>&1; then
  print '请按钥匙串提示输入 DeepSeek 官方 API 密钥，输入不会显示。'
  /usr/bin/security add-generic-password -s org.skydivekit.desktop.deepseek -a DeepSeek -l 'SkydiveKit · DeepSeek 官方 API' -w
fi
mkdir -p "$plugins"
if [[ -e "$plugins/$archive" ]]; then
  cmp -s "$archive" "$plugins/$archive" || fail '同版本的本地安装包内容不同，已停止。'
else
  cp "$archive" "$plugins/$archive"
fi
backup=$(mktemp -d "$plugins/before-skydivekit.XXXXXX")
for file in package.json pnpm-lock.yaml pnpm-workspace.yaml cordis.yml cordis.patch.yml; do
  source="$DSH_HOME/profiles/desktop/$file"
  if [[ -f "$source" ]]; then cp "$source" "$backup/"; fi
done
print "原插件配置已备份到 $backup"
export PATH="$runtime/primary-runtime/dependencies/node/bin:$runtime/cli/bin:$PATH"
dsh plugin --profile desktop add --ignore-scripts "$plugins/$archive"
dsh plugin --profile desktop list --depth 0 | grep -F 'dsh-skydivekit@' >/dev/null || fail '未找到已安装的插件，请检查 DSH 的 desktop 配置。'
cmp -s <(tar -xOf "$archive" package/package.json) "$DSH_HOME/profiles/desktop/node_modules/dsh-skydivekit/package.json" || fail '插件版本与安装包不一致。'
node desktop/scripts/install-dsh.js
touch "$plugins/skydivekit-use-keychain"
print '安装完成。打开 DeepSeek Harness → 右侧栏 → SkydiveKit → 启动。'
