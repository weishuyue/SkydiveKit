# SkydiveKit 0.3.0 Windows 快速上手

[English](quickstart.md) · [下载发行版](https://github.com/weishuyue/SkydiveKit/releases)

## 准备

在 GitHub 下载 Windows x64 压缩包和同一版本的 SHA256SUMS.txt，比较下面两条命令中的 ZIP 摘要。把整个包解压到本机可写的短路径。程序尚未签名，请先阅读 START-HERE.txt 及 Windows 运行时许可说明。包内已附带 Python、Node.js、Playwright、Rust 规划器和离线插件。电脑需有 Chrome、记事本和 WebView2。运行时只在解压目录内使用。

```powershell
Get-FileHash .\SkydiveKit-0.3.0-windows-x64.zip -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

## 先体验普通话指令，无需密钥和麦克风

双击 `skydivekit.exe`，打开**多步任务**，密钥框留空。以下两项测试通过 Windows PowerShell 5.1 和 System.Speech 在内存中合成语音，需要本地普通话（`zh-CN`）识别和合成组件，均不打开麦克风。

1. 点**合成试音**（`DemoStart`）。识别合成的“查询包裹”后，应用会提示核对当前任务。试音本身不会启动任务。
2. **打断演练**（`DemoArmed`）会打开真实测试窗口。先关闭无关记事本，选择一个扣除任务栏后可用区域至少为 **1560 × 870 物理像素**的空闲屏幕和一个模拟包裹。点**打断演练**，等到显示“演练就绪”，勾选同意框并点**批准打断演练**，然后松开键鼠。
3. 程序绑定 Chrome 无痕测试页和新建空白记事本后，才开始识别合成的“停止”。请核对“已识别「停止」”提示和空白文档。演练预期显示“已停止 · 未核验”。即使超时，演练也不会发送键鼠输入或调用模型。

## 在线查询模拟包裹

1. 演练后点**准备下一次任务**，核对屏幕、模拟包裹和专用窗口组合。在遮罩输入框中保存 DeepSeek Flash 密钥，保存时只检查格式，推理时验证在线权限。要删除或轮换密钥，请在 Windows 凭据管理器中管理 `SkydiveKit/DeepSeek/Flash`。请勿在聊天里发送密钥。
2. 按需手动点**开启麦克风**。本机识别“查询包裹”或“查询取件码”只准备当前查询，执行仍需人工批准。聆听期间识别到“停止”会请求中止后续动作。尚未使用真实物理麦克风验证。
3. 同意把任务、近期上下文和测试窗口裁剪图交给 DeepSeek Flash 后，再勾选并点**批准本次任务**。此操作允许真实输入和最多 8 次可能计费的请求。进度条显示期间请保持键鼠空闲。程序会把记事本实际文字与所选虚构包裹的取件码独立比对，保留未保存的测试文档供检查。

**需要接管时**，按 Esc 或移动鼠标。已发出的输入无法自动撤销，已经发送的请求可能仍会计费。停止后如果程序仍处于最小化状态，可从任务栏恢复。请先检查两个目标窗口，避免重复写入。

普通单步模式仍然逐步审批。Harness 不能开启麦克风。[千问 Codex 技能](https://github.com/weishuyue/SkydiveKit/tree/main/integrations/skydivekit-qianwen)是独立交互测试，不包含在 Windows 压缩包内。单项图像或音频测试不足以确认实时音视频联合支持。

## 通过 Harness 发起任务

包内包含适用于 DeepSeek Harness Desktop 0.2.2-rc.5 的本地插件。请在解压目录打开 PowerShell，把安装路径改成自己的。脚本使用独立 Web 配置，不改日常配置。只监听本机回环地址，勿分享打印的网址。

```powershell
$dir = 'D:\Apps\DeepSeek Harness'
.\scripts\harness-web.ps1 install -HarnessDir $dir
.\scripts\harness-web.ps1 check -HarnessDir $dir
.\scripts\harness-web.ps1 start -HarnessDir $dir
```

在新会话输入 `/skydive-task start NP-279 6`，将 6 替换为所选显示器编号。请在两分钟内回到客户端核对并批准。同一会话中用 `/skydive-task status` 查进度，`/skydive-task stop` 请求停止，`/skydive-task readback` 只返回已核验的取件码。退出 Web 服务后，可运行 `.\scripts\harness-web.ps1 remove -HarnessDir $dir` 卸载。手动安装方法见[插件说明](https://github.com/weishuyue/SkydiveKit/tree/main/plugins/dsh-plugin-skydivekit)。

## 排错

- **语音不可用或超时**　检查 Windows 普通话组件。仅在使用麦克风时检查设备权限。演练超时不会启用输入，重试时请确认按钮写着“批准打断演练”。
- **无可用显示器**　检查任务栏以外的可用区域、屏幕分辨率和窗口位置，运行中请勿修改缩放或移动窗口。
- **运行时缺失**　核对压缩包摘要，重新完整解压到新目录。不要只复制 EXE。
- **其他编辑器或遮挡**　自行关闭私人记事本，把输入法浮窗、通知和遮挡物移出测试区域。
- **模型不可用**　检查 DeepSeek Flash 访问权限和网络。可先体验离线模拟收件箱。
- **结果未核验**　先查看目标再决定是否重试。反馈时只提供固定错误码、构建号、时间和样例编号，不要附上个人路径、聊天记录、令牌、桌面原图或密钥。
