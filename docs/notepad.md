# Notepad on Windows · 记事本真机测试

[Recorded observations](results/notepad-manual.json) · [8-second walkthrough](notepad-manual.mp4) · [Rust runner](../src-tauri/tests/notepad.rs) · [Supervisor](../scripts/notepad-demo.py)

![Scripted actions on a real Windows editor](notepad-manual.gif)

**What passed.** One complete run of the Rust core against a disposable Microsoft Notepad document. The inputs came from a script. The test used the same capture, action checks, approval controller, SendInput driver and readback as the desktop app. A narrowly scoped test policy approved each allowed action. The test did not drive the Tauri approval buttons or call a cloud model.

**实测范围。** 一次完整运行在真实 Windows 记事本中完成，动作由脚本提供，测试程序只批准指定步骤。截图、动作检查、审批控制器、系统输入和回读复用桌面端 Rust 核心。未通过 Tauri 界面逐个点选批准，也未在本次运行中请求模型。演示以实际截得的编辑区画面制作，每步展示两秒，未记录整块屏幕。

| Step | Input | Verified editor text |
| --- | --- | --- |
| 1 | Click (538, 248) within the 1076 × 496 editor | Empty |
| 2 | Type 你好世界 | 你好世界 |
| 3 | Backspace | 你好世 |
| 4 | Type ！ | 你好世！ |

Each step checks the window and child editor, accepts a single proposal and samples the editor again. The supervisor reads the edit control separately with WM_GETTEXT. The first click was in an already focused blank editor. Its check confirms maintained focus and empty text. The separate button fixture checks mouse-down and mouse-up delivery. The trace's proposal time excludes execution and human review.

**Failed attempts.** Initial launches failed foreground activation. A later attempt stopped at the overlap guard before taking the first screenshot. Restoring the dedicated window and centering it on one monitor let the run complete. Window switches, an active menu, user input or an overlapping window can still stop a run.

**启动失败记录。** 早期尝试未取得前台焦点，另一次被遮挡检查拦截。测试启动器改为恢复并居中放置专用窗口后完成。进入观察阶段后不会抢回焦点。切换窗口、菜单、遮挡或按住 Esc 都可能中止测试。

## Reproduce · 复现

Use an interactive Windows x64 session without personal Notepad windows. From the repository root, download **opt-in-test-programs** from [the recorded build](https://github.com/weishuyue/SkydiveKit/actions/runs/49571764937) and extract to `.local/bin`. Rename the extracted test program from `notepad.exe` to `skydivekit-notepad-test.exe` to avoid confusion with Windows Notepad. The test executable's SHA-256 at this build is `812dfc3b7f4bb9cbb56fd0091ad800f29766825202dae6a83f4a6cbdb36a1008`.

使用不含私人记事本窗口的 Windows 交互会话。在仓库根目录将上述构建的 **opt-in-test-programs** 解压到 `.local/bin`。将解压出来的测试程序 `notepad.exe` 重命名为 `skydivekit-notepad-test.exe`，核对上述哈希。请勿改动 Windows 系统文件。也可用下列命令自行编译测试程序，使用 Cargo 输出的测试程序路径替换示例中的路径。

```powershell
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features --test notepad --no-run
python -m pip install pywin32 psutil Pillow
python scripts/notepad-demo.py --binary .local/bin/skydivekit-notepad-test.exe --mode manual --record
```

The supervisor creates an empty file under `.local/notepad` and leaves the test document open for inspection. Never switch to a personal document. Inspect **all** eight files named `*-before.png` and `*-after.png` under the printed review directory. Only after checking the recorded reference, replace the directory below with that run's folder. This optional mode can cost money. A masked local dialog authorizes just the four illustrated steps. Each proposed action must match the test policy. No retries. A fresh editor image is sent only if it matches the reviewed reference within a 3 × 48 pixel caret tolerance.

启动器在 `.local/notepad` 建空白测试文件，测试后保留编辑器供核对。检查终端所示目录中的 8 张前后截图，确认只有测试内容。以下可选命令会产生 API 费用。将示例目录替换为刚刚核对过的目录。本机遮罩框只授权上面四步，每一步均校验模型动作。程序仅在实时图与对照图一致时发送编辑区，允许最多 3 × 48 像素范围内的光标闪烁差异。不会把回放图发给模型，也不会自动重试。

```powershell
python scripts/notepad-demo.py --binary .local/bin/skydivekit-notepad-test.exe --mode deepseek --reference .local/review-manual-xxxxxxxx --record
```

For presentation, run `node scripts/render-notepad.mjs .local/review-manual-xxxxxxxx` after installing Playwright and selecting a local Chrome with `CHROME_PATH`. This creates four review panels from the captured frames. Review them privately before any sharing. Raw images and editor traces are excluded from Git by default.
