# One goal across two Windows apps

> This page records the earlier v0.2.0 command-line lab. See the [v0.2.1 Windows app and Harness guide](quickstart.md) for the current display requirements and portable runtime.

[简体中文](mission.zh-CN.md) · [Trial records](results/mission.json) · [Single-step desktop preview](../README.md#windows-preview)

This v0.2 experiment runs separately from the v0.1 desktop preview. It combines a Rust planner, a Python Windows supervisor and an offline Playwright page. The ordinary Tauri path still asks for approval on each action. The lab authorizes a short session in two disposable windows only.

> Find the collection code for parcel HX-739 and write only that code in Notepad.

That sentence is the full task. The planner receives a current image, the goal, its own recent actions including cross-window memory, feedback on a rejected proposal and the verified editor text. It chooses one action at a time. It can click within the page, switch between two bindings, write a single result or finish. Each request goes to DeepSeek Flash. The browser has no provider credential.

The page shuffles groups, parcel choices and codes with a seed. Only the local verifier sees the button rectangles, selected parcel, event provenance and revealed answer as structured data. It never supplies coordinates, button names or a next step to the planner. It checks proposed coordinates against visible controls and rejects writes unless the model's six characters exactly match the selected parcel's revealed result. The focus operation uses the verified blank editor as its activation target. No clipboard, arbitrary URL, user document, shell command or form submission is available.

## Recorded Windows trials · 2026-12-16

| Goal | Page seed | Notepad readback | Task loop | Whole command |
| --- | --- | --- | ---: | ---: |
| English · HX-739 | `80624ec4` | `H3XY3A` | 5.270 s | 13.069 s |
| Chinese · NP-279 | `cc0d1ccf` | `WX43JC` | 5.096 s | 12.807 s |

In each run the model chose three page clicks, a window switch and one text action. A sixth request confirmed completion. The task timer starts with the first page observation. The command timer includes a four-second idle countdown, window creation, final verification and cleanup. The median proposal time across these twelve requests was 614 ms.

The [development log](results/mission.json) includes all eleven live-mode launches. Three stopped during setup. Six reached the model and stopped during development on input acknowledgement, focus, pointer capture, occlusion or editor readback checks. The two runs above succeeded after fixes. The supervisor changed between attempts. These trials on one machine cannot establish a reliability rate. Offline debugging and simulated tests are separate. The log contains 31 model requests in total.

## Run the lab

The [Windows lab ZIP](https://github.com/weishuyue/SkydiveKit/releases/tag/v0.2.0-lab.1) includes the tested planner under `.local/bin`. Check the ZIP against `SHA256SUMS.txt` before extracting it. If you use the ZIP, work from its root and skip the separate planner download. The executable is unsigned.

Use a dedicated Windows x64 session with no personal Notepad windows, Python 3.10+, Node.js and Chrome. Use a rightmost 1920 × 1080 display with a clear work area at least 1820 × 948, and a nonnegative origin. Check the Windows display number. Every run checks layout and input idle time before creating a new blank file under `.local/notepad`. Close any unrelated editor first. The test leaves the new document open and unsaved for inspection. Chrome runs in a disposable, verified private context. Requests for the test site are fulfilled from the local HTML in memory.

From the repository root, install the dependencies. Change the example display number and browser path for your machine. We tested with Python 3.13.5, pywin32 308, psutil 5.9.0, Pillow 11.1.0, Node.js 22.23.3 and Playwright 1.62.1.

```powershell
python -m pip install pywin32 psutil Pillow
npm install --no-save --no-package-lock --ignore-scripts playwright
$env:CHROME_PATH = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
$display = 6
python -I -B -X utf8 scripts/mission.py --display $display
```

The first run only verifies the private browser, editor binding and page observation. It does not send clicks, text or requests to a model. Leave the keyboard and mouse idle during setup. Stop on any unexpected window.

Get the **mission-planner-x64** artifact from [the recorded Windows build](https://github.com/weishuyue/SkydiveKit/actions/runs/49588691250) and extract `mission.exe` into `.local/bin`. The digest below applies only to that build at `946920ca`. You can also build from reviewed source with `cargo build --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features --example mission` and use your own verified binary and digest.

**The next command opts into real Windows input and up to eight billable requests.** The masked key prompt runs locally. With an existing Windows generic credential named `SkydiveKit/DeepSeek/Flash`, add `--credential-manager`. Never put secrets or personal data in the goal.

```powershell
$sha = '8830102421aa965e880027c9236532581ed0c49743f9e75c20a04910bbfdc5df'
python -I -B -X utf8 scripts/mission.py --display $display --live --approve-lab --planner .local/bin/mission.exe --sha256 $sha --max-calls 8 --goal "Find the collection code for parcel HX-739 and write only that code in Notepad."
```

Omit `--goal` to sample a new parcel, or supply `--seed` with eight lowercase hex digits to reproduce a layout. The result summary contains observations and timings, omitting private window titles, raw screenshots, prompts and keys.

## Boundaries

- Any physical mouse or keyboard input, including Escape, stops dispatch. Hooks pass input through and retain no key history. Never rely on the guard for unsafe tasks. Window checks and Windows input delivery cannot be made atomic. A request already sent may still be billed.
- The supervisor rechecks both window bindings, foreground focus, occlusion, physical coordinates and the active target. It checks fresh page state and a trusted browser event after each click, and waits for text and pixels to change after typing. It never repeats an uncertain input. At most one replacement proposal is allowed before dispatch for a malformed action or a missed button. A new run needs explicit authorization.
- Only the 780 × 620 page or a small editor crop goes to the model. Authorization covers these two areas and this task only. A changed layout, unsupported display, unexpected editor, unsafe action or failed readback terminates the run. Sensitive actions remain outside this lab.
- The `Observations` interface in [mission_loop.py](../scripts/mission_loop.py) separates observation, guarded execution and cancellation. Frames are currently requested on demand. Continuous streaming and full-duplex model interaction have not been implemented.

Offline tests use fake input and synthetic observations. They require no key or active desktop.

```powershell
python -B -m unittest discover -s tests -p "test_mission*.py"
node tests/dispatch.cjs
node tests/mission-evidence.cjs
cargo test --manifest-path src-tauri/Cargo.toml --locked --no-default-features --example mission
```

The evidence check recreates the page in a headless browser and checks the recorded clicks against the two editor results. It cannot reproduce the original model outputs or prove system input on another desktop.
