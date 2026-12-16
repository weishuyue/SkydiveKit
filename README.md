<p align="center"><img src="src-tauri/icons/icon.png" width="64" alt=""></p>
<h1 align="center">SkydiveKit</h1>
<p align="center"><strong>Give DeepSeek a goal by voice. Watch it work on your Mac, interrupt it or take over.</strong></p>
<p align="center">
  <a href="#try-a-voice-command">Voice demo</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#what-you-can-do-today">What you can do today</a> ·
  <a href="#whats-next">What’s next</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

SkydiveKit is an open-source desktop assistant. [OpenAI Skydive](https://openai.com/index/meet-skydive/) inspired its voice interaction and mid-task handoff. We adapted the Mac runtime from [Saad Kamal’s OpenSky](https://github.com/saadkamal/opensky) under its [MIT license](desktop/LICENSE). SkydiveKit integrates it with DeepSeek Harness (DSH) and adds local Mandarin recognition, cross-window controls and goal tracking.

## Try a voice command

Open a test document in TextEdit, then switch back to your browser. In the **DSH left sidebar**, choose **SkydiveKit → 启动** (Start). With the default Mandarin recognizer, say **“切换到应用文本编辑，然后全选当前文档内容。”** This asks the assistant to switch to TextEdit and select the document’s contents.

[![SkydiveKit home with a Start button, approval preferences, dock icons and a conversation history tab](docs/images/dsh/home.png)](desktop/README.md)

| Listening | Working | Paused by you |
| :---: | :---: | :---: |
| ![The dock is waiting for a spoken goal](docs/images/dsh/listening.png) | ![The goal stays at 512 while step two reports 128](docs/images/dsh/working.png) | ![An orange resume button replaces the pause button while mic and screen sharing are paused](docs/images/dsh/paused.png) |

*Version 0.48 built from source, with sample data in the dock.* Drag the icon to move the dock. Click the blue button to pause or the orange button to resume. Click **×** or press **Esc** to end the session. The home page lets you view or clear the last 30 text exchanges held in plugin memory.

## How it works

[OpenAI Skydive](https://openai.com/index/meet-skydive/) runs on [GPT-6.1 Terra](https://deploymentsafety.openai.com/gpt-6-1-terra/skydive). OpenAI optimized its inference system so the model can receive desktop video and speech continuously, even during an action. Terra’s public API accepts text and images. It has no documented equivalent to that live audiovisual input.

**How does SkydiveKit work without a live stream?** The Mac listens locally, transcribes speech and captures the screen on demand. DeepSeek streams back an answer or a tool call. After an action, the Mac takes a fresh screenshot so the model can see the result. If you interrupt, the Mac cancels the pending request and replans from your new instruction.

### Public API capabilities

| Capability | [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra) | [GPT-Live-1.1](https://developers.openai.com/api/docs/models/gpt-live-1.1) | [GPT-Realtime-2.1](https://developers.openai.com/api/docs/models/gpt-realtime-2.1) | [Gemini Live](https://ai.google.dev/gemini-api/docs/live) | [DeepSeek V4.1 Flash](https://api-docs.deepseek.com/) |
| :--- | :---: | :---: | :---: | :---: | :---: |
| Text input | ✅ | ✅ | ✅ | ✅ | ✅ |
| Image input | ✅ | ❌ | ✅ | ✅ | ✅ |
| Speech input | ❌ | ✅ | ✅ | ✅ | ❌ |
| Speech output | ❌ | ✅ | ✅ | ✅ | ❌ |
| Continuous visual input | ❌ | ❌ | ❌ | JPEG, up to 1 fps | ❌ |
| Two-way live voice session | ❌ | ✅ | ✅ | ✅ | ❌ |
| Reply mode | Streamed text | Live voice | Realtime voice | Live voice | Streamed text |
| Tool calling | ✅ | ✅ | ✅ | ✅ | ✅ |

✅ means the linked API documents the capability. ❌ means it does not list it. The DeepSeek column covers only `deepseek-flash` via [Chat Completions](https://api-docs.deepseek.com/api/create-chat-completion/). With `stream=true`, the client receives incremental output over server-sent events (SSE). Each new screen observation still needs a new request.

### What SkydiveKit adds

| Capability | What DeepSeek provides | What the Mac plugin does | Status |
| --- | --- | --- | :---: |
| 🎙️ Voice commands | Understands text | [X-ASR or Whisper](desktop/app/vercel.js) transcribes speech locally. Built-in shortcuts can run without a model request. | ✅ |
| 👁️ Screen reading | Understands images | The [desktop runtime](desktop/app/main.js) captures the selected display on demand and sends it with the instruction. | ✅ |
| 🎞️ Tracking changes | Compares images | The [local sampler](desktop/app/voice-frames.js) checks for changes about every 240 ms during speech. Questions about changes trigger a read-only comparison of up to four distinct frames in order. Brief changes can fall between samples. | 🟡 |
| ⚡ Listening during a task | [Streams text and tool calls](desktop/app/chat-stream.js) | The [voice loop](desktop/app/chat-completions.js) keeps listening while a reply is pending and cancels the request if you interrupt. Input reaches the model in separate turns. | 🟡 |
| 🖱️ Mouse and keyboard | Proposes clicks, scrolling, keystrokes and text input | The [local controller](desktop/app/controls/guard.js) checks the target and focus, then applies your approval preference before acting. | ✅ |
| 🪟 Cross-window tasks | Plans from a fresh screenshot | The [window controller](desktop/app/mac-display-plan.js) resolves app, window or display names and checks focus after switching. | ✅ |
| 🎯 Persistent goals | Reports progress and evidence of completion | The [goal tracker](desktop/app/voice-goal.js) retains the original instruction, checks reported values against the target and pauses if progress stalls or the task is blocked. | 🟡 |
| 🔊 Spoken replies | Returns text | The dock displays replies as text. Interruptible speech playback is still planned. | ⬜ |

✅ Available　🟡 Limited　⬜ Planned

```mermaid
flowchart TD
    A[Local speech recognition] --> C[Original goal and current screenshot]
    B[Selected display] --> C
    C --> D[DeepSeek Flash]
    D -->|Tool call| E[Check target and permission locally]
    E -->|Allowed| F[Act on the Mac]
    F -->|Fresh screenshot| C
    D -->|Answer or progress| G[Show result in the dock]
    G -->|Goal pending and progress possible| C
    G -->|Done or blocked| H[Finish or pause]
```

SkydiveKit is an independent community project unaffiliated with OpenAI. It uses unchanged DeepSeek model weights and has no access to Skydive’s private interfaces. We have no head-to-head speed or success-rate measurements against Skydive.

## What you can do today

| Say this in Mandarin on your Mac | What happens |
| --- | --- |
| “向下滚动。” (Scroll down.) | A local shortcut scrolls the current page. |
| “我说话时，屏幕有什么变化？” (What changed on screen while I was speaking?) | The model compares distinct frames captured while you spoke and describes the changes in text. |
| “切换到应用文本编辑，然后全选当前文档内容。” (Switch to TextEdit and select everything in the document.) | The plugin switches apps and checks focus before selecting the text. |
| “玩 2048，直到合成 512 方块。” (Play 2048 until you make a 512 tile.) | The dock keeps 512 as the goal. If the model reports a highest tile of 128, the plugin records progress and keeps trying. |

The [synthetic counter test](desktop/scripts/check-voice-goal.js) verified the stopping condition with simulated keystrokes and four calls to the official DeepSeek API, progressing through **64 → 128 → 256 → 512**. Playing a real game still depends on reading the board and choosing moves correctly. Misread values, stalled progress or the turn limit can pause a task early.

> **Control and privacy**　Choose **每次确认** (ask before each action) or **无需确认** (no prompts) on the home page. With prompts off, sending, deleting and paying can also run immediately. **Esc** ends the session. Completed actions cannot be undone. Complex tasks send transcripts, context and screenshots of the selected display to DeepSeek. Each request may incur charges. If you use DSH’s model connection, DSH also keeps submitted screenshots in its local attachment library. Hide sensitive windows first.

## What’s next

- **Improve targeting.** Focus on small buttons, repeated labels and layouts after a window switch. Record both where a click landed and whether the expected change followed.
- **Reduce early stops.** Distinguish loading delays from ineffective actions and completed goals. Use real multi-step tasks to check when to continue, wait or pause.
- **Reduce voice latency.** Measure transcription, time to first model response and time until the action takes effect. Remove unnecessary captures and requests.
- **Add interruptible spoken replies.** Read short progress updates aloud and stop playback when you speak again.

[DSH plugin](plugins/dsh-skydivekit/README.md) · [Desktop runtime](desktop/README.md)

## Run the tests

For the Mac plugin, run `node --test tests/dsh-*.test.mjs` from the repository root. After [installing the desktop dependencies](desktop/README.md), run `npm run check` in `desktop/` with a standalone Node.js installation. The [counter test](desktop/scripts/check-voice-goal.js) is a separate, opt-in check that uses a paid API.

For the Rust and browser checks, run the following from the repository root.

```sh
cargo test --manifest-path src-tauri/Cargo.toml --no-default-features --lib --example deepseek_grounding
npm install --no-save --ignore-scripts playwright@1.56.1
npx playwright install chromium
node tests/playground.mjs
node tests/desktop.mjs
node tests/dense-fixtures.mjs
```

The browser tests also accept `CHROME_PATH` pointing to a Chrome executable. The unit tests use synthetic pixels and input records. The browser tests simulate the desktop bridge. Neither suite operates your apps or calls a paid model. [The test matrix](docs/architecture.md#reproducible-checks) separates these checks from opt-in model and real-input tests.

[Contributions](CONTRIBUTING.md) are welcome. A small, reproducible case that defeats a screen check is especially useful. Please use fictional data. [MIT License](LICENSE).
