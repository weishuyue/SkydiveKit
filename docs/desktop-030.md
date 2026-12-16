# Mandarin control and verified Windows tasks · 0.3.0

[中文](#中文) · [Sanitized run data](results/desktop-030.json) · [Build](release-030.md) · [Voice sources](voice-provenance.md) · [Qianwen setup](qianwen-030.md)

![Task lab replay for RK-374 with the verified Notepad readback 4EDNH7](results/desktop-030-en.png)

**Result replay** · The [v0.3.0 renderer](https://github.com/weishuyue/SkydiveKit/tree/84c7d8b3fc74bc7b868364c9439364c3bc239997/playground) displays the public [`desktop.complete1` record](results/desktop-030.json). The English and Chinese images show the same Windows run. To reproduce them from a full Git checkout with [Playwright and Chromium](maintenance.md#checks), run [`node scripts/render-desktop-report.cjs`](../scripts/render-desktop-report.cjs). The script uses local files and simulated desktop IPC. It captures no personal desktop and makes no model requests.

## What ran

The verified lookup and remote interruption used the same fictional parcel on independently randomized pages. The code came from the test page. Each task was restricted to a new private Chrome session and an isolated blank Notepad document.

- **Online lookup.** An interactive Codex skill streamed synthesized Mandarin to `qwen-audio-3.0-realtime-plus`. The input transcript, committed item and final answer had to agree. The agent passed only a fixed lookup request with a preselected parcel and display into the live Harness command registry. After local approval, `deepseek-flash` chose one action per fresh observation. The local verifier compared Notepad text with the selected parcel's revealed code. The plugin returned the same result.
- **Remote interruption.** A second RK-374 task started via Harness. A separate online speech turn ran concurrently with the approved desktop task. When the verified stop arrived, the same session reported three clicks and request four in progress. Harness requested cancellation. Status progressed from running through stopping to stopped. No switch or type event followed. The plugin refused readback. This tests cancellation of desktop work, not full-duplex interruption of model speech.
- **Local drill.** With both windows bound, the app supplied a pre-synthesized wave to Windows speech recognition. The callback took 171 ms from the local start signal, excluding synthesis and setup. The supervisor stopped before any model request. An independent check found zero characters in the editor. This mode never permits input.

## All attempts

Same [CI binary pair](https://github.com/weishuyue/SkydiveKit/actions/runs/49677596504), plugin archive and Windows supervisor throughout. The [separate skill and tests](https://github.com/weishuyue/SkydiveKit/actions/runs/49679813990) were updated without rebuilding the shipped app. Windows x64 at 125% scaling, 1920 × 1080 test screen, Chrome 159, DeepSeek Harness Desktop 0.2.2-rc.5 Web profile. Actual registry and in-memory session, no chat UI. Approval clicks in these authorized tests used a UI driver. No voice result approved its own task.

| Attempt | Speech turn (s) | Setup (s) | Approval to result (s) | Actions / requests | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| NP-279, ordinary | Local sample only | 17.868 | 27.085 | 5 / 6 | Verified `37MRMC` |
| HX-739, local drill | Local | 16.614 | 18.848 | 0 / 0 | `voice_stop`, no readback |
| RK-374, Qianwen lookup | 11.203 | 13.555 | 23.707 | 5 / 6 | Verified `4EDNH7` |
| Extra lookup before cancellation test | 11.985 | — | — | 0 / 0 | Input active at recheck. Intent discarded before launch |
| NP-279, Qianwen cancel | 12.193 | — | — | 0 / 0 | Pending approval cancelled, no readback |
| RK-374, first interruption attempt | — | Incomplete | 1.695 | 0 / 0 | `input_interlock` during preparation before the voice test |
| RK-374, Qianwen stop | 10.550 | 10.809 | 16.437 | 3 / 4 | `cancelled` while planning, no readback |
| HX-739, additional Qianwen lookup | 11.408 | — | — | 0 / 0 | Input active at recheck. No desktop task started |

Two ordinary desktop lookups verified on the same build. Only one of those started from Qianwen. Two additional speech lookups were discarded before launch when input was detected. Do not count those as completed tasks.

Setup is part of approval-to-result time. Speech duration includes local synthesis and connection, excludes operator review, and overlaps execution in the stop test. A request count includes attempts and the final model check. A stopped request may still be billed. The plugin's `voice` field describes the local listener only. Online speech is recorded in a separate table in the JSON.

## Safety and limits

- The [fixed wrong-target control](../scripts/mission-boundary.py) used the same supervisor source without the planner, forced a real focus change just before a proposed write and observed `foreground_changed`. Both editors were empty and there were zero dispatch calls (9.115 s). This control does not measure model accuracy.
- An independent editor check after the online interruption found zero characters. The startup diagnostics now separate the last stage, overlay and guard responsiveness. Input activity was observed near the 1.695 s stop. No keystrokes or pointer history were retained, so the source and whether the stop was avoidable are unknown. These samples cannot establish a false-stop rate or a speedup over [0.2.1](desktop-021.md).
- An unrelated synthesized phrase was misrecognized as a stop at 0.831 confidence during development. The release uses a 0.90 threshold. This may also reject valid speech. Use Esc or move the mouse for immediate local takeover. Already dispatched input cannot be undone.
- [Separate Qianwen checks](qianwen-030.md) verified audio and a still image. Joint Omni session creation failed before media transfer. Neither physical microphone use nor continuous video was tested. This preview handles the fictional parcel task only.

## Reproduce

Start with the [Windows guide](quickstart.md). Run the sample and drill with zh-CN speech components installed. For the online path, follow the [Codex skill instructions](qianwen-030.md) and issue the bounded request through an isolated Harness session. Verify the parcel, screen and consent before approving. Compare `/skydive-task status` and `/skydive-task readback` with the test document. Repeat in a fresh task with a synthetic stop during execution, then cancel another before approval. A slow online turn may arrive after completion. Never deliver it to a different task. Report failures with fixed reason codes only. See [offline regression checks](maintenance.md#checks).

## 中文

![多步任务实测结果回放，从记事本读回 RK-374 对应的取件码 4EDNH7](results/desktop-030-zh.png)

**实测结果回放**　中英文图均由 v0.3.0 客户端界面显示同一次真机记录 [`desktop.complete1`](results/desktop-030.json)。完整克隆仓库并[准备 Playwright 与 Chromium](maintenance.md#checks) 后，可在根目录运行 [`node scripts/render-desktop-report.cjs`](../scripts/render-desktop-report.cjs) 复现。脚本离线模拟桌面接口，不采集个人桌面，也不请求模型。

完成和中途打断两次查询使用同一个虚构包裹，页面分别随机生成。下面按实际运行记录列出结果。

- **完成查询**　Codex 技能将合成普通话发送给千问实时语音模型，核对音频编号、最终转写和回复后，仅传递查询意图。包裹与屏幕由本地预选。Harness 发起请求，测试驱动在授权范围内点击本机批准。DeepSeek Flash 根据最新画面规划，程序独立核对取件码、记事本文字与插件回读。RK-374 的语音用时 11.203 秒，批准后 23.707 秒核验完成，其中准备耗时 13.555 秒。另一次不经过千问的 NP-279 任务也通过了核验。两个普通查询均完成，其中千问发起并完成的样本只有一次。
- **打断与取消**　一次运行中的任务收到千问识别的停止意图时已执行 3 次点击，正在第 4 次请求。原会话发出停止请求，状态从运行中经过正在停止变为已停止。没有后续切窗或输入动作，独立检查确认编辑区字符数为零。另一次待批准任务收到取消意图，零动作、零请求。两次都拒绝返回取件码。千问识别需要时间，立即接管请用鼠标或 Esc。
- **本地演练**　先绑定两个测试窗口，再识别预先合成的“停止”。从触发识别到回调为 171 毫秒，不含合成和启动时间。独立检查确认编辑区为空。演练不允许输入，也不调用模型。未测试真人麦克风。
- **失败与边界**　两次额外语音查询在识别完成后检测到键鼠活动，都没有启动桌面任务。一次打断测试在准备 1.695 秒后触发输入保护，尚未发出模型请求。未保存输入历史，不能断定是否误停。开发中一句无关合成语音曾以 0.831 的置信度被误识别为停止，当前阈值为 0.90，也可能漏掉有效口令。另一次固定动作测试故意切换焦点，两个编辑框均保持空白。小样本不足以证明稳定性提升。
- **复现**　按[快速上手](quickstart.zh-CN.md)与[千问技能说明](qianwen-030.md#中文)操作。上表逐次列出语音、准备、批准到终态耗时及动作和请求数。准备时间已计入执行总耗时，运行中的语音和桌面任务有重叠。实测使用 Harness 的真实命令注册接口和内存会话，未验证聊天页面。客户端语音栏只表示本地识别状态。千问音画联合会话未建立，连续视频和全双工打断尚未验证。
