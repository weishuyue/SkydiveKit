# What we tested on Windows

## Windows preview 1

- **Notepad, 4/4 scripted steps.** The [Rust test at b03c4c9a](https://github.com/weishuyue/SkydiveKit/actions/runs/49571764937) clicked the editor, typed Chinese, pressed Backspace and added punctuation. We checked fresh pixels and the actual editor text. [Steps and failed attempts](notepad.md) · [Recorded actions](results/notepad-manual.json).
- **Live OCR click, 1/1.** At `fcde822a`, the driver checked every pixel of an 800 × 200 test window against its reference. Windows OCR selected (209, 95). The test window acknowledged both mouse events at that location. One sample took 18.721 ms to capture and verify, 194.436 ms to propose, and 32.975 ms from dispatch start to acknowledgement. The target region was preapproved.
- **DeepSeek Flash, separate API probe.** Eight synthetic-image requests returned HTTP 200. Six targets were hit and both absent targets produced a stop. Median round trip was 443 ms. [Recorded observations](results/deepseek-synthetic.json) came from a separate client. We have not verified live cloud control through the packaged app.

[简体中文](validation.zh-CN.md) · [Windows samples](results/windows.json) · [Local vision samples](results/smolvlm2.json) · [Browser checks](benchmark.md)

The Windows driver delivered **15 verified actions in one completed run**. The local SmolVLM2 integration **missed all four targets**. These tests exercise different parts of SkydiveKit. A correct click at a supplied coordinate says nothing about whether a model can find that coordinate.

We ran the Windows tests locally on Windows x64 with MSVC release binaries built by GitHub Actions. The measurements below were recorded on 2026-12-15.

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
