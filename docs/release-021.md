# Rebuilding the 0.2.1 Windows preview

[中文说明](#中文说明) · [Release](https://github.com/weishuyue/SkydiveKit/releases/tag/v0.2.1) · [Exact hashes and test results](results/desktop-021.json)

Use Windows x64, stable Rust MSVC with the Windows SDK and C++ build tools, WebView2, Python 3.10+ and Node 22 with npm. Start from the tag in a clean checkout. [The workflow](../.github/workflows/check.yml) shows the build steps including the dependency report. The shipped executables and report came from [29af7143](https://github.com/weishuyue/SkydiveKit/actions/runs/49599089323). The tag adds tests, packaging and documentation. A fresh compiler run may change executable hashes. Use the matching pair from a single build. The GUI embeds the planner digest at compile time.

```powershell
git checkout v0.2.1
Push-Location src-tauri
cargo build --locked --release --no-default-features --example mission
$env:SKYDIVE_PLANNER_SHA = (Get-FileHash target/release/examples/mission.exe -Algorithm SHA256).Hash.ToLowerInvariant()
cargo build --locked --release
Pop-Location
```

For packaging, put the reviewed `skydivekit.exe`, `mission.exe` and `THIRD-PARTY-NOTICES.txt` together in `.tools/build`. The two examples below use the published executables' SHA-256 values. Review your own build and use its actual digests when repackaging. Use the original CI report if the dependency graph and notices are unchanged. The script rejects a different report until its contents and the corresponding notice pins have been reviewed.

```powershell
python -I -B scripts/pack-runtime.py
python -I -B scripts/pack-runtime.py --verify
npm pack ./plugins/dsh-plugin-skydivekit --ignore-scripts --pack-destination .tools
python -I -B scripts/package-windows.py --build .tools/build --desktop-sha 5ce8fc14208017cd2cef984c665e0e9edf54e5a80e84c3a1c9f0f33e0bd32354 --planner-sha 13caaef7164d3e018c9acc5ca99a1fdb7b0d1455a78eea2b62033fbd4af5183c --bundle .tools/dsh-plugin-skydivekit-0.2.1.tgz --out .tools/dist
```

The runtime builder verifies pinned downloads. The packager compares all six tar entries to the plugin source, checks dependency notices against Cargo.lock, scans for credentials and local paths, then reopens the ZIP and compares each member. Compare published files with the [release checksums](https://github.com/weishuyue/SkydiveKit/releases/download/v0.2.1/SHA256SUMS.txt). Checksums alone do not establish publisher identity. No signing certificate is used.

Before using or redistributing the bundled Windows runtime, review and agree to the Additional Conditions in `runtime/python/LICENSE.txt`. Consult `START-HERE.txt` and the component licenses. The MIT license covers the project's own code.

## 中文说明

在全新 Windows x64 工作区检出发布标签，使用 Rust MSVC、Windows SDK、C++ 工具、WebView2、Python 和 Node.js 22。先编译规划器，再把其摘要传给 Tauri 编译。发行包中的两个程序取自同一构建。后续提交只增加测试、打包和文档。自行构建的二进制摘要可能变化，请核对后成对替换。

打包前将两个程序和 CI 生成的依赖许可报告放入 `.tools/build`，按上文命令构建运行时、插件和发行包。依赖变更后要复核许可正文和校验值。脚本核对插件源码、运行时清单、许可和 ZIP 内容。程序未签名，SHA-256 用于比对文件。使用或再分发前请阅读 `START-HERE.txt` 和附带的各项许可条件。
