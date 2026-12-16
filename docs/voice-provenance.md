# Mandarin commands and DeepSeek Harness

[中文说明](#中文说明) · [Source](../playground/voice-shared.js) · [Offline tests](../tests/voice-shared.cjs)

## Shared code

We compared Windows main [6ac6fe6](https://github.com/weishuyue/SkydiveKit/tree/6ac6fe60d504addb5e5bf20f4bb394aa0a3cd6a0) with `codex/deepseek-desktop` at [22dd0a3](https://github.com/weishuyue/SkydiveKit/tree/22dd0a3f3331b65cdb7d5c025100aeef5dd26879). The shared code comes from the project's own `plugins/dsh-skydivekit/client.js` in that snapshot.

| Source | Windows adaptation |
| --- | --- |
| [operatorIntent and operatorMic](https://github.com/weishuyue/SkydiveKit/blob/22dd0a3f3331b65cdb7d5c025100aeef5dd26879/plugins/dsh-skydivekit/client.js#L864-L916) | Keep the single-line checks, optional Mandarin prefix, punctuation handling, pause and stop words. Allow only two lookup phrases and their traditional Chinese spellings. A lookup prepares the selected task for manual review. |
| [createDialogue](https://github.com/weishuyue/SkydiveKit/blob/22dd0a3f3331b65cdb7d5c025100aeef5dd26879/plugins/dsh-skydivekit/client.js#L1618-L1655) | Keep the rule that a new utterance invalidates earlier recognition. Single-use tickets prevent a delayed transcript from preparing another task. |

The [plugin license](https://github.com/weishuyue/SkydiveKit/blob/22dd0a3f3331b65cdb7d5c025100aeef5dd26879/plugins/dsh-skydivekit/LICENSE) and [project license](../LICENSE) are identical. Copyright (c) 2026 weishuyue and SkydiveKit contributors, MIT. Keep the license with redistributions. Both source functions predate the separately licensed `desktop/` tree. No code, UI assets or tests from that tree were imported.

We checked the [subsequent changes through 776b502](https://github.com/weishuyue/SkydiveKit/compare/22dd0a3...776b502) before testing the Windows candidate. These added Mac activation and pointing work and updated the other plugin's docs and version. Its shared client source was unchanged. The Windows strip stays inside a reserved work area and never takes focus. Its local stop path revokes the supervisor pipe without relying on an active WebView.

The [release-time check through 36a70b3](https://github.com/weishuyue/SkydiveKit/compare/776b502...36a70b3) covered the collaborator's spoken Mac tab navigation and recent screen samples. The shared client file still had no changes. The Windows lab does not import these features or maintain a pre-speech screen buffer. Its [interactive Qianwen path](qianwen-030.md) sends a synthetic audio fixture to the skill and keeps Windows input approval local.

## Interface boundaries

Load `voice-shared.js` as a classic script to access `window.SkydiveVoice`. The helper has no microphone, network, storage, keyboard or mouse access.

- `intent(text)` returns `start` for a request to prepare the current lookup, `stop` for a cancellation or pause, and `null` for other text. A recognized phrase cannot approve execution, change the parcel or select another window.
- For asynchronous recognition, call `session(emit)`, save the ticket from `begin()` at speech onset, then call `accept(ticket, finalText)` once. Discard interim transcripts. Call `close()` when changing targets or turning listening off. A stop closes the session before emitting the event. Callers must separately stop any native work and check the resulting status.
- `hint(event, lang)` formats short local labels for `ready`, `start`, `stop`, `error` and `off`. A stop request and a confirmed stop have different meanings.

| Harness package | Registration ID | Command |
| --- | --- | --- |
| [Windows task lab](../plugins/dsh-plugin-skydivekit) | `skydivekit-mission` | `/skydive-task` |
| [Collaborator's 0.27.0 plugin](https://github.com/weishuyue/SkydiveKit/tree/22dd0a3f3331b65cdb7d5c025100aeef5dd26879/plugins/dsh-skydivekit) | `skydivekit` | `/skydive` |

Use `/skydive-task stop` in the originating session for a Windows task. Check `/skydive-task status` before attempting another run. The other command has its own cancellation scope. The registration comparison is static. Concurrent installation and operation of both plugins have not been verified here.

Run `node --test tests/voice-shared.cjs` to check synthetic text, invalidation and labels. These tests provide no evidence about microphone recognition, native input or remote audio permissions.

## 中文说明

主线复用了同一项目的 Harness 插件中已有的中文短句处理和打断逻辑。上表列出了来源、提交号及许可。两个插件的命令与注册 ID 各自独立。此次未引入合作者分支下另有署名的 `desktop/` 代码、素材或测试。

- “查询包裹”或“查询取件码”只准备当前任务，仍需用户在本机核对并手动批准。说“确认执行”不会授权输入。
- “停止”“暂停”“取消任务”等短句产生停止请求。暂停后的任务需要重新确认。新的识别轮次会使旧结果失效。停止请求本身不能证明任务已结束。
- Windows 任务请在原 Harness 会话中用 `/skydive-task stop` 请求停止，再用 `/skydive-task status` 核对。合作者的 `/skydive` 指令有独立的停止范围。此处只比对注册接口，未验证两个插件同时安装运行。
- 离线测试只用合成文本，覆盖短句识别、会话隔离和状态提示。麦克风、系统输入和在线音频权限需要单独实测。
