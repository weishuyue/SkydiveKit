# A verified Windows task in SkydiveKit 0.2.1

[简体中文](quickstart.zh-CN.md) · [GitHub releases](https://github.com/weishuyue/SkydiveKit/releases)

## Before the first run

Download the Windows x64 ZIP and the release's SHA256SUMS.txt. Compare the first hash below with the ZIP entry in the checksum file. Extract the entire archive into a short, writable local folder. The app is unsigned. Read START-HERE.txt, including the Windows runtime conditions. The ZIP includes a private Python interpreter, Node.js, Playwright, the Rust planner and a local Harness bundle. It needs Chrome, Notepad and WebView2. It does not install a system runtime.

```powershell
Get-FileHash .\SkydiveKit-0.2.1-windows-x64.zip -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

## Run a task

1. Use a dedicated Windows session. Close unrelated Notepad windows. Clear space on the selected display. The lab needs a work area of at least 1560 × 870 **physical pixels** after taskbars. It can run on one monitor. Keep your pointer away from pop-ups.
2. Launch `skydivekit.exe`. Select **Task lab**. Choose an eligible display, a sample parcel and the isolated Chrome + Notepad pair. No existing document or signed-in browser can be selected.
3. Configure DeepSeek Flash using the masked field. Saving stores the key in Windows Credential Manager for the current user. This is an offline format check. Online authorization is checked during inference. Delete or replace the generic credential `SkydiveKit/DeepSeek/Flash` to remove or rotate the key. Never send a key through a chat.
4. Review the task and approve a single run. Each run allows up to eight potentially billable model requests. The model receives a cropped page or editor, task and recent context. The controls, hidden answer and allowed button rectangles stay local. The app minimizes. A status strip shows progress.
5. Leave the mouse and keyboard idle. Inspect the result after completion. The supervisor compares editor text against the code for the correct parcel. The simulator cannot access real deliveries. The new document stays open for inspection without an automatic save.

**Take over** by pressing Escape or moving the mouse. Input already sent cannot be undone. A pending provider request may still be billed. If the app stays minimized after a stop, reopen it from the taskbar. Inspect both windows before starting a new task. Never repeat an uncertain write.

**Single step** still supports an individual proposal and local approval. The separately hosted playground simulates inbox events. Neither uses the lab's session authorization.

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

- **No display** — Check usable size, resolution and window placement. Do not move the task windows or change scaling while running.
- **Missing runtime** — Check the ZIP digest again and extract to a new folder. Keep the shipped files together.
- **Other editor or overlapping window** — Close personal documents yourself. Move floating input tools, notifications and overlays away from the test area before restarting.
- **Model unavailable** — Check access to DeepSeek Flash and connectivity. Use the offline playground while troubleshooting.
- **Unverified result** — Read the target before trying again. Report the fixed reason code, build, timing and sample ID. Omit personal paths, chat logs, tokens, screen captures and credential values.
