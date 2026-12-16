# Qianwen Token Plan · interactive checks

[中文](#中文) · [Agent skill](../integrations/skydivekit-qianwen/SKILL.md) · [All four responses, sanitized](results/qianwen-030.json)

This optional Codex skill is independent of the Windows task runner. It uses the Qianwen AI Platform subscription endpoint. The [platform rules](https://platform.qianwenai.com/docs/token-plan/token-plan-permissions-and-usage) permit interactive agent use and restrict unattended automation and app backends. The skill runs a single requested turn against the fixed Token Plan origin. It has no desktop control, microphone, recording or playback path. It consumes [subscription credits](https://platform.qianwenai.com/docs/token-plan/token-plan-usage-quota). It never switches to a metered endpoint.

| Live test on 2026-12-16 | Observation | Scope |
| --- | --- | --- |
| `qwen-audio-3.0-realtime-plus` | HTTP 101, session created and updated, input transcript and reply intent matched. Three audio chunks totaling 57,600 bytes. 9.680 s overall. | Streamed 1.675 s of synthetic Mandarin PCM. The local check evaluated the returned transcript and the presence of audio. No listening test. |
| `qwen3.8-flash` | HTTP 200. The locally verified color of a circle matched. 1.849 s overall. | A single synthetic JPEG with two shapes of different colors. |
| `qwen3.8-omni-flash-realtime` | Both upgrades returned HTTP 101. Neither session was established. The first failure was unclassified. A revised parser recognized `InvalidParameter` on a separate diagnostic attempt. | The requested model was unavailable on this route. Zero audio and zero images sent. Continuous video, joint audio and vision, and full-duplex interruption remain unverified. |

**Reproduce in Codex.** Review the skill folder and its dependencies first. Copy that folder to your own Codex skills directory if desired. Use the [dedicated platform settings](https://platform.qianwenai.com/docs/token-plan/best-practices/integration-overview) in your local secret manager. Ask the agent to use the skill for one of `audio`, `vision` or `omni`. The skill rejects other base URLs and does not follow redirects. Run the mock tests without credentials first. If a check stops, report the sanitized reason and stage. Do not paste keys into chat or include raw service responses in issues. [Realtime voice setup](https://platform.qianwenai.com/docs/token-plan/best-practices/realtime-voice) · [Omni API](https://platform.qianwenai.com/docs/api-reference/real-time-multimodal/overview)

## From an utterance to a verified result

[Download the optional Codex skill](https://github.com/weishuyue/SkydiveKit/releases/download/v0.3.0/skydivekit-qianwen-0.3.0.zip) · [Combined runs](desktop-030.md) · [Windows setup](quickstart.md)

1. Verify the release checksums. Install the Windows app and the local Harness plugin, then open a new isolated Web session. For the optional skill, inspect the archive and put its `skydivekit-qianwen` directory in your Codex skills folder. Follow its dependency and credential instructions. Keep the subscription key out of the Windows app and Harness.
2. In Codex, ask for one `audio lookup` check with the current fictional parcel and free display preselected. For example, “Use skydivekit-qianwen to check the synthetic Mandarin lookup. Only after a verified lookup, prepare the Harness request for RK-374 on my selected test display. Wait for local approval.” The utterance expresses the intent. It does not select a parcel or grant input privileges.
3. Codex checks the final transcription against the committed audio item and compares the final reply to the requested test. It accepts only a matching intent. In our tests the agent sent the associated fixed command into the [isolated Harness registry probe](../tests/harness-mission-live.mjs). With separate sessions, enter the resulting `/skydive-task start RK-374 <display>` in Harness yourself. Review the Windows consent screen and approve one run. Do not touch input devices while it runs.
4. For independent negative tests use `audio cancel` on a pending task or `audio stop` on the same active task. Use the originating Harness session only. Discard any late intent if that task has ended. Check status and readback after each test. For immediate takeover use Esc or the mouse. A network turn can take several seconds.

All linked runs use isolated, user-requested **manual audio turns**. The application’s voice indicator is off during this path because it reports Windows speech only. There is no always-on Qianwen listener, automatic remote approval or evidence of interrupting a speaking model. Each online turn includes local synthesis and a fresh connection. No microphone, live camera, personal desktop or raw recording was used.

## 中文

千问接入作为 Codex 内由用户发起的单回合技能提供。它和 Windows 应用各自运行，未把套餐密钥放入客户端或后台。请先核对[使用限制](https://platform.qianwenai.com/docs/token-plan/token-plan-permissions-and-usage)和[套餐额度](https://platform.qianwenai.com/docs/token-plan/token-plan-usage-quota)。按[技能说明](../integrations/skydivekit-qianwen/SKILL.md)配置本机密钥管理器，可将整个技能目录放到自己的 Codex 技能目录。每次只要求执行一次指定检查，避免发送私人内容。

- **实时语音通过。** 合成中文音频 1.675 秒，转写和回复意图均匹配，收到三块音频。总耗时含本地合成与连接，不能用作首包延迟。未播放音频或采集麦克风。
- **单帧视觉通过。** 随机两色图形中的圆形颜色与本地答案一致。
- **实时音画联合输入未通过。** 两次连接升级都返回 101，均未创建模型会话。第一次解析不到原因，改进错误分类后另一次返回 `InvalidParameter`，该型号在当前入口不可用。两次都没发送媒体。未验证连续视频或全双工语音打断。

### 用千问语音发起一次 Windows 任务

1. 核对发行包校验值，按[客户端上手指南](quickstart.zh-CN.md)准备好独立的 Harness 会话。检查[千问技能压缩包](https://github.com/weishuyue/SkydiveKit/releases/download/v0.3.0/skydivekit-qianwen-0.3.0.zip)后，将其中同名目录放进 Codex 技能目录，按说明安装依赖和配置凭据。Windows 应用和 Harness 都不需要千问套餐密钥。
2. 先选好空闲测试屏和模拟包裹。向 Codex 发出请求，例如“用 skydivekit-qianwen 做一次 audio lookup 合成语音测试，核验成功后为当前屏幕上的 RK-374 准备 Harness 任务，等待本机批准”。语音只表达查询意图，包裹和屏幕由本地选择。
3. 技能核对最终转写、音频编号和模型回复。退出密钥作用域后，Codex 只根据通过校验的有限意图发起请求。实测用的是[隔离的 Harness 命令注册接口](../tests/harness-mission-live.mjs)。若两个会话未连接，可手动在 Harness 输入对应的 `/skydive-task start RK-374 <屏幕编号>`，核对并批准一次。随后松开键鼠。
4. 分开测试 `audio cancel` 和 `audio stop`。前者用于待批准任务，后者用于当前运行中的任务。仅在原会话中请求停止，任务结束后丢弃迟到的结果。核对状态和回读。需要立即接管时请按 Esc 或移动鼠标，网络识别需要时间。

[串联实测](desktop-030.md)使用独立的单轮语音请求。客户端语音栏只反映 Windows 本地识别状态，因此此路径显示关闭。没有常驻千问监听，没有验证真人麦克风、全双工对话或打断正在说话的语音模型。
