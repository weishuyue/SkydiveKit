# SkydiveKit 0.3.0 for Windows

[简体中文](quickstart.zh-CN.md) · [GitHub releases](https://github.com/weishuyue/SkydiveKit/releases)

## Before the first run

Download the Windows x64 ZIP and the release's SHA256SUMS.txt. Compare the first hash below with the ZIP entry in the checksum file. Extract the entire archive into a short, writable local folder. The app is unsigned. Read START-HERE.txt, including the Windows runtime conditions. The ZIP includes a private Python interpreter, Node.js, Playwright, the Rust planner and a local Harness bundle. It needs Chrome, Notepad and WebView2. It does not install a system runtime.

```powershell
Get-FileHash .\SkydiveKit-0.3.0-windows-x64.zip -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

## Try Mandarin commands without a key or microphone

Double-click `skydivekit.exe` and open **Task lab**. Leave the key field empty. Both tests use in-memory speech from Windows PowerShell 5.1 and System.Speech. They need a local Mandarin (`zh-CN`) recognizer and synthesis voice. Neither opens the microphone.

1. **Test phrase** (`DemoStart`) recognizes a synthesized “查询包裹” (look up parcel). Expect a prompt to review the selected task. This alone cannot run it.
2. **Stop drill** (`DemoArmed`) opens real test windows. Close unrelated Notepad windows. Choose a clear display with at least **1560 × 870 physical pixels** of work area after taskbars, and a sample parcel. Select **Stop drill**, wait for **Drill armed**, check the consent box and select **Approve stop drill**. Release the mouse and keyboard.
3. Once the private Chrome test page and new blank Notepad document are bound, the app feeds a synthesized “停止” (stop) to the recognizer. Look for **Spoken stop detected** and an empty document. A stopped, unverified result is expected. The drill cannot dispatch mouse or keyboard input or call a model, even on timeout.

## Run a live lookup

1. Select **Set up another run** after a drill. Check the display, sample parcel and isolated window pair. Save a DeepSeek Flash key in the masked field. This checks its format locally. Authorization is checked during inference. To remove or rotate it, manage `SkydiveKit/DeepSeek/Flash` in Windows Credential Manager. Never share a key in chat.
2. **Enable mic** is optional and requires a local click. Say “查询包裹” or “查询取件码” to prepare the current lookup. Only a manual approval can start it. While listening, a recognized “停止” requests cancellation. The recognizer runs locally. A physical microphone has not been tested.
3. Check the consent box and select **Approve one run** only if you intend to send the task, recent context and test-window crops to DeepSeek Flash. This allows real input and up to eight potentially billable requests. Stay idle while the progress strip is visible. The supervisor compares fresh Notepad text with the code for the selected fictional parcel. The document stays open unsaved.

**Take over** by pressing Escape or moving the mouse. Input already sent cannot be undone. A pending provider request may still be billed. If the app stays minimized after a stop, reopen it from the taskbar. Inspect both windows before starting a new task. Never repeat an uncertain write.

**Single step** retains per-action approval. Harness cannot enable the microphone. The [Qianwen Codex skill](https://github.com/weishuyue/SkydiveKit/tree/main/integrations/skydivekit-qianwen) is a separate interactive test outside this Windows ZIP. Individual image or audio checks do not establish live audio and video support.

## Optional Harness command

The ZIP contains a separate offline plugin package for DeepSeek Harness Desktop 0.2.2-rc.5. Open PowerShell in the extracted directory and substitute your installation path. The helper isolates its Web profile from your everyday configuration. It only listens on loopback. Keep the printed local URL private.

```powershell
$dir = 'D:\Apps\DeepSeek Harness'
.\scripts\harness-web.ps1 install -HarnessDir $dir
.\scripts\harness-web.ps1 check -HarnessDir $dir
.\scripts\harness-web.ps1 start -HarnessDir $dir
```

Use `/skydive-task start NP-279 6` in a new local chat. Replace 6 with the display number. Approve in the app within two minutes. Run `/skydive-task status`, `/skydive-task stop` or `/skydive-task readback` in that same chat. Only verified results are returned. Stop the Web host before running `.\scripts\harness-web.ps1 remove -HarnessDir $dir`. See the [plugin guide](https://github.com/weishuyue/SkydiveKit/tree/main/plugins/dsh-plugin-skydivekit) for manual commands.

## If it stops

- **Voice unavailable or timed out** — Check Windows Mandarin speech components and, for live listening only, microphone permissions. If the drill times out, no input is enabled. Start a new drill and confirm its label before approval.
- **No display** — Check usable size, resolution and window placement. Do not move the task windows or change scaling while running.
- **Missing runtime** — Check the ZIP digest again and extract to a new folder. Keep the shipped files together.
- **Other editor or overlapping window** — Close personal documents yourself. Move floating input tools, notifications and overlays away from the test area before restarting.
- **Model unavailable** — Check access to DeepSeek Flash and connectivity. Use the offline playground while troubleshooting.
- **Unverified result** — Read the target before trying again. Report the fixed reason code, build, timing and sample ID. Omit personal paths, chat logs, tokens, screen captures and credential values.
