<p align="center"><img src="src-tauri/icons/icon.png" width="64" alt=""></p>
<h1 align="center">SkydiveKit</h1>
<p align="center"><strong>Run a Windows task. Take over at any time. Check what actually changed.</strong><br>
An independent open-source experiment inspired by <a href="https://openai.com/index/meet-skydive/">OpenAI Skydive</a>, built with Rust and Tauri.</p>
<p align="center">
  <a href="https://github.com/weishuyue/SkydiveKit/releases/download/v0.3.1/SkydiveKit-0.3.1-windows-x64.zip"><strong>Download for Windows x64</strong></a> ·
  <a href="https://weishuyue.github.io/SkydiveKit/?demo=review">Try the simulator</a> ·
  <a href="docs/quickstart.md">Quick start</a> ·
  <a href="README.zh-CN.md">简体中文</a>
</p>

**macOS** · [DeepSeek Harness voice plugin](plugins/dsh-skydivekit/README.md) · [Desktop runtime](desktop/README.md)

[![A paraglider over an alpine lake in Squoosh, with the resize controls set to 1200 × 750 and MozJPEG quality 85](examples/squoosh/preview.jpg)](examples/squoosh/README.md)

**“Make this illustration 1,200 pixels wide and keep it under 200 kB.”**<br>
[7.17 MB PNG → 138 kB JPEG](examples/squoosh/alpine.jpg) · 1200 × 750 · [Reproduce the run](examples/squoosh/README.md) · [Action log](examples/squoosh/result.json)

