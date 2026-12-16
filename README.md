<p align="center"><img src="src-tauri/icons/icon.png" width="76" alt=""></p>
<h1 align="center">SkydiveKit</h1>
<p align="center"><strong>An independent, open-source computer-use experiment inspired by <a href="https://openai.com/index/meet-skydive/">OpenAI Skydive</a>.</strong></p>
<p align="center"><a href="https://weishuyue.github.io/SkydiveKit/"><strong>Try the interactive demo</strong></a> · <a href="README.zh-CN.md">简体中文</a> · <a href="#windows-preview">Windows preview</a> · <a href="docs/validation.md">Test evidence</a> · <a href="docs/architecture.md">How it works</a> · <a href="LICENSE">MIT</a></p>

**Would you still approve a click if the window changed while you were reading the prompt?** SkydiveKit lets you break an approval on purpose, inspect what happened, and try the same idea on a Windows app with Rust and Tauri.

**[DeepSeek Harness plugin v0.42](desktop/README.md)** · On a dual-monitor Mac you can ask DeepSeek to read a document on the second screen and return to the original window. Try “Switch to app TextEdit, then select all” on Mac. You can also ask DeepSeek to read a value in another app, return to the original window and type it into the focused field. Check the text and destination before allowing the input. Watch DeepSeek reply as it streams, or interrupt it with a new voice command. Say “switch to the window titled Lake View” to select a unique window on the shared display. Install the Mac desktop runtime and open **SkydiveKit → 打开桌面语音** in the DSH sidebar. Choose a separate key or use the DSH DeepSeek connection. DSH retains submitted frames as local attachments in the latter mode. Optional X-ASR processes Mandarin speech locally. Say `switch to monitor 2` to move the bar and switch the shared screen while keeping the microphone active. For an open TextEdit window on that display, try `switch to monitor 2 then switch to app TextEdit then select all`. Asking what changed during a spoken question can send up to four frames in chronological order.

[![SkydiveKit playground showing an unsent reply to Maya, an action trace and the option to switch recipients before approval](docs/playground.png)](https://weishuyue.github.io/SkydiveKit/?demo=review)

## Break an approval in 20 seconds

1. [Run the example](https://weishuyue.github.io/SkydiveKit/?demo=review). The agent drafts a reply to **Maya** and waits.
2. Select **Switch recipient to test**. Now you're looking at **Noah**.
3. Select **Approve send**. The old approval fails. No message leaves the simulated inbox.
4. Choose **Review original again** to inspect the draft. **Replay** shows the run without repeating its side effects. **Export JSON** gives you the trace and inbox snapshots.

Try `Search invoice`, `Reply to Maya: Looks great!` or `归档简报`. Interrupt a running command with Esc or another instruction. For offline use, [download the source ZIP](https://github.com/weishuyue/SkydiveKit/archive/refs/heads/main.zip), extract it and open [playground/index.html](playground/index.html). No account, API key or build step.

The playground is a deterministic simulation with fictional mail and a small bilingual command grammar. Optional voice input uses the browser's speech recognizer, which may send audio to its provider. Review the transcript before running it. An exported trace includes anything you typed.

## Windows preview

**The Windows app can send real input.** Start in an empty, disposable Notepad window. Never use a terminal, a password field, a payment page or an elevated app. Check every proposed action. A single click or Enter can submit a form.

Get a Windows x64 build from [a successful Windows preview run](https://github.com/weishuyue/SkydiveKit/actions/workflows/check.yml) under **Artifacts → SkydiveKit-windows-x64**. GitHub may require sign-in. Extract the ZIP and launch `skydivekit.exe`. Preview binaries are unsigned and require WebView2.

To build from source, install the [Tauri Windows prerequisites](https://v2.tauri.app/start/prerequisites/) including Rust stable MSVC, Microsoft C++ Build Tools and WebView2. The frontend ships as static files.

```powershell
git clone https://github.com/weishuyue/SkydiveKit.git
cd SkydiveKit/src-tauri
cargo run --release
```

1. Leave **Local commands** selected. Choose **Capture in 3 seconds** and focus your blank Notepad. The app returns with a local preview of the visible client area.
2. Check the window and choose **Preview action** with `type Hello from SkydiveKit!`. You can also select a point on the preview, enter `key tab` or use `scroll down`.
3. Choose **Approve once**. Focus the same window within three seconds. Hold **Esc** during the countdown to cancel. The driver rechecks the window and its pixels before dispatch.
4. Compare the original preview with the **after-action screenshot** of the same window. Check that the intended change actually happened. If the window closed or the new frame is unavailable, inspect the app directly before trying again. Every next action requires a fresh review.

Try moving Notepad after capture, then approve the old proposal. The driver should reject the changed target before it types.

| Controller | What it sees | Setup |
| --- | --- | --- |
| Local commands | Rust parses one explicit instruction. Pixels stay in the app. | None |
| Find text | Windows OCR reads the preview locally. Enter a unique visible label to propose a click. | An installed Windows OCR language pack. Try `SKYDIVE` on [this synthetic fixture](src-tauri/tests/fixtures/ocr.png). |
| Ollama | The selected frame and task go to `127.0.0.1:11434`. | [Install Ollama](https://ollama.com/) and run `ollama pull qwen3-vl:4b`. Select a locally installed vision model. |
| DeepSeek Flash · experimental | With per-request consent, the selected frame and task go to [DeepSeek Vision](https://api-docs.deepseek.com/zh-cn/guides/vision/) via Chat Completions. | Select `deepseek-flash`. Supply `DEEPSEEK_API_KEY` through the app's process environment. API charges may apply. [Synthetic API tests](docs/deepseek-grounding.md#english) recorded 6/6 large targets and 11/12 small ones. On the dense screen the model stopped for only 1/2 missing targets. The full desktop flow remains unverified. |
| OpenAI | The selected frame and task go to the [Responses API](https://developers.openai.com/api/docs/guides/images-vision) after you opt in for that request. | Set `OPENAI_API_KEY` in the launch environment. Choose an accessible vision model, for example [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra). API charges may apply. |

**Sharing one frame and approving one action are separate decisions.** Inspect the screenshot before consenting to a cloud request. Then review the proposed target, text or key before allowing input. Use a local secret manager or launcher to inject the key into the process. Keep secrets out of command lines, files in the repository, prompts and screenshots.

Rust checks the proposal's shape, bounds and allowed keys. A one-use approval expires 120 seconds after capture. SkydiveKit never retries a partial input. Read [limitations and privacy](docs/architecture.md#limits-and-privacy) before connecting a provider.

## What we are testing

[OpenAI's launch post](https://openai.com/index/meet-skydive/) describes continuous desktop video, streaming voice, in-flight steering and real-time safeguards. Its [system card](https://deploymentsafety.openai.com/gpt-6-1-terra/skydive) identifies GPT-6.1 Terra. Our experiment uses one reviewed screenshot at a time. The public playground has voice transcription and replay. The desktop preview has typed instructions, single-window capture and real input on Windows.

We focus on a reproducible failure case. If the recipient, draft, window or target pixels change while an action waits, can the controller reject the old approval? All 36 checks passed in our [four-round browser simulation](docs/benchmark.md). See [the validation report](docs/validation.md) for the separate evidence on model proposals, Windows input and observed outcomes. We have no head-to-head speed or accuracy results.

SkydiveKit is a community project unaffiliated with OpenAI. It contains no proprietary Skydive software, model weights or private streaming interface.

## Run the tests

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
