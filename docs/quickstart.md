# SkydiveKit 0.3.1 for Windows

[简体中文](quickstart.zh-CN.md) · [GitHub releases](https://github.com/weishuyue/SkydiveKit/releases)

## Before the first run

Download the Windows x64 ZIP and the release's SHA256SUMS.txt. Compare the first hash below with the ZIP entry in the checksum file. Extract the entire archive into a short, writable local folder. The app is unsigned. Read START-HERE.txt, including the Windows runtime conditions. The ZIP includes a private Python interpreter, Node.js, Playwright, the Rust planner and a local Harness bundle. It needs Chrome, Notepad and WebView2. It does not install a system runtime.

```powershell
Get-FileHash .\SkydiveKit-0.3.1-windows-x64.zip -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

## Try a lookup offline

1. Double-click `skydivekit.exe` and open **Task lab**. Leave voice off. Typing needs no speech components.
2. Type `Look up RK-374` or `查 RK-374` and press Enter to **Preview**. When a Chinese input method is composing, Enter selects the candidate. Finish typing and press Enter again or click **Preview**. Only one listed sample parcel is supported. The draft stays in the app. Preview selects the parcel and never grants approval.
3. Choose **Try offline · No key**. Expect **Simulation matched · RK-374 → LAB317**. The page, editor and code are simulated inside the app. This uses no network, microphone or desktop input. Choose **Back to preview**.

## Configure services

Open **Services** in Task lab. Under **Visual actions**, choose **Add key** or **Replace**, enter a DeepSeek API key in the masked field and choose **Save locally**. The task lab uses Windows Credential Manager. Saving makes no network request. Never enter a key in a chat or task.

- **Test vision → Send test image** sends one synthetic image to DeepSeek Flash. This separate request may be billed. A hit and elapsed time confirm the model located a green target. No screen capture or desktop action occurs.
- **Delete key → Confirm deletion** removes the local credential for this Windows user, including for future Harness tasks. To revoke the key at the provider, use your provider account.
- **Voice input** shows local Windows Mandarin status and lets you turn voice off. It needs no speech API key. The [Qianwen Realtime Codex skill](https://github.com/weishuyue/SkydiveKit/tree/main/integrations/skydivekit-qianwen) and its credentials are separate from the Windows ZIP.

## Run a live lookup

1. Select **Done**. Close unrelated Notepad windows. Choose a clear test display with at least **1560 × 870 physical pixels** of work area after taskbars. Check the parcel and the allowed pair of windows, a new Chrome Incognito test page and a new blank Notepad document.
2. Check the consent box and select **Approve one run**. This permits real clicks, window switches and typing, plus up to **eight potentially billable requests** to DeepSeek Flash with the goal, recent actions and test-window crops. Release the mouse and keyboard immediately. Editing the task or changing the display requires fresh consent.
3. Watch the progress strip. Look for **Result verified** and **Notepad readback**. The app compares fresh editor text against the selected parcel's code and leaves the document unsaved. **Time from approval** shows available milestones. A dash means no timing was recorded.

**Take over** with Esc, mouse movement or **Stop and take over**. Focus, layout or visibility changes can stop the run. Returning focus does not resume it. Input already sent remains in the editor and a pending request may still be billed. Restore the app from the taskbar if needed. Wait for a terminal status, inspect both windows for partial input and close the test document before **Set up another run**. **Single step** retains per-action approval.

## Optional local Mandarin

The two keyless tests use Windows PowerShell 5.1, System.Speech and a local `zh-CN` recognizer and synthesis voice. Neither opens the microphone.

- **Test phrase** uses synthesized “查询包裹” to prepare the selected lookup. Approval stays manual.
- **Stop drill** opens the real test windows. Prepare the clear display as above, select **Stop drill**, wait for **Drill armed**, check consent, select **Approve stop drill** and release the controls. After binding the windows, the app feeds a synthetic “停止” to the recognizer. Expect **Spoken stop detected**, **Stopped · Unverified** and an empty document. The drill sends no model request or input, even on timeout.
- **Enable mic** requires a local click. Say “查询包裹” or “查询取件码” to prepare the lookup, or “停止” to request cancellation while listening. Recognition stays local. Physical microphone use remains unverified.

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
- **Model unavailable** — Check access to DeepSeek Flash and connectivity. Use **Try offline · No key** while troubleshooting.
- **Unverified result** — Read the target before trying again. Report the fixed reason code, build, timing and sample ID. Omit personal paths, chat logs, tokens, screen captures and credential values.
