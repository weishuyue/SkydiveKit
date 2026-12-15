# SkydiveKit 0.2.1 Windows 快速上手

[English](quickstart.md) · [下载发行版](https://github.com/weishuyue/SkydiveKit/releases)

## 准备

在 GitHub 下载 Windows x64 压缩包和同一版本的 SHA256SUMS.txt，比较下面两条命令中的 ZIP 摘要。把整个包解压到本机可写的短路径。程序尚未签名，请先阅读 START-HERE.txt 及 Windows 运行时许可说明。包内已附带 Python、Node.js、Playwright、Rust 规划器和离线插件。电脑需有 Chrome、记事本和 WebView2。运行时只在解压目录内使用。

```powershell
Get-FileHash .\SkydiveKit-0.2.1-windows-x64.zip -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

## 跑一次可核验的任务

1. 使用隔离的 Windows 会话，先关闭无关记事本。给测试窗口留出空间。扣除任务栏后，可用工作区至少需要 **1560 × 870 物理像素**，可以使用单屏。鼠标请避开可能弹出浮窗的区域。
2. 双击 `skydivekit.exe`，进入**多步任务**。选择显示器、模拟包裹和专用的 Chrome 无痕窗口与新记事本组合。当前不允许选择私人应用或文档。
3. 在遮罩输入框中配置 DeepSeek Flash。保存后密钥进入当前用户的 Windows 凭据管理器。保存只做离线格式检查，推理时才会验证在线权限。需要删除或轮换密钥时，管理普通凭据 `SkydiveKit/DeepSeek/Flash`。请勿在聊天里发送密钥。
4. 核对范围并批准这一轮。每轮最多八次可能计费的模型请求。模型接收网页或编辑区裁剪图、任务和近期上下文，按钮坐标和隐藏答案留在本地。程序最小化，进度条留在测试屏幕。
5. 松开键鼠，等待结束。模型查询的是虚构包裹，不连接真实物流网站。监督程序会把编辑器文字与指定包裹的取件码独立比对。新建的记事本会留在原处供检查，不会自动保存修改。

**需要接管时**，按 Esc 或移动鼠标。已发出的输入无法自动撤销，已经发送的请求可能仍会计费。停止后如果程序仍处于最小化状态，可从任务栏恢复。请先检查两个目标窗口，避免重复写入。

普通单步模式仍然每步审批。浏览器在线体验页是模拟收件箱。两者不继承多步任务的一次性授权。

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

- **无可用显示器**　检查任务栏以外的可用区域、屏幕分辨率和窗口位置，运行中请勿修改缩放或移动窗口。
- **运行时缺失**　核对压缩包摘要，重新完整解压到新目录。不要只复制 EXE。
- **其他编辑器或遮挡**　自行关闭私人记事本，把输入法浮窗、通知和遮挡物移出测试区域。
- **模型不可用**　检查 DeepSeek Flash 访问权限和网络。可先体验离线模拟收件箱。
- **结果未核验**　先查看目标再决定是否重试。反馈时只提供固定错误码、构建号、时间和样例编号，不要附上个人路径、聊天记录、令牌、桌面原图或密钥。
