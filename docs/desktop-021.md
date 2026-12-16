# Windows 0.2.1 · what actually ran

[Run it](https://github.com/weishuyue/SkydiveKit/blob/v0.2.1/docs/quickstart.md) · [中文上手](https://github.com/weishuyue/SkydiveKit/blob/v0.2.1/docs/quickstart.zh-CN.md) · [Machine-readable results](results/desktop-021.json) · [Build and package](release-021.md)

## One task, two outcomes

![Actual result panels, cropped from two runs of the same request](results/desktop-021-en.png)

The left panel shows the successful request and its action history. The other panels come from **two separate runs**. We switched the app language after the run to capture both translations. Only the test app is shown. These are cropped results, not a recording of the trajectory.

1. Start the local Web profile as described in [the guide](https://github.com/weishuyue/SkydiveKit/blob/v0.2.1/docs/quickstart.md). Enter `/skydive-task start NP-279 6`, substituting your display number. Check the requested pair in Tauri and approve locally. Leave the machine idle.
2. Run `/skydive-task status` and `/skydive-task readback` in the same chat. Verify the code against the open Notepad document. A fresh layout and code are expected. The task is a preset goal. The planner chooses each individual action from a fresh observation and recent history.
3. To reproduce a stop, start a new run and move the mouse while the progress strip shows the first model request. Check the empty editor and refused readback. For command cancellation use `/skydive-task stop`. Do not assume that an interruption after a write rolls it back. Typing into a local chat can itself trigger the input guard.

## Recorded runs

Windows build 26300, Chrome 159, 1920 × 1080 at 125%. The tested GUI and planner came from [build 49599089323](https://github.com/weishuyue/SkydiveKit/actions/runs/49599089323). The [later CI run](https://github.com/weishuyue/SkydiveKit/actions/runs/49603149196) includes the corrected test launcher and five layout tests. All successful runs used the packaged worker without diagnostic edits. The app measures approval to terminal state including window setup. It excludes time spent waiting for consent. Counts track attempted requests. No billing total was inferred.

| Entry point | Parcel | Verified actions | Requests | Elapsed | Outcome |
| --- | --- | ---: | ---: | ---: | --- |
| Harness | NP-279 | 0 | 0 | 5.512 s | Generic worker error, unresolved |
| Harness | NP-279 | 0 | 0 | 16.990 s | No isolated editor |
| Tauri | NP-279 | 0 | 0 | 15.4 s | Occlusion |
| Harness | NP-279 | 5 | 6 | 19.520 s | YDH49R |
| Tauri | NP-279 | 5 | 6 | 19.8 s | X3R3XY |
| Tauri | RK-374 | 5 | 6 | 20.6 s | C3Y7XY |

Three of six ordinary approved launches verified, including setup failures in the denominator. Successful runs had a median of about 19.8 s. Each used three page clicks, a window switch and one text entry. The sixth response was a completion proposal. The local verifier compared the selected parcel and revealed page code with freshly read editor text. In these three writes we observed zero wrong results. This sample cannot establish reliability or superiority.

**What changed during testing.** The test launcher originally redirected Windows profile paths to the Harness scratch directory. We kept the isolated Harness home and workspace, restored the shell's known folders and ended the automation cursor overlay immediately after approval. No occlusion exception was added. Two diagnostic runs logged only fixed status metadata from a staging copy. The initial generic error has no proven cause. For an offline occlusion check, overlap the reserved area with a test-only window and run the [preflight](mission.md) without live flags. The exact cause of an arbitrary setup failure may differ. False-stop rate is unknown.

## Deliberate interruptions

| Test | Observed result |
| --- | --- |
| Stop before consent | Cancelled, zero requests, readback refused |
| Stop via Harness while running | 14.618 s total, one request observed, zero completed actions, empty editor, readback refused |
| Simulated takeover | 12.993 s total, one request observed, zero completed actions, empty editor, `input_interlock`, readback refused |
| Wrong destination | 11.179 s in a separate fixed-action test, `foreground_changed`, zero calls to the typing function, both editors empty |

The takeover stimulus was one OS-injected mouse movement from a separate process over the bound lab page, not a hand-operated device. The times include setup and do not measure stop latency. [The focus test](../scripts/mission-boundary.py) switched focus to a disposable second editor after an observation. An additional test sentinel forbade writing even if the normal guard regressed. No model was used there.

The packaged plugin ran through the real Harness 0.2.2-rc.5 Web command registry with an in-memory session. The installer was also exercised through install, check, removal, reinstall and loopback startup. No daily profile, Web chat UI click-through, marketplace listing or other Harness version was tested. The [registry probe](../tests/harness-mission-live.mjs) fixes its live display for this test station. The shipped app and plugin accept a selected eligible display. Single-screen and negative origins have automated geometry tests only.

## 中文实测说明

![同一个请求的两次真实结果](results/desktop-021-zh.png)

左侧是成功轮次的任务和轨迹，中间与右侧分别来自两次独立运行。结束后切换显示语言，截取专用应用内的结果区域。图中没有私人桌面。按[快速上手](https://github.com/weishuyue/SkydiveKit/blob/v0.2.1/docs/quickstart.zh-CN.md)启动任务，第二次在第一次模型请求期间移动鼠标，可检查记事本是否仍为空、插件是否拒绝回读。

同一应用构建共记录 6 次普通批准，3 次在准备阶段停止，3 次成功。上表保留了首次原因未明的错误、找不到新编辑控件、遮挡等失败。排查时撤销了测试脚本对 Windows 用户目录的重定向，保留 Harness 独立工作区和配置，并在批准后关闭自动化工具的鼠标提示层。没有绕过遮挡检查。成功轮次从批准到结果的中位用时约 19.8 秒。三次实际写入均与指定包裹和新记事本回读一致，样本不足以判断稳定性或误停率。

主动中断单独统计。批准前停止、运行中停止、外部程序模拟一次鼠标移动，三者都无法返回取件码。后两次实测新记事本为空。错目标测试使用固定动作和真实窗口焦点切换，正常校验拦截后输入调用为零，另有测试保护禁止真正误写。表内时间均为全程用时，不能解读为停止延迟。

插件通过真实 Harness Web 命令注册表和内存测试会话调用。实际验证了独立配置安装、检查、卸载、重装和本机监听，未点测 Web 聊天界面，未提交市场。测试机专用脚本限制了测试屏幕，发布软件可选符合条件的显示器。单屏和负坐标布局只做了离线测试。
