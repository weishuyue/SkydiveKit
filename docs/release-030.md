# Rebuilding the 0.3.0 Windows preview

[中文说明](#中文说明) · [Release](https://github.com/weishuyue/SkydiveKit/releases/tag/v0.3.0) · [Exact hashes and test results](results/desktop-030.json)

Use Windows x64, stable Rust MSVC with the Windows SDK and C++ build tools, WebView2, Python 3.10+ and Node 22 with npm. Start from the tag in a clean checkout. [The workflow](../.github/workflows/check.yml) shows the build steps including the dependency report. The shipped executables and report came from [08691f51](https://github.com/weishuyue/SkydiveKit/actions/runs/49677596504). The tag adds [interactive Codex skill changes](https://github.com/weishuyue/SkydiveKit/commit/c3e3859993ab8e1bb108317685869153e77607cb), CI checks, documentation and measured results. The skill is distributed as source, outside the desktop ZIP. A fresh compiler run may change executable hashes. Use the matching pair from a single build. The GUI embeds the planner digest at compile time.

```powershell
git checkout v0.3.0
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
python -I -B scripts/package-windows.py --build .tools/build --desktop-sha df03729550a76cc4b71c6a6c12a5d37869e8211a4f546be5cfadd309ff4995e1 --planner-sha 3478cddd8493236d2037ed0ada95190e873ee072c27fa884074dfbc254f13a16 --bundle .tools/dsh-plugin-skydivekit-0.3.0.tgz --out .tools/dist
```

The runtime builder verifies pinned downloads. The packager compares all six tar entries to the plugin source, checks dependency notices against Cargo.lock, scans for credentials and local paths, then reopens the ZIP and compares each member. Compare published files with the [release checksums](https://github.com/weishuyue/SkydiveKit/releases/download/v0.3.0/SHA256SUMS.txt). Checksums alone do not establish publisher identity. No signing certificate is used.

Before using or redistributing the bundled Windows runtime, review and agree to the Additional Conditions in `runtime/python/LICENSE.txt`. Consult `START-HERE.txt` and the component licenses. The MIT license covers the project's own code.

The separate skill ZIP contains the three tracked files in `integrations/skydivekit-qianwen` and the repository license. Compare these files with the tag before installing. To rebuild its contents from the checkout, run the following in PowerShell. Archive metadata may differ.

```powershell
git archive --format=zip --output=.tools/skill-source.zip v0.3.0:integrations/skydivekit-qianwen
Expand-Archive .tools/skill-source.zip .tools/skydivekit-qianwen
Copy-Item LICENSE .tools/skydivekit-qianwen/LICENSE
Compress-Archive .tools/skydivekit-qianwen .tools/skydivekit-qianwen-0.3.0.zip
```

## 中文说明

单独的千问技能 ZIP 包含技能目录中的三个受版本管理的文件和项目许可。安装前请核对源码。上方 PowerShell 命令可重建相同内容，压缩包元数据可能有差异。

在全新 Windows x64 工作区检出发布标签，使用 Rust MSVC、Windows SDK、C++ 工具、WebView2、Python 和 Node.js 22。先编译规划器，再把其摘要传给 Tauri 编译。发行包中的两个程序取自同一构建。后续提交增加了单独提供的 Codex 技能更新、CI、文档和实测记录，未更换包内的客户端、规划器和插件。自行构建的二进制摘要可能变化，请核对后成对替换。

打包前将两个程序和 CI 生成的依赖许可报告放入 `.tools/build`，按上文命令构建运行时、插件和发行包。依赖变更后要复核许可正文和校验值。脚本核对插件源码、运行时清单、许可和 ZIP 内容。程序未签名，SHA-256 用于比对文件。使用或再分发前请阅读 `START-HERE.txt` 和附带的各项许可条件。
