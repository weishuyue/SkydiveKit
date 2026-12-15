# Notepad on Windows · 记事本真机测试

[DeepSeek JSON](results/notepad-deepseek.json) · [MP4](notepad-deepseek.mp4) · [Scripted JSON / 固定动作](results/notepad-manual.json) · [Scripted GIF](notepad-manual.gif) · [Scripted MP4](notepad-manual.mp4) · [Rust runner](../src-tauri/tests/notepad.rs) · [Supervisor](../scripts/notepad-demo.py)

![Editor frames from the supervised DeepSeek run / DeepSeek 受监督测试的编辑区画面](notepad-deepseek.gif)

**2026-12-15 · Windows x64 · `b03c4c9a`.** Two runs of the Rust test completed all four steps in separate blank Notepad documents. The first used scripted actions without API calls. The second sent four fresh 1076 × 496 editor crops to `deepseek-flash`, each with a separate instruction from the test runner. The model proposed one action per request. A preapproved test policy checked each action before real Windows input. This did not test autonomous planning, manual approval at each step or the packaged Tauri Cloud interface.

**实测范围。** Rust 测试程序在两份独立的空白记事本文档中分别完成四步。第一次使用固定动作，未调用 API。第二次每步都重新截取 1076 × 496 的编辑区，核验后连同该步指令发给 `deepseek-flash`，共四次。模型每次只提议一个动作，预先授权的测试策略逐项审核后才发送真实系统输入。此次未测试自主规划、人工逐步审批或发行包的 Tauri 云端界面。

| Step / 步骤 | Action in both runs / 两次动作 | Verified text / 控件回读 | DeepSeek proposal / 提议耗时 |
| --- | --- | --- | ---: |
| 1 | Click / 点击 (538, 248) | Empty / 空白 | 751 ms |
| 2 | Type / 输入 `你好世界` | `你好世界` | 435 ms |
| 3 | Backspace / 退格 | `你好世` | 531 ms |
| 4 | Type / 输入 `！` | `你好世！` | 486 ms |

The Rust core rechecked the target, dispatched via `SendInput` and captured the result. The supervisor independently read the editor via `WM_GETTEXT` after every step. The blank editor already had focus before the click. The check confirmed only that it stayed focused and empty. A [separate button test](results/deepseek-button.json) recorded mouse events. Proposal time runs from permission to send through receipt of the proposal, excluding approval and execution.

Rust 核心重验窗口和编辑控件后通过 `SendInput` 执行动作，再次截图。监督程序每步都用 `WM_GETTEXT` 独立回读文本。首步点击前编辑区已有焦点，只核实了焦点保持、文本仍为空。鼠标事件另见[按钮测试](results/deepseek-button.json)。表中计时从允许发送到收到动作提议，不含审批与执行。

**Earlier scripted attempts.** Initial launches failed foreground activation. A later attempt stopped at the overlap guard before the first screenshot. The scripted run completed after the launcher restored and centered the test window on one monitor. Once observation starts, it does not reclaim focus. Hold Esc to cancel.

**固定动作的早期失败记录。** 启动时曾未取得前台焦点，另一次在首次截图前被遮挡检查拦截。测试启动器改为恢复并居中放置专用窗口后完成。进入观察阶段后不会抢回焦点。切换窗口、菜单或遮挡都可能中止测试。按住 Esc 可取消。

## Reproduce · 复现

