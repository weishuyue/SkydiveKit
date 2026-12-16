# SkydiveKit

**受 [OpenAI Skydive](https://openai.com/index/meet-skydive/) 启发的独立开源电脑操作实验，使用 Rust + Tauri 构建。**

[在线体验](https://weishuyue.github.io/SkydiveKit/) · [English](README.md) · [Windows 构建](https://github.com/weishuyue/SkydiveKit/actions/workflows/check.yml) · [验证记录](docs/validation.zh-CN.md) · [技术说明](docs/architecture.md) · [MIT](LICENSE)

你刚看完发给 Maya 的回复，点下批准前，窗口已经切到了 Noah。电脑助手还应该执行刚才的操作吗？SkydiveKit 把这个容易忽略的问题做成了一个可以亲手验证的实验。

**[DeepSeek Harness 插件 v0.42](desktop/README.md)** · 双屏 Mac 上可以用一句话去副屏读文档，再自动回到起始窗口。试试“切换到应用文本编辑，然后全选”。还可以让 DeepSeek 从另一个应用读取信息，切回原来的窗口，经你确认后填入当前文本框。浮动栏逐段显示 DeepSeek 的回答，你可以直接开口改指令。同一个应用打开多个窗口时，试试“切换到标题包含城市计划杭州的窗口”。也可以用一句话换屏、切到已运行的应用并继续操作。可以让 DeepSeek 跨应用读取并汇总信息，或说“请指出静音按钮”查看箭头标记，也可以说“下一个标签页”或按名称切到已运行的 Mac 应用。支持本地流式普通话识别，可比较说话期间的画面，也可在偏好设置中开启约 3 秒的开口前回看。安装桌面运行时后，打开 **DSH 右侧栏 → SkydiveKit → 打开桌面语音**。浮动栏可对前台 Mac 应用执行语音和文字指令。可以单独填密钥，也可使用 DSH 的 DeepSeek 连接。选用 DSH 连接会在本机附件库保存提交的截图。

[![SkydiveKit 模拟收件箱、动作轨迹与发送前确认](docs/playground.png)](https://weishuyue.github.io/SkydiveKit/)

## 20 秒体验一次过期审批

1. 打开[在线实验台](https://weishuyue.github.io/SkydiveKit/)，点右上角 **中文**，再点 **运行示例**。助手会为 Maya 起草回复。
2. 等待确认时，点 **切换收件人测试**。当前邮件变成 Noah 的，审批卡仍写着 Maya。
3. 点 **批准发送**，你会看到 **过期操作已拦截**。没有邮件送出。
4. 点 **重新审核原邮件**，核对后可批准一次。回放只读，导出的 JSON 包含输入和模拟邮箱快照。

试试 `搜索发票`、`回复 Maya：周五就用这个版本吧！`、`归档简报`。运行中按 Esc 或输入新指令就能打断操作。也可以[下载源码](https://github.com/weishuyue/SkydiveKit/archive/refs/heads/main.zip)，解压后双击 `playground/index.html`，无需模型、密钥或构建工具。

实验台使用虚构邮件和中英文规则解析，不会读取真实桌面或发送邮件。语音听写需要浏览器支持，音频可能交给浏览器的语音服务处理，识别后仍需手动运行。请勿在实验台或导出记录中填写隐私信息。

## Windows 真机版

**真机版能向前台应用输入内容。** 请先用空白记事本测试。避开终端、密码、支付、管理员窗口和真实通信软件。一次点击或回车就可能提交表单。

从 [Windows preview](https://github.com/weishuyue/SkydiveKit/actions/workflows/check.yml) 中成功的构建页面下载 **Artifacts → SkydiveKit-windows-x64**，解压后运行 `skydivekit.exe`。下载构建产物可能需要登录 GitHub。预览版尚未签名，需要 WebView2。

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
| DeepSeek Flash · 实验性 | 每次明确同意后，通过 Chat Completions 将选定截图和任务发往 [DeepSeek 视觉接口](https://api-docs.deepseek.com/zh-cn/guides/vision/) | 选择 `deepseek-flash`，在应用进程环境中配置 `DEEPSEEK_API_KEY`。请求会产生费用。[合成图实测](docs/deepseek-grounding.md)命中 6/6 个大目标和 11/12 个小控件。密集界面中目标缺失时仅 1/2 次正确停止。尚未验证真实桌面上的完整流程 |
| OpenAI | 每次勾选同意后，才将截图和指令发往 Responses API | 在启动应用的环境中设置 `OPENAI_API_KEY`，选择账号有权限的视觉模型，可能产生费用 |

**同意上传这一帧和批准执行这一步，需要分别确认。** 请求云端模型前先核对截图中有哪些内容。收到建议后，再检查点击位置、输入文字或按键。请通过本地密钥管理器或启动器将密钥注入应用进程，避免把密钥写入命令行、仓库文件、提示词或截图。

模型每次只建议一个动作，Rust 校验坐标、按键、文本和一次性审批。截图在 120 秒后不可用于执行。若输入只完成了一部分，应用不会自动重试。窗口重验和系统输入之间仍有时间差，详细限制见[技术说明](docs/architecture.md)。

## 和官方 Skydive 的关系

[OpenAI 发布说明](https://openai.com/index/meet-skydive/)介绍了持续桌面视频、流式语音、执行中纠偏与实时安全审查，[系统卡](https://deploymentsafety.openai.com/gpt-6-1-terra/skydive)说明底层使用 GPT-6.1 Terra。当前项目使用逐帧截图和逐步确认。语音听写与轨迹回放在模拟实验台中提供，Windows 真机端使用文字指令。

这是社区独立实现，与 OpenAI 无隶属关系，未包含官方源码、模型权重或内部流式接口。暂未完成与其他项目的同条件速度或成功率对测。

## 测到了哪一步

[浏览器模拟评测](docs/benchmark.md)通过了 4 轮共 36 项检查，覆盖模拟收件箱中的审批、取消和回放。模型能否给出正确坐标、Windows 能否收到输入、目标窗口是否出现预期变化，需要分别验证。[查看分层验证记录](docs/validation.zh-CN.md) · [测试命令](README.md#run-the-tests) · [如何贡献](CONTRIBUTING.md)
