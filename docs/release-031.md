# Rebuilding the 0.3.1 Windows preview

[中文说明](#中文说明) · [Release](https://github.com/weishuyue/SkydiveKit/releases/tag/v0.3.1) · [Exact hashes and test results](results/desktop-031.json)

Use Windows x64, stable Rust MSVC with the Windows SDK and C++ build tools, WebView2, Python 3.10+ and Node 22 with npm. Start from the tag in a clean checkout. [The workflow](../.github/workflows/check.yml) shows the build steps including the dependency report. The shipped executables and report came from [0bb05c10](https://github.com/weishuyue/SkydiveKit/actions/runs/49688179675). The tag adds the test report, reproductions and documentation. A fresh compiler run may change executable hashes. Use the matching pair from a single build. The GUI embeds the planner digest at compile time.

```powershell
git checkout v0.3.1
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
python -I -B scripts/package-windows.py --build .tools/build --desktop-sha e2405327f305b000afd01cc7dcfc1a8bcfcb0e79eeda3323aed4d07d60c670cd --planner-sha 728fc74ad7f6f841371cefc3b0abdf221dc0c0ba52b6e415a7f8b9464b4827e0 --bundle .tools/dsh-plugin-skydivekit-0.3.1.tgz --out .tools/dist
```

The runtime builder verifies pinned downloads. The packager compares all six tar entries to the plugin source, checks dependency notices against Cargo.lock, scans for credentials and local paths, then reopens the ZIP and compares each member. Compare published files with the [release checksums](https://github.com/weishuyue/SkydiveKit/releases/download/v0.3.1/SHA256SUMS.txt). Checksums alone do not establish publisher identity. No signing certificate is used.

Before using or redistributing the bundled Windows runtime, review and agree to the Additional Conditions in `runtime/python/LICENSE.txt`. Consult `START-HERE.txt` and the component licenses. The MIT license covers the project's own code.

The optional [Qianwen skill](qianwen-030.md) remains a separate experiment from 0.3.0. This release contains the Windows ZIP, the local Harness plugin and their checksums.

## 中文说明

在全新 Windows x64 工作区检出发布标签，使用 Rust MSVC、Windows SDK、C++ 工具、WebView2、Python 和 Node.js 22。先编译规划器，再把其摘要传给 Tauri 编译。发行包中的两个程序取自同一构建。后续提交增加了界面重现、文档和实测记录，未更换包内的客户端、规划器和插件。自行构建的二进制摘要可能变化，请核对后成对替换。

打包前将两个程序和 CI 生成的依赖许可报告放入 `.tools/build`，按上文命令构建运行时、插件和发行包。依赖变更后要复核许可正文和校验值。脚本核对插件源码、运行时清单、许可和 ZIP 内容。程序未签名，SHA-256 用于比对文件。使用或再分发前请阅读 `START-HERE.txt` 和附带的各项许可条件。 使用或再分发 Windows 运行时前，请阅读并同意 `runtime/python/LICENSE.txt` 中的附加条件。千问交互技能沿用 0.3.0 的独立实验。
