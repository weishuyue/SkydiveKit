# Windows 0.3.1 | Typed tasks, readback and takeover

[中文](#中文) · [Quick start](quickstart.md) · [Data and SHA-256](results/desktop-031.json) · [Windows CI](https://github.com/weishuyue/SkydiveKit/actions/runs/49688179675) · [Rebuild](release-031.md)

On 2026-12-16 we tested the same Windows ZIP from [0bb05c10](https://github.com/weishuyue/SkydiveKit/commit/0bb05c1088c36624121deb7040b68efc73105a8c) on build 10.0.26300.0, Chrome 159.0.8154.58, 1920 × 1080 at 125% scaling. Only synthetic fixtures were used. Each run used a fresh incognito session and a new document after local approval. The desktop was controlled by a test operator using automation. Voice stayed off.

## Two live lookups and two deliberate stops

| Entry | Sample | Actions / DeepSeek calls | From approval | Outcome |
| --- | --- | ---: | ---: | --- |
| Desktop, typed in Chinese | RK-374 | 5 / 6 | 19.374 s | J7YH9D verified |
| Harness 0.2.2-rc.5 | NP-279 | 5 / 6 | 19.401 s | K9EMA3 verified |
| Harness, mouse movement | NP-279 | 0 / 1 | 13.926 s | Empty editor, readback refused |
| Harness, stop before approval | NP-279 | 0 / 0 | — | Cancelled, readback refused |

On both successful runs DeepSeek Flash chose three clicks, a window switch and text entry. The final response was `done`. The app checked the selected parcel, the page and fresh Notepad text. We also read each test edit control separately. Neither run needed a retry. Two completions give very little information about reliability. The 13 requests count attempts. No bill was measured.

| Cumulative seconds from approval | Desktop | Harness |
| --- | ---: | ---: |
| Editor launch → ready | 3.256 → 4.881 | 3.218 → 4.568 |
| Browser launch → ready | 4.881 → 10.452 | 4.568 → 9.519 |
| Windows bound | 10.727 | 9.828 |
| First frame → first verified action | 11.655 → 12.712 | 11.966 → 13.037 |
| Readback → finished | 17.490 → 19.374 | 17.651 → 19.401 |

During the first pending request in the takeover trial a script moved the mouse once inside the bound Chrome window. The worker recorded `input_interlock` at 11.998 s from approval. The stimulus time was not measured. The new document stayed empty. On a separate request the plugin's `stop` cancelled a pending approval. Both commands refused unverified readback.

**Three fixed negative cases.** Focus loss, switching away and back, and occlusion rejected a fixed proposal before dispatch. Each used real test windows and an extra test hook that would fail on any attempt to type. Both edit controls stayed empty. The first setup attempt from a separate checkout stopped with `other_editor_open` because it could not verify the existing lab window. The three completed cases used the installed worker with its own test markers. A takeover after two characters was tested only with simulated input.

**Earlier candidate.** [Separate measurements for 6a311deb](results/desktop-031-candidate.json) include a 546 ms synthetic green-target probe. We then found a gap between approval and worker startup, changed the handoff and repeated the desktop, Harness, interruption and wrong-target runs. Results above exclude the earlier candidate.

## Reproduce the checks

Follow the [Windows guide](quickstart.md). Keep unrelated editors closed and use a clear work area. **Try offline** stays in the app and yields `LAB317` for RK-374. For a live trial preview the ID, check the allowed pair of windows and approve once. Up to eight DeepSeek requests may be billed. Compare the app's readback with the new document. For the intervention, move the mouse while the first request is pending and inspect the document even if the app reports a stop. Leave the desktop untouched during ordinary runs. A stop cannot undo an input or a request already sent.

From the tagged source with Python, Node and Playwright, try these offline checks. Set `CHROME_PATH` if needed. The renderer needs Git history including the build commit.

```sh
python -B -m unittest discover -s tests -p "test_mission*.py"
node --test tests/harness-mission.test.mjs tests/voice-shared.cjs
node tests/desktop-mission.cjs
node scripts/bench-typed.cjs
node scripts/render-typed-report.cjs
```

The [negative tests](../scripts/mission-boundary.py) open real test windows. Use the [Windows lab environment](mission.md), close all unrelated Notepad windows, and run one case at a time. Replace 6 with your chosen display. Run from one checkout so the editor guard recognizes its own test files.

```powershell
python -I -B scripts/mission-boundary.py --display 6 --run-isolated-test --case focus
python -I -B scripts/mission-boundary.py --display 6 --run-isolated-test --case return
python -I -B scripts/mission-boundary.py --display 6 --run-isolated-test --case occlusion
```

The [Harness test driver](../tests/harness-mission-live.mjs) uses an isolated Web profile and a real command registry with a temporary session. See [installation and commands](../plugins/dsh-plugin-skydivekit/README.md). No end-to-end chat UI claim.

## Services

![Separate visual actions and voice input settings](results/services-031-en.png)

[Offline renderer](../scripts/render-typed-report.cjs) using the release frontend. Display, runtime and credential readiness are simulated. No credential or desktop image appears here. Multi-step vision is limited to DeepSeek Flash. Voice is off by default. Local Windows Mandarin is optional. The [Qianwen experiment](qianwen-030.md) uses separate credentials outside this app.

### Coverage and limits

The Windows input timestamp is sampled when native approval begins. After installing hooks the worker compares it with the current value. An injected stale timestamp was rejected with the real Windows input API and listener. An unchanged timestamp passed. This check uses the system tick resolution. A physical quick tap during startup was not measured. Windows speech ran six opt-in tests using synthesized Mandarin, with no microphone or playback. Speech components were unchanged between builds.

The five automated rehearsal runs used fresh browser contexts with native availability mocked as missing. Each yielded `LAB317`, with no HTTP(S) requests. Elapsed times ranged from 1.765 s to 2.398 s. These are automated timings. Chinese composition was covered by browser events. A physical IME, live microphone, key replacement and deletion in a real vault, second multi-step vision service and ten or thirty repeated launches are still unverified.

## 中文

[中文上手](quickstart.zh-CN.md) · [逐次数据与摘要](results/desktop-031.json) · [构建说明](release-031.md#中文说明)

2026-12-16，使用同一份 0.3.1 Windows 压缩包，系统版本 10.0.26300.0，Chrome 159.0.8154.58，1920 × 1080，缩放 125%。仅在空闲测试屏上操作专用窗口，使用虚构包裹、无痕会话和新建文档。审批和测试操作由自动化工具完成，语音关闭。

| 入口 | 动作 / 请求 | 批准至结束 | 核验结果 |
| --- | ---: | ---: | --- |
| 桌面输入「查 RK-374」 | 5 / 6 | 19.374 秒 | 记事本回读 J7YH9D |
| Harness 发起 NP-279 | 5 / 6 | 19.401 秒 | 插件和记事本均返回 K9EMA3 |
| Harness 首次请求期间移动鼠标 | 0 / 1 | 13.926 秒 | 记事本为空，拒绝返回取件码 |
| Harness 等待批准时发出停止命令 | 0 / 0 | 未批准 | 已取消，拒绝返回取件码 |

两次普通查询均由 DeepSeek Flash 根据每次新画面选择动作，依次点击三次、切换窗口和输入，最后回复完成。程序核对包裹、网页和记事本后，又从目标编辑区单独读回一次。两次均无需重试。累计 13 次请求按尝试数统计，未查询实际账单。样本量不足以说明稳定性或提速幅度。

上表两次普通任务分别在批准后 10.727 秒和 9.828 秒绑定窗口，首次动作核验在 12.712 秒和 13.037 秒，回读在 17.490 秒和 17.651 秒。详细时间线见英文表格和 JSON。接管试验由脚本在专用浏览器内移动一次鼠标。记录停止的 11.998 秒从批准开始计算，未测量移动鼠标到停止的延迟。

**错目标测试**　从另一份源码目录首次运行时，已有测试记事本无法核对归属，准备阶段以 `other_editor_open` 中止。改用安装目录内的执行器和原测试文件后，分别让窗口失焦、切走再切回、遮挡目标。三次均在派发前拒绝固定动作，原编辑区与替代编辑区均为空。测试额外拦截一切输入派发，无模型请求。写到两个字符时接管仅做了模拟回归。复现命令见上文，需替换为自己的测试屏编号。

**启动保护**　发现批准后到监听启动之前可能漏掉短按操作，修复后重新构建并复测。批准时读取系统最后输入时间，监听就绪后比对。真实输入接口和监听器配合模拟过期时间，过期被拦、相同时间通过。检查精度受系统时钟限制，未用实体键盘实测这段时间内短按 Esc。[上一候选记录](results/desktop-031-candidate.json)单独保留，其中包括 546 毫秒的合成图定位测试。

## 服务设置

![视觉执行和语音输入各自的服务状态](results/services-031-zh.png)

图为[发行版前端离线重现](../scripts/render-typed-report.cjs)，运行时、屏幕和凭据状态均为模拟。多步视觉只接入 DeepSeek Flash，语音默认关闭，可选本地普通话。[千问交互技能](qianwen-030.md#中文)在应用外管理。第二家多步视觉服务安排在 0.4。

客户端打字按回车仅预览，免密钥演练回读 `LAB317`。另用五个独立浏览器环境模拟缺少运行时和密钥，五次都回读一致，未发出 HTTP(S) 请求，自动化用时 1.765 至 2.398 秒。普通话合成音频测试 6 项通过。输入法选字只做了浏览器事件模拟。真人首次体验、实体输入法、真实麦克风、真实凭据替换与删除、独立聊天界面和同构建 10 次及 30 次重复启动仍待验证。
