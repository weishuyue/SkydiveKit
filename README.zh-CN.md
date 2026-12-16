<p align="center"><img src="src-tauri/icons/icon.png" width="64" alt=""></p>
<h1 align="center">SkydiveKit</h1>
<p align="center"><strong>说出目标，让 DeepSeek 看屏幕、操作 Mac。你可以随时打断、暂停或接管。</strong></p>
<p align="center">
  <a href="#mac-安装"><strong>安装 Mac 语音插件</strong></a> ·
  <a href="#能力对照">能力对照</a> ·
  <a href="#快速开始">Windows 预览版</a> ·
  <a href="https://weishuyue.github.io/SkydiveKit/">在线模拟</a> ·
  <a href="README.md">English</a>
</p>

SkydiveKit 是一个开源桌面助手。我们参考了 [OpenAI Skydive](https://openai.com/index/meet-skydive/) 的语音交互和执行中接管体验，基于 [Saad Kamal 的 OpenSky](https://github.com/saadkamal/opensky) 改造了 Mac 桌面运行时，保留其 [MIT 许可与署名](desktop/LICENSE)。我们把它接入 DeepSeek Harness（DSH），加入了本机普通话识别、跨窗口操作和持续目标跟踪。

## 在 Mac 上试一句话

打开一份测试文档，切回浏览器。在 **DSH 左侧栏 → SkydiveKit → 启动** 后，说 **“切换到应用文本编辑，然后全选当前文档内容。”** 浮动栏会显示目标和当前状态。你可以在执行中改口，也可以点暂停。

[![SkydiveKit 主页。左侧启动桌面语音，右侧选择操作确认模式、浮动栏图标或查看历史对话](docs/images/dsh/home.png)](desktop/README.md#语音浮动栏和操作确认)

| 正在聆听 | 执行中 | 手动暂停 |
| :---: | :---: | :---: |
| ![浮动栏等待语音目标](docs/images/dsh/listening.png) | ![目标为 512，第 2 步显示当前数值 128](docs/images/dsh/working.png) | ![橙色开始键，麦克风与屏幕共享已暂停](docs/images/dsh/paused.png) |

*以上为 0.48 源码版界面，浮动栏使用示例数据。* 拖动图标可移动浮动栏。点蓝色按钮暂停，点橙色按钮恢复，点 **×** 或按 **Esc** 结束。历史对话仅在插件内存中保留最近 30 轮文字，可在主页清空。

## 能力对照

我们没有修改 DeepSeek 的模型权重。下表以 **Mac 插件直连 DeepSeek Flash** 为例，说明语音、屏幕和桌面操作如何配合。插件用本机采样和流式回复实现交互，没有向模型持续推送音视频，也没有接入 Skydive 的内部协议。

| 能力 | DeepSeek API 收到或返回什么 | SkydiveKit 在 Mac 上做什么 |
| --- | --- | --- |
| 🎙️ 听懂语音 | 接收转写后的文字 | [X-ASR 或 Whisper](desktop/app/vercel.js) 在本机识别语音。内置快捷指令可直接执行，无需请求模型。 |
| 👁️ 看懂屏幕 | 接收指令和当前截图，返回回答或动作建议 | [桌面运行时](desktop/app/main.js) 按需截取选定显示器的画面，操作后再观察结果。 |
| 🎞️ 看出画面变化 | 在一次请求中比较 2–4 张有序截图 | [本机采样](desktop/app/voice-frames.js) 在说话期间约每 240 毫秒取样、去重。询问变化时才发送多帧，这一轮只读。 |
| 🖱️ 操作电脑 | 返回结构化工具调用，例如点击坐标和按键 | [动作检查](desktop/app/controls/guard.js) 核验目标和焦点，按所选模式询问，再由本机执行。 |
| 🪟 跨窗口工作 | 根据切换后的新画面决定下一步 | [窗口切换](desktop/app/mac-display-plan.js) 解析明确的应用、窗口或屏幕名称，检查前台窗口，避免把输入发到别处。 |
| 🎯 持续追踪目标 | 根据新画面继续规划，或报告完成依据和当前值 | [目标跟踪](desktop/app/voice-goal.js) 保留原始目标，核对模型报告的数值。进度汇报不会直接结束任务。 |
| 🛡️ 操作确认 | 模型提出动作，不能自行授权 | 在 [DSH 主页](plugins/dsh-skydivekit/client.js) 选“每次确认”或“无需确认”。窗口和目标核验仍由本机执行。 |
| ⏸ 打断与接管 | 流式返回内容，当前请求可取消 | [语音控制循环](desktop/app/chat-completions.js) 在改口时取消旧请求。手动暂停会停用麦克风和屏幕轨道，已执行的动作无法撤销。 |

**验证过什么？** 在[合成计数器测试](desktop/scripts/check-voice-goal.js)中，DeepSeek 官方 API 经过 4 次请求，依次观察到 **64 → 128 → 256 → 512**，达到目标后停止。按键由测试程序模拟。模型仍可能看错屏幕，这项测试不能证明真实 2048 棋局的胜率。短暂变化也可能在两次采样之间漏掉。

## Mac 安装

本页展示的是 **0.48.0 源码版**。[此前发布的 0.47.0 安装包](https://github.com/weishuyue/SkydiveKit/releases/tag/dsh-v0.47.0) 使用旧版右侧栏。首次安装新版请按下列步骤构建。已在使用 0.48.0 且界面与上图一致的用户无需重装。

1. 准备 Apple 芯片 Mac、Git、Node.js 22.13 或更高版本、npm 和 Python 3.11 或 3.12。将 DeepSeek Harness 安装到“应用程序”，打开一次，保存工作并按 **⌘Q** 退出。
2. 克隆仓库并生成本机安装包。

```sh
git clone https://github.com/weishuyue/SkydiveKit.git
cd SkydiveKit
bash scripts/dsh-preview/build.sh
```

3. 解压脚本最后打印的 ZIP，阅读并运行 `Install.command`。按提示将官方 API 密钥保存在 macOS 钥匙串。重开 DSH，点 **SkydiveKit → 启动**，按系统提示允许麦克风、屏幕录制和辅助功能。
4. 建议先选 **每次确认**，说“打开计算器”。选择 **无需确认** 后，发送、删除和付款也可能直接执行。目标不明确、连续无进展或检测到用户接管时，任务仍可能暂停。

**数据与费用**　直连模式下，复杂指令会把转写文字、上下文和选定屏幕的画面发给 DeepSeek。多步任务可能产生多次 API 费用。请先收起敏感窗口。若改走 DSH 模型连接，发送的截图还会保存在本机 DSH 附件库。

[安装、更新与移除](scripts/dsh-preview/README.md) · [语音插件](plugins/dsh-skydivekit/README.md) · [桌面运行时与测试](desktop/README.md) · [视觉定位实测](docs/deepseek-grounding.md)

## 浏览器示例

[![滑翔伞飞过高山湖泊。Squoosh 实测画面中，图片宽高为 1200 × 750，MozJPEG 画质为 85](examples/squoosh/preview.jpg)](examples/squoosh/README.md#中文)

**“把这张插画缩到 1200 像素宽，控制在 200 kB 以内。”**<br>
[7.17 MB PNG → 138 kB JPEG](examples/squoosh/alpine.jpg) · 1200 × 750 · [复现过程](examples/squoosh/README.md#中文) · [操作记录](examples/squoosh/result.json)

这个**浏览器示例**用 SkydiveKit 的 Rust 规划器和 DeepSeek Flash 在 [Squoosh](https://squoosh.app/) 中定位控件。模型依次选中画质、缩放和宽度。驱动逐次核对落点，填入预设数值，最后解码核验成品。示例需要从源码运行，Windows 下载版的多步任务另有独立的测试场景。

## 快速开始

**Windows 0.3.1 预览版** · [下载 Windows x64](https://github.com/weishuyue/SkydiveKit/releases/download/v0.3.1/SkydiveKit-0.3.1-windows-x64.zip) · [Windows 快速上手](docs/quickstart.zh-CN.md)

- **先打字，无需开麦**　打开**多步任务**，输入 `查 RK-374`。选字时按回车只确认候选词，输入完再按回车预览。点**免密钥离线演练**，模拟回读应为 `LAB317`。演练不联网，也不会操作桌面。
- **运行一次真机查询**　打开[服务设置](docs/desktop-031.md#服务设置)，配置 DeepSeek Flash，语音可保持关闭。核对测试包裹和两个授权窗口，另行批准。模型根据每次新画面选择动作，程序将网页取件码与记事本最新文字比对。[Harness 插件](plugins/dsh-plugin-skydivekit/README.md#中文)也需要本机批准。
- **查看结果或接管**　一次真机查询用时 19.374 秒，记事本回读 `J7YH9D`。另一次通过 Harness 发起查询，首次请求期间移动鼠标后停止，动作数为零，测试文档为空。 [逐次记录和限制](docs/desktop-031.md#中文)

[![打字预览 RK-374，尚未批准，在客户端内即可离线演练](docs/results/desktop-031-zh.png)](docs/desktop-031.md#中文)

_0.3.1 客户端离线重现。显示器、运行时和凭据状态为模拟值。_

**Windows x64 v0.3.1 预览版** · Rust + Tauri · [校验值](https://github.com/weishuyue/SkydiveKit/releases/download/v0.3.1/SHA256SUMS.txt) · [安装与打断演练](docs/quickstart.zh-CN.md)

客户端未签名，需要 WebView2、Chrome、记事本和至少 1560 × 870 物理像素的可用工作区。在线查询限新建的无痕测试页和空白测试文档。批准后会发送测试窗口裁剪图并产生真实输入，每轮最多 8 次可能计费的请求。**移动鼠标或按 Esc 可立即接管。**

[查看 Windows 实测与客户端画面](docs/desktop-031.md#中文) · [数据](docs/results/desktop-031.json) · [构建](docs/release-031.md) · [语音来源与接口](docs/voice-provenance.md) · [早期接管演示](docs/desktop-021.md) · [产品路线与待办](docs/roadmap.md) · [维护指南](docs/maintenance.md) · [参与贡献](CONTRIBUTING.md)

## 20 秒体验一次过期审批

1. 打开[在线实验台](https://weishuyue.github.io/SkydiveKit/)，点右上角 **中文**，再点 **运行示例**。助手会为 Maya 起草回复。
2. 等待确认时，点 **切换收件人测试**。当前邮件变成 Noah 的，审批卡仍写着 Maya。
3. 点 **批准发送**，你会看到 **过期操作已拦截**。没有邮件送出。
4. 点 **重新审核原邮件**，核对后可批准一次。回放只读，导出的 JSON 包含输入和模拟邮箱快照。

试试 `搜索发票`、`回复 Maya：周五就用这个版本吧！`、`归档简报`。运行中按 Esc 或输入新指令就能打断操作。也可以[下载源码](https://github.com/weishuyue/SkydiveKit/archive/refs/heads/main.zip)，解压后双击 `playground/index.html`，无需模型、密钥或构建工具。

实验台使用虚构邮件和中英文规则解析，不会读取真实桌面或发送邮件。语音听写需要浏览器支持，音频可能交给浏览器的语音服务处理，识别后仍需手动运行。请勿在实验台或导出记录中填写隐私信息。

## 早期版本

<details>
<summary>单步控制、模型配置与早期命令行实测</summary>

[查看记事本测试记录](docs/notepad.md)

### 早期版本 · v0.2.0 命令行实验

> 请在网页查找包裹 NP-279 的取件码，只把取件码写入空白记事本。

两次真机实测分别用了一条中文或英文指令。DeepSeek Flash 自行决定五个动作，在独立无痕浏览器里操作随机布局的测试页，切换到新建记事本并写入取件码，最后再调用一次模型确认完成。两次任务阶段用时 **5.10 秒**和 **5.27 秒**，不含启动准备。[查看全部尝试和中止原因](docs/mission.zh-CN.md) · [实测数据](docs/results/mission.json)。

这是独立的 Windows x64 命令行实验，需要 Python、Node.js、Chrome 和最右侧的 1920 × 1080 屏幕。可[下载实验包](https://github.com/weishuyue/SkydiveKit/releases/tag/v0.2.0-lab.1)，按[中文说明](docs/mission.zh-CN.md)启动。仅授权查询模拟包裹和向新测试文档写入已核验的结果，键鼠介入即停止。

### v0.1 单步审批版

[**旧版 v0.1 Windows x64**](https://github.com/weishuyue/SkydiveKit/releases/download/v0.1.0-preview.1/SkydiveKit-windows-x64.zip) · [SHA-256 校验值](https://github.com/weishuyue/SkydiveKit/releases/download/v0.1.0-preview.1/SHA256SUMS.txt) · [离线实验台](https://github.com/weishuyue/SkydiveKit/releases/download/v0.1.0-preview.1/SkydiveKit-playground.zip)

另用公开发行版直连模型，操作系统计算器和[独立算术网页](docs/lab/calculator.html)，分别回读到 7² 的结果 49 和 44 − 17 的结果 27。早期有一次点击成功但回读失败，详见[逐次实测记录](docs/validation.zh-CN.md)。

**真机版能向前台应用输入内容。** 请先用空白记事本测试。避开终端、密码、支付、管理员窗口和真实通信软件。一次点击或回车就可能提交表单。

解压后运行 `SkydiveKit.exe`，选“本地指令”即可免密钥试用。预览版尚未签名，需要 WebView2。试用 DeepSeek 时，在解压目录的 PowerShell 中运行 `.\start-deepseek.ps1 .\SkydiveKit.exe`，按提示在本机遮罩输入密钥。密钥只配置给本次应用进程，其子进程也可能继承。选择 DeepSeek Flash，每次发送前请先核对画面。

从源码运行请先准备 [Tauri 的 Windows 开发环境](https://v2.tauri.app/start/prerequisites/)，包括 Rust stable MSVC、微软 C++ 构建工具和 WebView2。前端是静态文件。

```powershell
git clone https://github.com/weishuyue/SkydiveKit.git
cd SkydiveKit/src-tauri
cargo run --release
```

1. 选择 **本地指令**，点 **3 秒后截取窗口**，把空白记事本切到前台。应用会返回，只在本地预览可见窗口客户区。
2. 核对截图，输入 `输入 你好，SkydiveKit！`，点 **预览动作**。也可以直接在截图上点选位置，或输入 `按键 tab`、`滚动 下`。
3. 点 **仅批准一次**，在 3 秒内切回同一窗口。倒计时内按住 Esc 可取消。执行前会再核对窗口、位置和像素。
4. 对照操作前的预览和**执行后重新截取的同一窗口画面**，确认文字是否真的出现在预期位置。如果窗口已关闭或无法回读，请先直接检查目标应用。下一步动作仍需单独审核。

也可以在截图后移动记事本窗口，再批准原来的提议。驱动应在输入前拦截这次操作。

| 控制方式 | 数据去向 | 如何启用 |
| --- | --- | --- |
| 本地指令 | Rust 解析单条明确指令，截图留在应用中 | 默认可用 |
| 按文字定位 | Windows OCR 在本机识别画面，只为唯一匹配的标签建议点击 | 需要系统 OCR 语言包。可打开[测试图](src-tauri/tests/fixtures/ocr.png)，输入 `SKYDIVE` 试用 |
| Ollama | 当前截图和任务发往本机 `127.0.0.1:11434` | 安装 [Ollama](https://ollama.com/)，运行 `ollama pull qwen3-vl:4b`，使用已下载的视觉模型 |
| DeepSeek Flash · 实验性 | 每次明确同意后，通过 Chat Completions 将选定截图和任务发往 [DeepSeek 视觉接口](https://api-docs.deepseek.com/zh-cn/guides/vision/) | 选择 `deepseek-flash`，在应用进程环境中配置 `DEEPSEEK_API_KEY`。可能产生 API 费用。[实测与限制](docs/validation.zh-CN.md) · [合成图定位测试](docs/deepseek-grounding.md) |
| OpenAI | 每次勾选同意后，才将截图和指令发往 Responses API | 在启动应用的环境中设置 `OPENAI_API_KEY`，选择账号有权限的视觉模型，可能产生费用 |

**同意上传这一帧和批准执行这一步，需要分别确认。** 请求云端模型前先核对截图中有哪些内容。收到建议后，再检查点击位置、输入文字或按键。请通过本地密钥管理器或启动器将密钥注入应用进程，避免把密钥写入命令行、仓库文件、提示词或截图。

模型每次只建议一个动作，Rust 校验坐标、按键、文本和一次性审批。截图在 120 秒后不可用于执行。若输入只完成了一部分，应用不会自动重试。窗口重验和系统输入之间仍有时间差，详细限制见[技术说明](docs/architecture.md)。

</details>

## 和官方 Skydive 的关系

[OpenAI 发布说明](https://openai.com/index/meet-skydive/)介绍了持续桌面视频、流式语音、执行中纠偏与实时安全审查，[系统卡](https://deploymentsafety.openai.com/gpt-6-1-terra/skydive)说明底层使用 GPT-6.1 Terra。Mac 插件按需发送截图，语音转写和输入控制在本机完成。Windows 实验台支持文字指令和可选语音，授权范围限定为一次测试任务。浏览器模拟器可回放操作轨迹。

这是社区独立实现，与 OpenAI 无隶属关系，未包含官方源码、模型权重或内部流式接口。暂未完成与其他项目的同条件速度或成功率对测。

## 测到了哪一步

[浏览器模拟评测](docs/benchmark.md)通过了 4 轮共 36 项检查，覆盖模拟收件箱中的审批、取消和回放。模型能否给出正确坐标、Windows 能否收到输入、目标窗口是否出现预期变化，需要分别验证。[查看分层验证记录](docs/validation.zh-CN.md) · [测试命令](README.md#run-the-tests) · [如何贡献](CONTRIBUTING.md)
