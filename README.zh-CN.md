<p align="center"><img src="src-tauri/icons/icon.png" width="64" alt=""></p>
<h1 align="center">SkydiveKit</h1>
<p align="center"><strong>让助手操作电脑，随时接管，核对结果。</strong><br>
受 <a href="https://openai.com/index/meet-skydive/">OpenAI Skydive</a> 启发的独立开源实验。</p>
<p align="center">
  <a href="https://github.com/weishuyue/SkydiveKit/releases/download/v0.3.1/SkydiveKit-0.3.1-windows-x64.zip"><strong>下载 Windows 版</strong></a> ·
  <a href="https://weishuyue.github.io/SkydiveKit/">模拟体验</a> ·
  <a href="docs/quickstart.zh-CN.md">快速上手</a> ·
  <a href="README.md">English</a>
</p>

**macOS** · [DeepSeek Harness 桌面语音插件](plugins/dsh-skydivekit/README.md) · [桌面运行时](desktop/README.md)

[![滑翔伞飞过高山湖泊。Squoosh 实测画面中，图片宽高为 1200 × 750，MozJPEG 画质为 85](examples/squoosh/preview.jpg)](examples/squoosh/README.md#中文)

**“把这张插画缩到 1200 像素宽，控制在 200 kB 以内。”**<br>
[7.17 MB PNG → 138 kB JPEG](examples/squoosh/alpine.jpg) · 1200 × 750 · [复现过程](examples/squoosh/README.md#中文) · [操作记录](examples/squoosh/result.json)

这个**浏览器示例**用 SkydiveKit 的 Rust 规划器和 DeepSeek Flash 在 [Squoosh](https://squoosh.app/) 中定位控件。模型依次选中画质、缩放和宽度。驱动逐次核对落点，填入预设数值，最后解码核验成品。示例需要从源码运行，Windows 下载版的多步任务另有独立的测试场景。

## 快速开始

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

[OpenAI 发布说明](https://openai.com/index/meet-skydive/)介绍了持续桌面视频、流式语音、执行中纠偏与实时安全审查，[系统卡](https://deploymentsafety.openai.com/gpt-6-1-terra/skydive)说明底层使用 GPT-6.1 Terra。本项目使用逐帧截图。单步模式逐次审批，多步模式按单次限定任务授权。语音听写与轨迹回放在模拟实验台中提供，Windows 真机端使用文字指令。

这是社区独立实现，与 OpenAI 无隶属关系，未包含官方源码、模型权重或内部流式接口。暂未完成与其他项目的同条件速度或成功率对测。

## 测到了哪一步

[浏览器模拟评测](docs/benchmark.md)通过了 4 轮共 36 项检查，覆盖模拟收件箱中的审批、取消和回放。模型能否给出正确坐标、Windows 能否收到输入、目标窗口是否出现预期变化，需要分别验证。[查看分层验证记录](docs/validation.zh-CN.md) · [测试命令](README.md#run-the-tests) · [如何贡献](CONTRIBUTING.md)