This **browser example** uses SkydiveKit’s Rust planner with DeepSeek Flash to locate controls in [Squoosh](https://squoosh.app/). The model picked quality, resize and width. The driver checked each target, entered the preset values and verified the file. It runs from source in isolated Chrome. The Windows download has its own task lab.

## Windows preview

- **Type in silence.** In **Task lab**, enter `Look up RK-374` and press Enter to preview. Select **Try offline · No key** for a simulated readback of `LAB317`. No microphone, network or desktop actions are needed.
- **Run on Windows.** Set up DeepSeek Flash in [Services](docs/desktop-031.md#services). Voice can stay off. Review the parcel and the two allowed windows, then approve one run. The model chooses one action per fresh image. The app compares the page's collection code with fresh text from Notepad. [Harness](plugins/dsh-plugin-skydivekit/README.md) requires the same local approval.
- **Check the result or take over.** In one live trial, RK-374 took 19.374 s and Notepad contained `J7YH9D`. In a separate Harness trial a mouse movement during the first request stopped the task before any action. The document stayed empty. [Trials and limits](docs/desktop-031.md)

[![Previewing RK-374 in Task lab with consent unchecked and offline practice available](docs/results/desktop-031-en.png)](docs/desktop-031.md)

_Offline reproduction of the 0.3.1 client. Display, runtime and credential status are simulated._

**Windows v0.3.1 preview** · [Checksums](https://github.com/weishuyue/SkydiveKit/releases/download/v0.3.1/SHA256SUMS.txt) · [Setup and stop drill](docs/quickstart.md)

This unsigned preview needs WebView2, Chrome, Notepad and at least 1560 × 870 usable physical pixels. The online lookup uses a new incognito test window and a blank test document. Approval allows real input and up to 8 potentially billable requests with test-window crops. **Move the mouse or press Esc to take over.**

[Windows results and app preview](docs/desktop-031.md) · [Data](docs/results/desktop-031.json) · [Build](docs/release-031.md) · [Voice provenance](docs/voice-provenance.md) · [Earlier takeover demo](docs/desktop-021.md) · [Roadmap (中文)](docs/roadmap.md) · [Maintenance](docs/maintenance.md) · [Contribute](CONTRIBUTING.md)

## Break an approval in 20 seconds

1. [Run the example](https://weishuyue.github.io/SkydiveKit/?demo=review). The agent drafts a reply to **Maya** and waits.
2. Select **Switch recipient to test**. Now you're looking at **Noah**.
3. Select **Approve send**. The old approval fails. No message leaves the simulated inbox.
4. Choose **Review original again** to inspect the draft. **Replay** shows the run without repeating its side effects. **Export JSON** gives you the trace and inbox snapshots.

Try `Search invoice`, `Reply to Maya: Looks great!` or `归档简报`. Interrupt a running command with Esc or another instruction. For offline use, [download the source ZIP](https://github.com/weishuyue/SkydiveKit/archive/refs/heads/main.zip), extract it and open [playground/index.html](playground/index.html). No account, API key or build step.

The playground is a deterministic simulation with fictional mail and a small bilingual command grammar. Optional voice input uses the browser's speech recognizer, which may send audio to its provider. Review the transcript before running it. An exported trace includes anything you typed.

## Release history

<details>
<summary>Earlier releases, single-step controls and model configuration</summary>

[Notepad test records](docs/notepad.md)

### Earlier v0.2.0 command-line lab

> Find the collection code for parcel HX-739 and write only that code in Notepad.

In two live trials, DeepSeek Flash chose five actions from a single English or Chinese instruction. It navigated a shuffled offline page in a private browser, switched to a new Notepad document and entered the code. A final model call checked completion. The two task loops took **5.27 s** and **5.10 s**, excluding setup. [See all attempts, including stops](docs/mission.md) · [Trial JSON](docs/results/mission.json).

The lab is an opt-in command-line experiment for Windows x64 with Python, Node.js, Chrome and a rightmost 1920 × 1080 display. [Get the lab package](https://github.com/weishuyue/SkydiveKit/releases/tag/v0.2.0-lab.1) and follow the [setup guide](docs/mission.md#run-the-lab). Only synthetic parcel lookups and verified writes in the test editor are authorized. Physical input stops the run.

### Single-step control in v0.1

The following instructions cover the older v0.1 single-step release. For the packaged task runner use the [v0.3.0 guide](docs/quickstart.md).

[**Earlier Windows x64 v0.1**](https://github.com/weishuyue/SkydiveKit/releases/download/v0.1.0-preview.1/SkydiveKit-windows-x64.zip) · [SHA-256 checksums](https://github.com/weishuyue/SkydiveKit/releases/download/v0.1.0-preview.1/SHA256SUMS.txt) · [Offline playground](https://github.com/weishuyue/SkydiveKit/releases/download/v0.1.0-preview.1/SkydiveKit-playground.zip)

We also ran the released app against Windows Calculator and a [disposable web page](docs/lab/calculator.html). The app read back 49 for 7² and 27 for 44 − 17. One earlier click succeeded but its new screenshot failed. [Review all attempts](docs/validation.md) before trying it yourself.

**The Windows app can send real input.** Start in an empty, disposable Notepad window. Never use a terminal, a password field, a payment page or an elevated app. Check every proposed action. A single click or Enter can submit a form.

Extract the ZIP and launch `SkydiveKit.exe`. This unsigned preview requires WebView2. Start in Local commands mode without a key. For DeepSeek, run `.\start-deepseek.ps1 .\SkydiveKit.exe` in PowerShell from the extracted folder. The launcher asks for a masked key, supplied to the app process and potentially inherited by its children. Select DeepSeek Flash and inspect the image before sharing it.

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
| DeepSeek Flash · experimental | With per-request consent, the selected frame and task go to [DeepSeek Vision](https://api-docs.deepseek.com/zh-cn/guides/vision/) via Chat Completions. | Select `deepseek-flash`. Supply `DEEPSEEK_API_KEY` through the app's process environment. API charges may apply. [Windows results](docs/validation.md) · [Synthetic targeting tests](docs/deepseek-grounding.md#english) |
| OpenAI | The selected frame and task go to the [Responses API](https://developers.openai.com/api/docs/guides/images-vision) after you opt in for that request. | Set `OPENAI_API_KEY` in the launch environment. Choose an accessible vision model, for example [GPT-6.1 Terra](https://developers.openai.com/api/docs/models/gpt-6.1-terra). API charges may apply. |

**Sharing one frame and approving one action are separate decisions.** Inspect the screenshot before consenting to a cloud request. Then review the proposed target, text or key before allowing input. Use a local secret manager or launcher to inject the key into the process. Keep secrets out of command lines, files in the repository, prompts and screenshots.

Rust checks the proposal's shape, bounds and allowed keys. A one-use approval expires 120 seconds after capture. SkydiveKit never retries a partial input. Read [limitations and privacy](docs/architecture.md#limits-and-privacy) before connecting a provider.

</details>

## What we are testing

[OpenAI's launch post](https://openai.com/index/meet-skydive/) describes continuous desktop video, streaming voice, in-flight steering and real-time safeguards. Its [system card](https://deploymentsafety.openai.com/gpt-6-1-terra/skydive) identifies GPT-6.1 Terra. We use discrete observations, with per-action approval in single-step mode or a single bounded authorization in the task lab. The public playground has voice transcription and replay. The desktop preview has typed instructions, single-window capture and real input on Windows.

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
