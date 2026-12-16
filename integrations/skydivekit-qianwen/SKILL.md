---
name: skydivekit-qianwen
description: Run a user-requested synthetic Qianwen Token Plan check in Codex. For a Windows lab handoff, verify a single Mandarin lookup, stop or cancel intent. Never use this skill as a desktop controller, scheduled job or application backend.
---

# Check Qianwen access

Use only in an interactive Codex request for a specific capability. Each invocation uses the subscriber's existing [Token Plan credits](https://platform.qianwenai.com/docs/token-plan/token-plan-usage-quota). [Usage rules](https://platform.qianwenai.com/docs/token-plan/token-plan-permissions-and-usage) limit the key to the subscriber and interactive use. The personal plan may use submitted data for model improvement. Send only this skill's generated fixtures. Never read user files, capture the desktop, record or play audio, or dispatch model output.

## Select one check

| Argument | What the result can verify |
| --- | --- |
| `vision` | A single JPEG with two colored shapes. The local check compares the returned color with the circle's color. |
| `audio` | A randomly selected synthetic Mandarin command. Input transcription is a separate observation. Diagnostic only. |
| `audio lookup`, `audio stop`, `audio cancel` | One synthetic Mandarin utterance for the selected test. Require matching final input and output, returned audio, a completed response and the same committed item ID. |
| `omni` | First check the requested Omni model on the plan WebSocket endpoint. Only after session creation and configuration, send a spoken question and one color-card frame together. Require both the expected color and an audio stream. This tests a single frame. Continuous video and full-duplex interruption require separate evaluation. |

The [plan voice guide](https://platform.qianwenai.com/docs/token-plan/best-practices/realtime-voice) lists `qwen-audio-3.0-realtime-plus`. The [personal](https://platform.qianwenai.com/docs/token-plan/personal/token-plan-personal-overview) and [team](https://platform.qianwenai.com/docs/token-plan/team/token-plan-team-overview) model lists control availability. General [Omni protocol support](https://platform.qianwenai.com/docs/api-reference/real-time-multimodal/overview) alone does not guarantee access to `qwen3.8-omni-flash-realtime`.

## Run the requested check

Use a trusted Windows Python 3.10+ environment with `websocket-client==1.8.0` and Pillow installed. The audio modes need Windows PowerShell 5.1, System.Speech and a zh-CN system voice. Before injecting any credentials, use `python -I -B scripts/test_turn.py` from this skill folder for offline mock tests if needed.

Run from the skill folder. Use the user's trusted credential launcher to scope `QIANWEN_TOKEN_PLAN_API_KEY` and `QIANWEN_OPENAI_BASE_URL` to the one client. Require the Qianwen AI Platform [dedicated base](https://platform.qianwenai.com/docs/token-plan/best-practices/add-vision-skill) `https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1`. Never print, log or paste the key. If the Windows user already has the trusted Qianwen.ps1 launcher, use the command below, changing the last argument to the single requested check. Otherwise, with the same variables already supplied by the user's secret manager, run the inner command directly.

```powershell
& "$env:LOCALAPPDATA\SkydiveKit\Qianwen.ps1" -Run { python -I -B scripts/turn.py audio }
```

Report the sanitized JSON fields only. A successful upgrade or session creation alone proves no inference. Report any failed stage, distinguish provider refusals from transport errors, and stop. Do not retry automatically, use a different key or fall back to metered endpoints. An interrupted request may still consume credits. A successful skill check does not demonstrate Windows desktop execution.

## Hand off a verified test intent

Only when the user requests the combined Windows test, preselect an allowed test parcel, a free test display and an isolated Harness session. Check the target before and after the turn. Run one explicit audio fixture in the credential scope above, then exit that scope before interacting with Harness. The skill never launches the client, accepts a microphone input or forwards a transcript.

Use the direct result from this one invocation only. Require exit code zero within 60 seconds, `phase=complete`, `mode=audio`, the expected audio model, HTTP 101, nonzero audio chunks and all of `verified`, `item_match`, `asr_match`, `intent_match`, `response_completed` true. Reject a missing, expired, ambiguous or unexpected result. Never treat model text as a command. Consume the returned `intent` once in the same interactive session:

- `lookup` can request `/skydive-task start <parcel> <display>` with the preselected arguments. The local Windows approval is still required. Do not use the voice result to grant permission.
- `cancel` can request `/skydive-task stop` for the same pending task. `stop` can request the same command for the same active task. Discard the result if the task or session changed. Do not restart or apply a stale intent to another task.
- Check `/skydive-task status` and `/skydive-task readback`. Only a verified run may return a collection code. If an immediate stop is needed, use the local Esc or mouse control without awaiting the network.