Use an interactive Windows x64 session with Python 3.10+ and no personal Notepad windows. From the repository root, extract **opt-in-test-programs** from [the recorded build](https://github.com/weishuyue/SkydiveKit/actions/runs/49571764937) to `.local/bin`. Rename only the extracted test program from `notepad.exe` to `skydivekit-notepad-test.exe`. Verify the recorded build before running it.

使用已安装 Python 3.10+、没有私人记事本窗口的 Windows x64 交互会话。在仓库根目录将上述构建的 **opt-in-test-programs** 解压到 `.local/bin`。只将解压出来的测试程序 `notepad.exe` 改名为 `skydivekit-notepad-test.exe`，运行前核对哈希。请勿改动 Windows 系统文件。

```powershell
$binary = '.local/bin/skydivekit-notepad-test.exe'
$verifiedBuild = '812dfc3b7f4bb9cbb56fd0091ad800f29766825202dae6a83f4a6cbdb36a1008'
if ((Get-FileHash -LiteralPath $binary -Algorithm SHA256).Hash -ne $verifiedBuild) {
    throw 'Unexpected test binary'
}
```

Alternatively, compile the test locally and copy Cargo's test executable to `.local/bin/skydivekit-notepad-test.exe`. The recorded SHA-256 applies only to the downloaded build. 也可自行编译，将 Cargo 输出的测试程序复制到上述路径。指定哈希只适用于对应的下载版本。

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features --test notepad --no-run
```

### Scripted run · 固定动作测试

This sends real input to a new test document. Keep it in the foreground. 此命令会向新建测试文档发送真实输入，请保持测试窗口在前台。

```powershell
$binary = '.local/bin/skydivekit-notepad-test.exe'
python -m pip install pywin32 psutil Pillow
python scripts/notepad-demo.py --binary $binary --mode manual --record
```

### Optional live run · 可选在线测试

The supervisor creates a blank file under `.local/notepad` and leaves it open for inspection. Review all eight `*-before.png` and `*-after.png` files in the printed review directory. Confirm they contain only test data, then substitute that directory below. **Choose one live command.** Each run authorizes up to four billable API calls without retries. Before each upload, the fresh editor crop must match that step's reviewed before-image. Differences must fit inside a 3 × 48 pixel box to allow for a blinking caret. The default command opens a local masked key prompt with a single four-step approval.

启动器在 `.local/notepad` 新建空白文件，测试后保留编辑器供核对。检查终端所示目录中的 8 张前后截图，确认仅含测试内容，将下方路径替换为该目录。**在线命令二选一**，每次运行最多授权四次计费请求，无自动重试。每次上传前，实时编辑区须与该步已审核的操作前截图一致，仅容许差异落在 3 × 48 像素范围内，以兼容光标闪烁。默认命令弹出本地密钥掩码输入框，一次批准四步。

```powershell
python scripts/notepad-demo.py --binary $binary --mode deepseek --reference .local/review-manual-xxxxxxxx --record
```

**Recorded opt-in path.** The live run used the flag below with the independently verified SHA-256 above. This skips the masked prompt and requires `DEEPSEEK_API_KEY` in the supervisor's process environment. The supervisor passes it only to the Rust test child. Use the reviewed directory and a fresh document. Never put a key in the command line or substitute a digest computed from an unverified download.

**本次实测的授权方式。** 下列参数使用上文独立核对过的 SHA-256，跳过掩码输入框。需事先在监督程序的进程环境中安全提供 `DEEPSEEK_API_KEY`，监督程序只向 Rust 测试子进程传递密钥。仅使用已审核的参考目录和新建测试文档。勿将密钥写入命令行，勿用未经核验的下载文件自行计算哈希来授权。

```powershell
python scripts/notepad-demo.py --binary $binary --mode deepseek --reference .local/review-manual-xxxxxxxx --record --approve-four-steps-for-sha256 $verifiedBuild
```

For presentation, run `node scripts/render-notepad.mjs .local/review-manual-xxxxxxxx` after installing Playwright and selecting a local Chrome with `CHROME_PATH`. This creates four review panels from the captured frames. Review them privately before any sharing. Raw images and editor traces are excluded from Git by default.

如需制作演示，安装 Playwright，用 `CHROME_PATH` 指定本地 Chrome，再将上述命令的目录换成实际记录目录。脚本用采集到的画面生成四张展示图。原始截图和编辑记录默认由 Git 忽略，分享前请单独检查。
