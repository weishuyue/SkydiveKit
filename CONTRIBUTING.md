# Contributing

[简体中文](#参与贡献) · [Task lab maintenance and checks](docs/maintenance.md)

Start with the [test commands](README.md#run-the-tests). Test the playground directly from disk. Native Windows changes should exercise the synthetic driver tests before any supervised test in a disposable app.

For a reproducible bug report, include your OS, display scaling, browser or WebView2 version, controller and model name, the smallest sequence of steps and what happened. For a stale approval, indicate exactly what changed between capture and approval.

Use fictional inbox content. Exported traces can include everything you typed. Remove sensitive information before posting. Never attach API keys or screenshots of real accounts.

For speech issues, include the language, input source (synthetic or microphone), expected action, observed stage and stop code. Omit recordings, transcripts and raw service logs. The [offline checks](docs/maintenance.md#checks) cover the Harness bridge, Mandarin commands and mocked Qianwen responses. The optional Windows check uses synthesized speech.

Keep proposed actions separate from dispatch. Include tests for cancellation, stale input and invalid data whenever extending the action protocol. For new model adapters, include offline response fixtures covering a valid action, refusal and malformed data.

## Small contributions

- Add a case to [the task loop tests](tests/test_mission_loop.py) where the selected parcel changes after switching windows. Assert that the old code never reaches the editor.
- Add a bilingual error message and [a renderer test](tests/desktop-mission.cjs) for a stop reason. Keep unknown errors generic so private text cannot leak.
- Propose a new [offline scenario](docs/maintenance.md) with fictional data, a way to verify the answer independently and a case that must stop.

In a pull request, explain what changed, list the checks you ran and flag anything untested. Distinguish simulated input, replay and live Windows trials. A useful offline contribution needs no API key. Use original examples and identify the source and license of any third-party files.

## 参与贡献

先运行[基础测试](README.md#run-the-tests)或[多步任务检查](docs/maintenance.md)。浏览器实验台可直接从本地文件打开。修改 Windows 原生代码时，先用模拟输入测试，再考虑在专用空白窗口中进行受监督的真机验证。

问题报告请附系统版本、屏幕缩放、浏览器或 WebView2 版本、控制方式、模型名称、最短复现步骤和实际结果。若旧授权未失效，请说明从截图到批准期间发生了什么变化。请用虚构数据，导出的记录可能包含完整输入。不要公开密钥、私人窗口截图或账户信息。

语音问题请注明语言、输入来源（合成语音或麦克风）、预期动作、实际阶段和停止原因码。请勿上传录音、转写文本或原始服务日志。[离线检查](docs/maintenance.md#checks)覆盖 Harness 插件桥接、普通话指令与千问模拟响应。可选的 Windows 本地检查使用合成语音。

可从一个小改动开始。

- 在[任务循环测试](tests/test_mission_loop.py)中模拟切换窗口后选中包裹发生变化，断言旧取件码不会写入。
- 为一种停止原因补充中英文提示和[界面测试](tests/desktop-mission.cjs)。未知错误只显示通用提示，避免泄露原始内容。
- 按[维护指南](docs/maintenance.md)设计一个离线场景，附独立核验方法和一个必须停止的反例。

动作提议和执行须分开。修改动作协议时请覆盖取消、过期输入和无效数据。新模型适配器请附正常动作、拒绝及格式错误的离线样例。

提交合并请求时请简述改动，列出实测命令和未测项，区分模拟输入、回放和 Windows 真机验证。离线贡献无需 API 密钥。示例请独立编写，第三方文件请注明来源及许可。
