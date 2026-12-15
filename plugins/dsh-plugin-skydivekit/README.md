# SkydiveKit for DeepSeek Harness

**Windows · local Web profile · 0.2.1**

[English](#english) · [中文](#中文)

## English

The human command `/skydive-task` asks the Windows app to look up a sample parcel in an isolated Chrome Incognito window, copy its collection code to a blank Notepad window and verify it. It uses the same execution engine and local approval as the SkydiveKit task lab. It can coexist with the separate `/skydive` plugin.

### Install in an isolated Web profile

Use DeepSeek Harness Desktop **0.2.2-rc.5**, the complete SkydiveKit **0.2.1** Windows package, WebView2, Chrome and Notepad. Reserve a clear display with a work area of at least 1560 × 870 pixels. Verify the downloaded archives against the release checksums before extracting. Keep the runtime folders next to the executable.

In PowerShell, replace the example paths with your installation and download locations. The commands launch the CLI bundled with Desktop and leave the normal Desktop profile untouched.

```powershell
$env:DSH_DESKTOP_DIR = 'D:\Apps\DeepSeek Harness'
$dsh = Join-Path $env:DSH_DESKTOP_DIR 'resources\runtime\cli\bin\dsh.cmd'
$env:DSH_HOME = Join-Path $env:LOCALAPPDATA 'SkydiveKit\HarnessWeb'
$env:SKYDIVEKIT_EXE = (Resolve-Path 'D:\Apps\SkydiveKit\skydivekit.exe').Path
$env:SKYDIVEKIT_SHA256 = (Get-FileHash -LiteralPath $env:SKYDIVEKIT_EXE -Algorithm SHA256).Hash
$bundle = (Resolve-Path '.\dsh-plugin-skydivekit-0.2.1.tgz').Path.Replace('\', '/')
& $dsh --version
& $dsh plugin --profile web add "file:$bundle" --offline --ignore-scripts
& $dsh web --no-open --host 127.0.0.1 --port 0
```

Open the printed loopback URL locally. Keep its token private. Use a new chat. On subsequent launches set the same environment variables, use the previously verified executable digest and run the last command. From a source checkout the bundle path can instead point at `.\plugins\dsh-plugin-skydivekit`.

### Run

Enter one line at a time. Replace `6` with the number of the dedicated Windows display shown by the task lab.

```text
/skydive-task help
/skydive-task start NP-279 6
/skydive-task status
/skydive-task readback
```

1. In the Windows app, check the sample parcel, selected display and allowed test windows. Save a DeepSeek API key locally in Windows Credential Manager if needed. Never paste a key into Harness.
2. Close unrelated Notepad windows, leave the test display clear and approve **one run** within 120 seconds. The app sends the goal, prior actions and test-window crops to DeepSeek Flash, up to **eight billable calls**. The command registry itself makes no model call.
3. Leave the mouse and keyboard idle while the task runs. Use the app's stop control or `/skydive-task stop` to request cancellation. Confirm the final state with `status`. Input or a focus change can interrupt the task.
4. Only `verified` permits `readback` to return a six-character code. Command responses can appear in the Harness session log. The plugin suppresses screenshots, event text, credentials and file paths. Use sample data only.

Allowed parcels are `RK-374`, `RK-962`, `RK-683`, `NP-643`, `NP-279`, `NP-836`, `HX-428`, `HX-739` and `HX-964`. The plugin accepts display numbers 1–99 and allows one active task per plugin instance. Use the original chat for status, stop and readback. Restarting Harness loses that session binding. If disconnected, use the local stop control.

### Troubleshooting and removal

- **Unknown command** — Verify the Web profile, `DSH_HOME` and exact Harness version. The bundle is for interactive Web slash commands.
- **No approval window** — Check the selected display and package layout. Use a local absolute EXE path without links or junctions. If the executable changed, verify the new distribution before updating the pinned SHA256. A digest computed from a file alone cannot prove its origin.
- **No code** — Check the application for interruptions, an expired approval or a credential error. Retry only after the previous task has stopped. The local status and stop markers live under `%LOCALAPPDATA%\SkydiveKit\bridge\<ticket>`. Keep that directory private and writable by the current user.
- **Stopped** — `status` reports a fixed reason code only after stopping. For `input_interlock` or `focus_lost`, restore a clear, idle display. For `task_expired`, request a new approval. For `provider_error`, check the local model settings. Unrecognized reasons become `unknown`.

Stop active work, close SkydiveKit, then stop the Web server with Ctrl+C. In the same PowerShell session run the following command.

```powershell
& $dsh plugin --profile web remove dsh-plugin-skydivekit
```

Removing the plugin leaves the app, saved Windows credential and local records in place.

## 中文

`/skydive-task` 用于发起专用测试任务。SkydiveKit 从 Chrome 独立无痕窗口查询样例包裹，把取件码写入新建空白记事本并回读。它与独立的 `/skydive` 插件可以共存。该扩展通过本地包安装，使用 Harness Web 的人工命令入口。

### 安装与启动

1. 准备 DeepSeek Harness Desktop **0.2.2-rc.5**、完整的 SkydiveKit **0.2.1** Windows 运行包、WebView2、Chrome 和记事本。先核对发布文件的 SHA256，解压后保持运行时目录与应用的位置关系。专用屏幕可用工作区至少为 1560 × 870 像素。
2. 按上方 PowerShell 示例修改三个路径，分别指向 Harness 安装目录、应用可执行文件和插件压缩包。直接从源码安装时可将压缩包路径换成 `.\plugins\dsh-plugin-skydivekit`。命令通过 `DSH_HOME` 隔离 Web 配置，保留原有 Desktop 配置。
3. 在本机打开终端打印的回环地址，勿分享其中的令牌。新建一个会话，逐行输入上方四条命令。把示例 `6` 换成应用列出的专用显示器编号。重新启动时，使用相同的环境变量和此前核对的哈希值，再运行最后一条 Web 启动命令。

### 审批、接管与回读

- 在本机应用核对包裹、屏幕和允许的两个测试窗口。需要时在应用内保存 DeepSeek 密钥到 Windows 凭据管理器。请勿向聊天窗口粘贴密钥。
- 关闭无关记事本窗口，保持测试屏空闲。120 秒内人工批准一次。应用会把任务、历史操作与测试窗口局部图像交给 DeepSeek Flash，最多 **8 次计费请求**。Harness 命令本身不调用模型。
- 执行期间松开键鼠。接管或失焦可能中断任务。使用本机停止按钮或 `/skydive-task stop` 请求停止，再用 `/skydive-task status` 核对。仅在 `verified` 时，`/skydive-task readback` 才会返回六位取件码。
- 只允许上方列出的九个包裹和 1–99 的显示器编号。每个插件实例一次运行一个任务。必须在原会话查状态、停止和回读。重启后绑定会失效，失联时在本机停止。Harness 可能在会话日志中保存命令结果，仅使用样例数据。

### 排错与卸载

命令不可见时，检查 Harness 版本、Web 配置和 `DSH_HOME`。未出现审批窗口时，检查屏幕编号、完整运行包和本地绝对路径，避免符号链接及目录联接。哈希不符时先核验新发布包的来源再更新。无取件码时在应用检查过期、接管和凭据提示。保管好当前用户的 `%LOCALAPPDATA%\SkydiveKit\bridge\<ticket>` 任务目录。

仅在 `stopped` 状态显示预定义原因码。`input_interlock` 或 `focus_lost` 表示需重新确认屏幕空闲和窗口焦点。`task_expired` 需要重新发起审批。`provider_error` 需要检查本机模型配置。其他未识别的原因统一显示为 `unknown`。

停止任务，关闭应用，按 Ctrl+C 停止 Web 服务，在同一 PowerShell 会话运行上方卸载命令。卸载插件后保留桌面应用、Windows 凭据和本地记录。

## Developer checks / 开发验证

From the repository root, set `DSH_DESKTOP_DIR` as above. The first command uses a fake child process. The second installs the actual bundle offline into a temporary real Harness Web profile, submits slash commands through `ctx.commands.execute` with an in-memory session, verifies rejection of a bad digest and removes the plugin. It opens no browser or desktop app. To test a packed archive set `SKYDIVEKIT_BUNDLE` to its absolute path.

```powershell
node --test tests/harness-mission.test.mjs
node tests/harness-mission-live.mjs --offline
```

For a supervised desktop test only, set the executable and digest as above and run `node tests/harness-mission-live.mjs`. After `READY` enter `start NP-279 6`, `status`, `stop` or `readback`, then `exit`. This probe permits only DISPLAY6. It exercises the real command registry using an in-memory test session, without the Web UI. A live approved task can incur API charges.

首条测试使用替身进程。`--offline` 会真实安装和卸载插件，通过内存会话调用命令注册表，验证错误哈希被拒绝。它不启动桌面应用。去掉该参数后只能在专用 DISPLAY6 上做人工监督的实机测试，批准后可能计费。注册表测试不能代替浏览器界面测试。

Official references / 官方资料 · [Plugin bundles](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/user/develop/basic/publish.md) · [Human commands](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/interaction/commands/README.md) · [CLI](https://github.com/deepseek-ai/deepseek-harness/blob/master/docs/cli-help.md)
