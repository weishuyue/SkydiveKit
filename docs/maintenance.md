# Maintaining the Windows task lab

[简体中文](#维护多步任务) · [Product roadmap and TODOs / 产品路线与待办](roadmap.md) · [Shared test commands](#checks) · [Contributing](../CONTRIBUTING.md)

## Release priorities

| Stage | Work and evidence |
| --- | --- |
| 0.2.1 preview | [Publish all launches](desktop-021.md), including setup failures. Keep the supported scope to a single fictional lookup. |
| 0.3.0 preview | [Measure setup separately](desktop-030.md), report the last stage and test the local Mandarin stop path with synthesized speech. Keep voice drills separate from online completions. |
| Next patch | Time window setup and test focus loss during a request or partial write. Exercise typed tasks with speech disabled and show which model receives each input. Measure false stops with opt-in, nonprivate speech. Check Web chat and a single-monitor setup on isolated test machines. |
| Model choice | Keep speech optional. Validate a second visual provider in the same task, including stale approvals after switching. See [A3a, A3b and B0](roadmap.md). |
| Next scenario | Accept a second synthetic task only with a separate result checker and a wrong-destination regression. Compare repeated runs on a frozen build before making reliability claims. |
| Streaming research | [Interactive Qianwen tests](qianwen-030.md) passed for separate audio and still-image inputs. The joint session failed before media transfer. Require an authorized application endpoint and a separate interruption test before enabling desktop streaming. |

For every release, attach the raw synthetic case table, record unknown outcomes separately, run the checks below and re-download the published files to compare their digests. Treat any unintended write as a reason to suspend the affected scenario while reproducing it offline.

## Add an isolated scenario

Start with one goal, fictional data and a result that the local program can check without trusting the model. Keep the ordinary single-step approval flow intact.

| Change | Where to work | What to test |
| --- | --- | --- |
| Test page | [Dispatch](lab/dispatch.html) and the [private browser](../scripts/mission-browser.cjs) | Seed the shuffled choices. Keep one offline page and one bounded crop. Verify the selected item, trusted event and page revision locally. |
| Model proposals | [Rust planner](../src-tauri/examples/mission.rs) and [task loop](../scripts/mission_loop.py) | The planner chooses one action at a time. Keep button geometry, hidden answers and verification state out of its request. Never script a route for a live test. |
| Input and verification | [Window bindings](../scripts/mission_windows.py), [input guard](../scripts/mission_guard.py) and [final check](../scripts/mission.py) | Reject stale observations, focus changes, occlusion, takeover, a nonempty editor or a mismatched code. Never repeat uncertain input. Compare fresh editor text with the selected item's revealed code. |
| Approval | [Desktop lab](../playground/desktop-mission.js) and [Tauri commands](../src-tauri/src/lab.rs) | Bind consent to the task, windows and display. Harness may request or stop a run. Approval stays local. Only a verified result may expose readback. |

**Suggested sample, unimplemented.** Give a fictional library item a six-character shelf code. Ask the model to find it and enter only that code in a new blank Notepad document. Start with a separate local page and fake observations. Test two shuffled layouts and a wrong book with a plausible code. A changed selection after the window switch must prevent writing. If adding a live entry later, give it its own allowed identifiers and approval text. Keep arbitrary URLs and user documents out of scope.

## Compare versions

Freeze the builds under comparison. Record each commit, planner digest, model, Windows and browser versions, scaling, usable display size, goal language, request cap and seed set where available. Run the same cases on each build, one live task at a time. Separate ordinary cases from deliberate interruptions.

| Measure | Report for each build |
| --- | --- |
| Completion | Verified runs / all authorized launches, including setup stops. Count a model's `done` as a request. Require independent final readback for success. |
| Wrong writes | Confirmed wrong text or destination / writes with independently observed outcomes. List blocked proposals and uncertain dispatches separately. An unknown outcome stays unknown. |
| False stops | Confirmed erroneous safety stops / valid control runs. Classify expected takeover, expired tasks, provider errors and inconclusive stops separately. |
| Time | Give sample counts and median full-run time for successes and stops separately. CLI `elapsed_ms` includes setup, final checks and cleanup. `task_ms` covers the planning loop. Label Tauri approval-to-result and external process wall time separately. |

Publish failures alongside successes. Keep only test IDs, seeds, stage, fixed reason codes, counts and timings in public failure records. Exclude screenshots, window titles, machine paths, credentials, raw prompts and replies. Mark unavailable measurements as unknown. The [development log](results/mission.json) spans code changes and cannot establish a single version's reliability.

**Limits.** Replay checks the page against recorded actions. It cannot repeat live inference or prove Windows delivery. Focus checks and input delivery are separate operations. A stop cannot undo delivered input or cancel charges for requests already sent.

## Checks

Run from the repository root. Use Python 3.10+, Node.js 22 and a Rust toolchain for the relevant suites. Activate a virtual environment for Qianwen because `python -I` ignores user-site packages. Setup may download dependencies. You can point `CHROME_PATH` at an installed Chrome executable and skip the Chromium download.

在仓库根目录执行。按测试范围准备 Python 3.10+、Node.js 22 和 Rust 工具链。千问测试使用的 `python -I` 不加载用户级安装包，请先激活虚拟环境。首次安装依赖可能需要联网。若已将 `CHROME_PATH` 指向本机 Chrome，可跳过 Chromium 下载。

```sh
python -m pip install websocket-client==1.8.0 Pillow
npm install --no-save --no-package-lock --ignore-scripts playwright@1.56.1
npx playwright install chromium
```

The following tests use synthetic inputs, mocked IPC or offline replay. They require no API key. Cargo may fetch missing dependencies.

下列测试使用合成输入、模拟进程通信或离线回放，无需 API 密钥。Cargo 可能下载缺少的依赖。

```sh
python -B -m unittest discover -s tests -p "test_mission*.py"
python -I -B integrations/skydivekit-qianwen/scripts/test_turn.py
node --test tests/harness-mission.test.mjs tests/voice-shared.cjs
cargo test --manifest-path src-tauri/Cargo.toml --locked --no-default-features --lib
cargo test --manifest-path src-tauri/Cargo.toml --locked --no-default-features --example mission
node tests/dispatch.cjs
node tests/mission-evidence.cjs
node tests/desktop.mjs
node tests/desktop-mission.cjs
```

**Optional Windows speech check.** With local zh-CN synthesis and recognition installed, run this in PowerShell. It uses synthetic Mandarin without microphone input, playback or online requests. Record skipped tests separately.

**可选的 Windows 本地语音检查**　安装简体中文语音合成与识别组件后，在 PowerShell 中执行。仅使用合成普通话，不启用麦克风、不播放、不联网。跳过的测试请单独记录。

```powershell
$previousSpeechOptIn = $env:SKYDIVEKIT_TEST_SPEECH
$env:SKYDIVEKIT_TEST_SPEECH = '1'
try { python -I -B tests/test_voice_windows.py -v }
finally { $env:SKYDIVEKIT_TEST_SPEECH = $previousSpeechOptIn }
```

For optional live work, read the [Windows guide](mission.md) first. Use only the dedicated display and disposable windows. Live input and billable requests require explicit authorization.

## 维护多步任务

**优先顺序**　[0.2.1 预览版](desktop-021.md)保留单场景启动记录。[0.3.0](desktop-030.md)单列准备耗时、停止阶段和普通话合成音频打断演练。下一补丁先分解准备耗时，回归等待期间失焦与写入中断，验证关麦打字和模型设置。按[路线图](roadmap.md)分开验证语音和视觉服务，补测切换模型后的旧授权失效、单屏和 Harness 聊天入口。误停测试使用获授权的非私密语音。

第二个场景要有独立验证器、错目标反例和同一构建的重复试验。[千问交互测试](qianwen-030.md)分别通过语音和单帧图像验证，联合会话未建立。接入桌面流式输入前需取得适用的应用接口授权，并单独验证打断。

每次发版同时公开合成用例、汇总结果与未确定项，运行离线检查后回验公开下载文件。发现误写即暂停受影响的场景，先用离线样例复现。

[共用测试命令](#checks) · [贡献指南](../CONTRIBUTING.md#参与贡献) · [Windows 实测说明](mission.zh-CN.md)

### 增加隔离场景

先定义一句目标、虚构数据和本地独立核验方法。保留普通模式的逐步批准流程。

| 改动 | 入口 | 测试重点 |
| --- | --- | --- |
| 测试页 | [包裹页](lab/dispatch.html)与[无痕浏览器](../scripts/mission-browser.cjs) | 用种子打乱选项。限制为单个离线页面和固定截图区域。在本地检查选中项、可信事件和页面版本。 |
| 模型提议 | [Rust 规划器](../src-tauri/examples/mission.rs)与[任务循环](../scripts/mission_loop.py) | 每次由模型选择一个动作。请求中不提供按钮位置、隐藏答案或核验状态。真机任务不预设操作步骤。 |
| 输入与核验 | [窗口绑定](../scripts/mission_windows.py)、[接管保护](../scripts/mission_guard.py)和[最终核验](../scripts/mission.py) | 画面过期、失焦、遮挡、用户介入、编辑区非空或码值不符时拦截。输入结果不明确时禁止重发。重新读取编辑区，与所选条目显示的码值比对。 |
| 授权 | [桌面界面](../playground/desktop-mission.js)与[Tauri 命令](../src-tauri/src/lab.rs) | 授权限定任务、窗口和屏幕。Harness 可请求或停止任务，批准须在本机完成。仅展示已核验的回读结果。 |

**建议样例，尚未实现。** 为虚构图书生成六位书架码，让模型查询后只将码值写入新建空白记事本。从独立离线页和模拟观察开始，覆盖两种随机布局，以及误选另一本书但码值格式正确的情况。切换窗口后若选中项变化，必须拒绝写入。日后接入真机时，另设允许的编号与授权文案，不接受任意网址或用户文档。

### 跨版本回归

固定各版本构建，记录提交号、规划器摘要、模型、系统和浏览器版本、屏幕缩放、可用工作区、指令语言、请求上限及可用的随机种子。各版本运行同组用例，真机任务串行执行。正常用例和主动干预测试分开统计。

| 指标 | 每版记录方式 |
| --- | --- |
| 完成率 | 独立核验成功次数 / 全部获批启动次数，包含准备阶段停止的任务。模型返回 `done` 计一次请求，仍须最终回读核验。 |
| 误写 | 确认写错内容或写错窗口次数 / 可独立核实结果的写入次数。另列被拦截的提议和结果不明的输入。 |
| 误停 | 确认安全检查误拦次数 / 有效正常对照次数。用户接管、任务过期、服务错误和无法判定的停止分别统计。 |
| 耗时 | 成功和停止分组报告样本数及全程耗时中位数。命令行 `elapsed_ms` 含准备、最终核验和清理，`task_ms` 仅计任务循环。桌面端从批准到结果的用时与外部进程总耗时另列。 |

同时公开成功和失败。公开的失败记录只保留测试编号、种子、阶段、固定原因码、计数和耗时。移除截图、窗口标题、本机路径、凭据、原始提示与回复。缺失项标为未知。[开发期记录](results/mission.json)跨越多次代码修改，无法据此计算单一版本的可靠性。

**已知限制。** 回放只能检查测试页和已记录动作是否一致，无法复现实时模型响应或证明 Windows 实际投递了输入。焦点检查和系统输入之间仍有时间差。停止无法撤销已发送的输入或已产生的请求费用。真机测试仅限专用屏幕和临时测试窗口，真实输入与计费请求须明确授权。
