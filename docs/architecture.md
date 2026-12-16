# From a screenshot to one approved action

[OpenAI describes Skydive](https://openai.com/index/meet-skydive/) as a continuous video and voice interface. SkydiveKit examines what can be validated at the boundary between seeing a target and acting on it. It uses a narrower observation model so that every decision can be inspected.

## macOS voice control

The [DSH plugin](../plugins/dsh-skydivekit/README.md) starts a separate [Electron runtime](../desktop/README.md) derived from [OpenSky](https://github.com/saadkamal/opensky). Its local recognizer transcribes speech. Built-in commands can run locally. For visual tasks, DeepSeek Flash receives text and selected frames and can return structured desktop actions. The [controller](../desktop/app/main.js) and [action checks](../desktop/app/controls/guard.js) run on the Mac. The [goal tracker](../desktop/app/voice-goal.js) keeps the original target across observations and checks reported values against numeric targets. A model report can still misread the screen.

## Windows task lab

The [v0.2 lab](mission.md) is a separate command-line entry point. It runs a Rust visual planner in a child process. A Python supervisor owns two verified Windows bindings, an input interlock, a local verifier and a bounded action history. A Playwright helper exposes a single private page and reports trusted input and page revisions. The model sees only the task, current crop, history, feedback and verified editor text. The policy rejects writes unless the result equals the code actually revealed for the requested parcel. No model output can extend the authorization.

## Playground and single-step desktop preview

The **playground** runs entirely in a browser. Its observer knows the simulated inbox state. A pending send binds the recipient, draft and view revision. Even switching from Maya to Noah and back invalidates that revision. Interruption cancels scheduled steps. Replay reads the trace without calling the action executor. JSON exports include the fictional inbox, drafts and commands.

The **desktop** works with pixels. A Rust controller owns the original frame and the proposed action. The renderer cannot replace the action when approving it.

```mermaid
sequenceDiagram
    participant U as User
    participant R as Rust controller
    participant W as Foreground window
    participant P as Parser or selected vision provider
    U->>R: Capture in 3 seconds
    R->>W: Read visible client pixels
    R-->>U: Local preview + ticket
    U->>R: Request one proposal
    R->>P: Task (and image for vision)
    P-->>R: One structured action
    R-->>U: Validated action and target
    U->>R: Approve ticket once
    R->>W: Compare identity, geometry and pixels again
    alt Target still valid
        R->>W: Dispatch one input batch
        R->>W: Recapture the same window
        R-->>U: Show the new frame for human verification
    else Target changed, expired or cancelled
        R-->>U: Discard and recapture
    end
```

### Desktop boundaries

- [Controller](../src-tauri/src/lib.rs) assigns a new ticket for each capture. Stop and recapture invalidate older work. A model result cannot arm a different ticket. A ticket expires 120 seconds after capture, including model time. Each dispatch attempt consumes it, even on error.
- [Vision](../src-tauri/src/vision.rs) asks for one structured action. Ollama uses a 0–1000 grid mapped into the image. OpenAI and DeepSeek Flash use source pixels. Rust validates the proposed action before review. Providers receive no direct input controls.
- [DeepSeek's vision guide](https://api-docs.deepseek.com/zh-cn/guides/vision/) documents the image interface. The experimental adapter selects `deepseek-flash` at `https://api.deepseek.com/chat/completions` and requests `detail: original`. [Windows trials](validation.md) cover live proposals, approval through the released app, input and readback failures. The [separate adapter test](deepseek-grounding.md#english) measures coordinate accuracy on synthetic images without dispatching input.
- [Windows](../src-tauri/src/desktop/win.rs) reads the visible part of the foreground client area on one monitor, respecting physical pixel coordinates. It compares the window handle, process, title, rectangle and RGB pixels, checks for covering windows and checks input focus before sending events. It does not use the clipboard.
- [Drift check](../src-tauri/src/desktop.rs) rejects any pixel change within 24 pixels on each axis of a click or scroll target. Elsewhere it tolerates a single changed bounding box no larger than 3 × 40 pixels to accommodate a blinking caret. That exception applies to the whole image for keyboard input.
- The action set is a left click, a single line of up to 512 characters, Tab, Enter, Escape, Backspace, arrow keys, or a vertical scroll at the center. A model can also return a message and stop. No action follows automatically.

### Limits and privacy

A screenshot can contain confidential information, overlapping content or malicious instructions. Keep private windows closed. Do not test on real transactions, terminals, credentials or privileged apps. The app checks the shape of an action, not its meaning. A model can still propose a wrong or harmful click or type arbitrary text. Read the proposal.

A fast screen change between the last check and Windows input remains possible. Similar pixels can hide a change of meaning or focus. Animation, a moving clock or a hover effect can also cause false rejections. Hold Esc through a countdown to cancel. A dispatch already handed to Windows cannot be recalled.

The [desktop bridge](../src-tauri/src/main.rs) attempts to read back the same window after dispatch. Windows accepting an input batch and the application completing the intended task are separate events. A slow app may still be updating when the second frame arrives. If the window disappeared or the result is unclear, inspect the target before requesting another action. Readback grants no permission for another upload or input.

The desktop app holds a preview in memory. Expiry prevents use. Discard, stop, recapture or close the app to release the frame. It has no screenshot archive or analytics service. The bundled renderer has no browser network access to model endpoints. Rust makes those requests. The browser playground's optional voice recognition is a separate browser-managed service.

- **Local commands** require no model service.
- **Ollama** must be a trusted local server. The adapter checks vision support and rejects reported remote models. For additional isolation set [OLLAMA_NO_CLOUD=1](https://docs.ollama.com/faq) in the server environment and restart Ollama.
- **DeepSeek Flash and OpenAI** receive a selected frame and task only after the operator consents to that request. The operator separately reviews and approves the proposed action. Configure `DEEPSEEK_API_KEY` or `OPENAI_API_KEY` in the launch process environment through a local secret manager. Keep key values out of shell history, project files and the renderer. The OpenAI client sets `store: false`. Provider data policies still apply, and stopping a request cannot retract data already sent.

## Reproducible checks

Read the [validation report](validation.md) or [中文验证记录](validation.zh-CN.md) for observed results and limitations. The matrix below lists test expectations. Each layer answers a different question.

| Layer | Evidence and scope |
| --- | --- |
| Browser simulation and renderer | [Inbox benchmark](benchmark.md) and [mock bridge](../tests/desktop.mjs) cover interaction and approval state without live inference. |
| Image to proposal | [OCR](../src-tauri/tests/local_ocr.rs) and [local vision](../src-tauri/tests/local_vision.rs) score suggested locations on synthetic images. They send no input. |
| Input to window | [Dedicated Windows fixture](../src-tauri/tests/windows_fixture.rs) checks which control received input and whether its text changed. |
| Proposal through dispatch | [Grounded window](../src-tauri/tests/grounded_window.rs) checks an explicitly preapproved click against a private test window. Replay of a supplied point tests dispatch only. Live model tests must identify the proposal source. |

### Regression cases

| Failure scenario | Expected result | Test |
| --- | --- | --- |
| Change recipient before approval | No simulated messages sent | [Playground](../tests/playground.mjs) |
| Review fresh draft and replay | One simulated send, exported trace unchanged | [Playground](../tests/playground.mjs) |
| Edit a cloud task after consent | Consent clears before requesting a new proposal | [Desktop renderer](../tests/desktop.mjs) |
| Stop while a model request is pending | Late result cannot arm a new approval | [Controller](../src-tauri/src/lib.rs) |
| Expire during the final countdown | Reject without dispatch | [Controller](../src-tauri/src/lib.rs) |
| Change one pixel near a click | Reject even if the rest of the image matches | [Pixel checks](../src-tauri/src/desktop.rs) |
| Encode, crop and decode a synthetic Windows bitmap | Preserve RGB order and dimensions | [Windows test](../src-tauri/src/desktop/win.rs) |

The [build](../.github/workflows/check.yml) also launches the packaged application with `--smoke-test`. This mode hides the window and exits after the desktop JavaScript reaches Rust over IPC. It does not contact a model or interact with a live target.

### Related projects

The comparison below uses public project documentation reviewed on 2026-12-15. It describes stated scopes. It does not score performance.

| Project | Useful reference |
| --- | --- |
| [OpenSky](https://github.com/saadkamal/opensky) | Cross-platform voice and text control, offline commands and latency reporting |
| [OpenDive](https://github.com/BOT-HARI-01/opendive) | Electron desktop controller and a virtual mode |
| [OpenSkydive](https://github.com/nafisfaysal/OpenSkydive) | macOS agent and discussion of how the screen can change during inference |
| [localdive](https://github.com/EschatiaLabs/localdive) | Local components for speech, grounding and computer use |
| SkydiveKit | Reproduce a stale approval in a browser and inspect a single-window Rust implementation |

A fair comparison would run the same model, task fixtures and machines. Measure successful completion, wrong-target actions, false rejections and time from observation to dispatch separately. Include operator review time and publish failed cases alongside successes.
