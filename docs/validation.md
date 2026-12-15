# What we tested on Windows

[简体中文](validation.zh-CN.md) · [Windows samples](results/windows.json) · [Local vision samples](results/smolvlm2.json) · [Browser checks](benchmark.md)

## Windows preview 1 · 2026-12-15

### Released desktop app with live DeepSeek Flash

We tested the [published Windows executable](https://github.com/weishuyue/SkydiveKit/releases/tag/v0.1.0-preview.1) on Windows x64. A test operator using desktop automation inspected the preview, opted into one upload, reviewed the proposed location and selected **Approve once** in Tauri. The model received a new image for each proposal. No approval was reused. These are individual trials on one machine.

| Task | Independent observation | Desktop preview after input |
| --- | --- | --- |
| [Local arithmetic page](lab/calculator.html), 19 + 23 | One trusted click on the equals button. The page displayed 42. | Readback failed after input. The app warned the operator. We did not repeat the action. |
| Fresh page, 44 − 17 | One trusted click on the equals button. The page displayed 27. | Fresh image showed 27. |
| Windows Calculator, square 7 | First attempt stopped before input on a window or pixel change. Calculator still showed 7. | After a new capture and approval, the app and Calculator both showed 49. |

The first page capture was also blocked by an overlay before upload. For the successful trials a local test helper kept the dedicated target on top only while it had foreground focus. We moved the pointer away from Calculator before the new capture. The exact causes of the earlier failures are unknown. The app's own checks stayed enabled. If input was sent but the new frame is missing, **inspect the target before doing anything else**. [Trial notes](results/desktop-deepseek.json)

To try the web test, open the [standalone HTML](lab/calculator.html) in an empty browser profile. Start with the default sum or append `#subtract` to the local URL. Use full screen to hide the address bar, since a file URL can reveal your username. Review the entire screenshot before upload, then ask for one click on the equals button. Confirm that both the number and the input count change as expected.

The following opt-in Rust tests use a separate preapproved test policy and GitHub Actions MSVC release binaries.

### DeepSeek Flash in Notepad

The [test at `b03c4c9a`](https://github.com/weishuyue/SkydiveKit/actions/runs/49571764937) completed **4/4 steps with live model calls**. Before each request the supervisor compared a fresh 1076 × 496 editor crop with the reviewed reference. The runner supplied a separate instruction for each step. `deepseek-flash` proposed a click at (538, 248), typing `你好世界`, Backspace and typing `！`. Proposal times were 751, 435, 531 and 486 ms respectively. After each action, the test captured the result and independently read the editor text. It found an empty editor, then `你好世界`, `你好世` and `你好世！`. This run did not test autonomous planning.

The [scripted baseline](results/notepad-manual.json) also completed all four steps without calling a model. The editor already had focus before the first click in both runs. [Reproduce and review earlier failures](notepad.md) · [Live JSON](results/notepad-deepseek.json) · [GIF](notepad-deepseek.gif) · [MP4](notepad-deepseek.mp4)

### Button delivery on Windows

At `fcde822a`, the Rust test checked each pixel of a captured 800 × 200 synthetic window against its reference. In [both live DeepSeek attempts](results/deepseek-button.json) the model proposed (210, 100) on `SKYDIVE`. The test required both mouse events at the proposed coordinates.

| Attempt | Proposal time | Window observation | Exact match |
| --- | ---: | --- | --- |
| First | 698.540 ms | Mouse down on the correct button at (213, 120) | Failed |
| Fresh window after waiting for idle | 610.308 ms | Down and up at (210, 100), observed 22.087 ms after dispatch began | Passed |

These observations do not establish the cause of the mismatch or the reliability of click delivery.

**Windows OCR, separate run.** The same build checked the 800 × 200 window against its reference. Windows OCR selected (209, 95) in a preapproved region. The window acknowledged both mouse events at that point. Capture and verification took 18.721 ms, the proposal took 194.436 ms and acknowledgement came 32.975 ms after dispatch began.

## Real input in a disposable window

At `63b502eb`, a foreground child process owned two edit controls in an 888 × 442 client area. The test supplied and approved fixed actions. In each of five rounds it clicked the lower field, typed `Skydive 你好Z`, then pressed Backspace. The fixture verified the resulting control state after each action. A separate check changed the text after approval. The driver rejected the stale Backspace and the changed text remained intact.

| Interval across 15 actions | P50 | P95 |
| --- | ---: | ---: |
| Initial capture | 32.367 ms | 93.472 ms |
| Commit to return from input dispatch | 55.232 ms | 181.697 ms |
| Commit to verified control state | 146.169 ms | 379.689 ms |

The last two intervals share a start time. The longer interval includes dispatch. Both exclude the initial capture, model inference and human review. We used nearest ranks, so P95 is the largest sample here.

**Three earlier launches failed to reach the input test.** The original window handshake timed out twice. After the handshake fix, one hidden launch failed to become ready. The successful run used a normal foreground child. The 15/15 count only covers actions inside that run. Other apps, focus changes and unattended launches remain uncharacterized.

## Startup and text location

- At `8cae79f`, three hidden `--smoke-test` runs took **2,793, 1,872 and 1,708 ms** from process launch through WebView initialization, the Rust readiness callback and process exit. This includes shutdown and does not measure time to first visible frame.
- At `9470607b`, Windows OCR located `SKYDIVE` at **(209, 95)** on five passes over the same [800 × 200 image](../src-tauri/tests/fixtures/ocr.png). P50 was **106.062 ms** and P95 **183.369 ms**. An absent label was rejected. OCR proposed coordinates only. Repetition on one image measures consistency under that layout.

## Vision proposals on synthetic images

**DeepSeek Flash, separate API probe.** Eight synthetic-image requests returned HTTP 200. Six targets were hit and both absent targets produced a stop. Median round trip was 443 ms. [Recorded observations](results/deepseek-synthetic.json) came from a separate client and did not test Windows input.

**Local Ollama.** The [Rust test](../src-tauri/tests/local_vision.rs) asked `ahmadwaqar/smolvlm2-256m-video:q8_0` to locate red or blue rectangles in two 640 × 360 layouts. Two prompts were in English and two in Chinese. All four requests returned without provider errors. Every point was **(0, 0)**, outside both targets. The test failed its four-hit requirement. The four adapter calls took 9,559, 6,653, 819 and 987 ms in order. This small result applies to this model, adapter and prompt set.

**Recorded GPT-6.1 Terra observations.** A separate Codex subagent viewed [panel A](../src-tauri/tests/fixtures/panel-A.png), [panel B](../src-tauri/tests/fixtures/panel-B.png) and the OCR image, then returned six proposals in one reply. All [six recorded coordinates](../tests/terra-observations.json) fell inside the expected rectangles. The [offline scorer](../tests/score-observations.mjs) checks image dimensions, action shape and bounds. It makes no Responses API calls and dispatches no Win32 input. There is no Terra timing measurement or head-to-head comparison.

## Reproduce the checks

From the repository root, use Node.js to rescore the recorded reply. On Windows, use the MSVC Rust toolchain, WebView2 and an installed Windows OCR language pack for the local tests. Use the revisions above to match the historical runs.

```powershell
node tests/score-observations.mjs
Set-Location src-tauri
cargo test --release --locked --no-default-features --test local_ocr -- --ignored --exact local_ocr_fixture --nocapture
cargo build --release --locked
1..3 | ForEach-Object {
  (Measure-Command { Start-Process .\target\release\skydivekit.exe -ArgumentList '--smoke-test' -WindowStyle Hidden -Wait }).TotalMilliseconds
}
```

To repeat the failed vision test, start local Ollama on `127.0.0.1:11434` with the specified model already installed. The test only supplies generated images. Run from `src-tauri`.

```powershell
$env:SKYDIVE_TEST_MODEL = 'ahmadwaqar/smolvlm2-256m-video:q8_0'
cargo test --release --locked --no-default-features --test local_vision -- --ignored --exact local_vision_grounding --nocapture
```

**The following opt-in test sends real mouse and keyboard events.** Use an interactive Windows session where the [temporary window](../src-tauri/tests/windows_fixture.rs) can take focus. Keep it in the foreground. Press Esc to cancel. From `src-tauri`, run the test once and inspect its per-action log.

```powershell
cargo test --release --locked --no-default-features --test windows_fixture -- --ignored --exact supervised_windows_fixture --nocapture --test-threads=1
```
