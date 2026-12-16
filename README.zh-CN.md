<p align="center"><img src="src-tauri/icons/icon.png" width="64" alt=""></p>
<h1 align="center">SkydiveKit</h1>
<p align="center"><strong>说出目标，让 DeepSeek 看屏幕、操作 Mac。你可以随时打断、暂停或接管。</strong></p>
<p align="center">
  <a href="#在-mac-上试一句话">语音演示</a> ·
  <a href="#能力对照">能力对照</a> ·
  <a href="#现在可以做什么">现在可以做什么</a> ·
  <a href="#后续计划">后续计划</a> ·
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

[OpenAI Skydive](https://openai.com/index/meet-skydive/) 使用 [GPT-6.1 Terra](https://deploymentsafety.openai.com/gpt-6-1-terra/skydive)。OpenAI 为它优化了推理服务，让模型在操作电脑的同时持续接收桌面视频和语音。Terra 公开 API 支持文字和图片输入，未提供这条实时音视频通道。

**SkydiveKit 用什么替代 Live Stream？** 插件在 Mac 上持续听取指令，把语音转成文字，按需截取屏幕。DeepSeek 分段返回回答或工具调用。Mac 执行动作后重新截图，让模型看到结果。你中途改口时，本机会取消旧请求，按新指令重新规划。

### 公开 API 支持哪些输入和输出

| 能力 | [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) | [GPT-Live-1.1](https://developers.openai.com/api/docs/models/gpt-live-1.1) | [GPT-Realtime-2.1](https://developers.openai.com/api/docs/models/gpt-realtime-2.1) | [Gemini Live](https://ai.google.dev/gemini-api/docs/live) | [DeepSeek V4.1 Flash](https://api-docs.deepseek.com/zh-cn/) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| 文字输入 | ✅ | ✅ | ✅ | ✅ | ✅ |
| 图片输入 | ✅ | ❌ | ✅ | ✅ | ✅ |
| 直接听取语音 | ❌ | ✅ | ✅ | ✅ | ❌ |
| 语音输出 | ❌ | ✅ | ✅ | ✅ | ❌ |
| 持续接收画面 | ❌ | ❌ | ❌ | JPEG，每秒最多 1 帧 | ❌ |
| 实时双向语音会话 | ❌ | ✅ | ✅ | ✅ | ❌ |
| 回复方式 | 流式文字 | Live 语音 | Realtime 语音 | Live 语音 | 流式文字 |
| 工具调用 | ✅ | ✅ | ✅ | ✅ | ✅ |

✅ 表示对应接口的文档列出这项能力，❌ 表示未列出。DeepSeek 一栏只看 `deepseek-flash` 的 [Chat Completions 接口](https://api-docs.deepseek.com/zh-cn/api/create-chat-completion/)。`stream=true` 让客户端通过 SSE 逐段收到模型输出。要让模型看到新画面，插件还得发起下一次请求。

### SkydiveKit 如何补上这些能力

| 交互能力 | DeepSeek 提供什么 | Mac 插件如何实现 | 当前状态 |
| --- | --- | --- | :---: |
| 🎙️ 语音指令 | 理解文字 | [X-ASR 或 Whisper](desktop/app/vercel.js) 在本机转写。内置快捷指令可直接执行。 | ✅ |
| 👁️ 读屏 | 理解图片 | [桌面运行时](desktop/app/main.js) 按需截取选定显示器的画面，随指令发送。 | ✅ |
| 🎞️ 观察变化 | 比较多张图片 | [本机采样](desktop/app/voice-frames.js) 在说话期间约每 240 毫秒取样并去重。问及变化时，最多选 4 张有序截图做只读比较。短暂变化可能漏掉。 | 🟡 |
| ⚡ 边执行边听 | [流式返回文字和工具调用](desktop/app/chat-stream.js) | [语音控制](desktop/app/chat-completions.js) 在等待回复时继续监听，检测到新指令后取消旧请求。模型分轮接收输入。 | 🟡 |
| 🖱️ 键鼠操作 | 提出点击、滚动、按键和输入等工具调用 | [本机检查](desktop/app/controls/guard.js) 核验目标和焦点，按用户选择的确认模式执行。 | ✅ |
| 🪟 跨窗口操作 | 根据新截图决定下一步 | [窗口控制](desktop/app/mac-display-plan.js) 解析应用、窗口或显示器名称，切换后核对前台窗口。 | ✅ |
| 🎯 持续目标 | 报告进度和完成依据 | [目标跟踪](desktop/app/voice-goal.js) 保留原指令，核对模型报告的数值。遇到阻碍或连续无进展时暂停。 | 🟡 |
| 🔊 语音回复 | 返回文字 | 当前浮动栏显示文字，尚未接入可打断的语音播报。 | ⬜ |

✅ 已实现　🟡 有限制　⬜ 待开发

```mermaid
flowchart TD
    A[本机语音转写] --> C[原始目标与当前截图]
    B[选定屏幕] --> C
    C --> D[DeepSeek Flash]
    D -->|工具调用| E[本机核验目标与操作权限]
    E -->|允许执行| F[操作 Mac]
    F -->|重新截图| C
    D -->|回答或进度| G[浮动栏显示结果]
    G -->|目标未达成且仍可继续| C
    G -->|已完成或遇到阻碍| H[结束任务或暂停]
```

SkydiveKit 是独立社区项目，与 OpenAI 无隶属关系。我们没有修改 DeepSeek 的模型权重，也没有使用 Skydive 的内部接口。目前没有与官方 Skydive 同条件的速度或成功率对比数据。

## 现在可以做什么

| 在 Mac 上说 | 插件会怎么做 |
| --- | --- |
| “向下滚动。” | 用本机快捷指令滚动当前页面。 |
| “我说话时，屏幕有什么变化？” | 比较说话期间采集到的不同画面，用文字说明变化。 |
| “切换到应用文本编辑，然后全选当前文档内容。” | 切换应用，核对前台窗口，再执行全选。 |
| “玩 2048，直到合成 512 方块。” | 浮动栏保留“合成 512 方块”。模型报告当前最大方块为 128 时，插件会把它记为进度，继续尝试。 |

[合成计数器测试](desktop/scripts/check-voice-goal.js)用模拟按键和 4 次 DeepSeek 官方 API 请求验证了 **64 → 128 → 256 → 512** 的停止条件。真实棋局还取决于模型能否读对棋盘、选对方向。识别出错、连续无进展或达到轮次上限都可能让任务提前暂停。

> **操作与隐私**　主页可选“每次确认”或“无需确认”。选后者时，发送、删除和付款也可能直接执行。按 **Esc** 可结束会话，已完成的动作无法撤销。复杂任务会将转写文字、上下文和选定屏幕的截图发给 DeepSeek，多轮请求可能分别计费。如果使用 DSH 的模型连接，提交的截图还会保留在本机 DSH 附件库。请先收起敏感窗口。

## 后续计划

- **提高点击准确率。** 优先改进小按钮、同名控件和窗口切换后的定位，分别记录点中了哪里、界面是否按预期变化。
- **减少长任务中断。** 区分页面仍在加载、操作没有生效和目标已经完成。用真实多步任务检查何时应继续、等待或暂停。
- **缩短语音响应时间。** 分别测量说完到转写完成、模型首次响应和桌面动作生效的耗时，减少不必要的截图与请求。
- **加入可打断的语音回复。** 让浮动栏能读出简短进度，用户开口时停止播报，继续听取新指令。

[DSH 插件](plugins/dsh-skydivekit/README.md) · [桌面运行时](desktop/README.md) · [测试命令](README.md#run-the-tests) · [参与贡献](CONTRIBUTING.md) · [MIT 许可](LICENSE)
