# Mac 桌面语音验收记录

2026-12-16 · macOS arm64 · DSH 0.2.2-rc.5 · 插件 0.22.0 · DeepSeek Flash · 本地 faster-whisper tiny

本轮以 [OpenSky 桌面版](https://github.com/saadkamal/opensky/tree/a838a07d1c24d1f1a445f79e7a1f7fa44fb6ddb8) 和 [Skydive 公开介绍](https://openai.com/index/meet-skydive/) 为对照。运行步骤见[桌面说明](../desktop/README.md)。实际控制操作限定在本次创建的窗口和系统计算器。语音来自 macOS 合成的普通话音频。

| 功能 | 验收结果 | 范围 |
| --- | --- | --- |
| DSH 打开、重新唤起、退出浮动栏 | 通过 | 打包插件在隔离 DSH 侧栏实测，另核对本机 desktop 配置中已安装的命令 |
| 首次连接 | 通过 | 真实浮动栏从连接页进入权限页，使用 DSH 时不需要再次填密钥，保存为文字模式后没有启动麦克风或屏幕共享 |
| 独立密钥及 DSH 模型通道 | 通过 | 两条路径均真实调用 DeepSeek，蓝圆变绿使用合成画面，点击仅检查模型坐标 |
| 说话启动应用 | 通过 | DSH 发出模型请求，macOS 确认系统计算器成为前台。复查画面由测试程序依据前台状态绘制 |
| 取消待确认操作 | 通过 | 真实确认框显示后播放“停止”，确认框关闭、写入次数为零，音频流和画面流释放 |
| 打断后忽略迟到的操作 | 通过回归测试 | 模拟模型延迟，验证中止信号和未派发点击 |
| 窗口切换时拦截旧操作 | 通过 | 针对窗口 A 准备的滚动在 B 成为前台后被拦截，随后对 B 发出的独立指令成功执行。没有可用窗口标识时退回画面比对 |
| 原生滚动 | 通过 | 窗口 A 从 0 滚到 715，追问“再滚动一点”后到 953。切到窗口 B 滚到 715，窗口 A 仍在 953 |
| 浏览器滚动和读屏 | 通过 | 原生手势滚动独立 Chrome，模型从新视口读到“海棠”。仅提交测试页面，未提交私人桌面 |
| 两台显示器 | 通过 | 1512 × 982 和 2560 × 1440。实测采集色块、旧流停止和浮层定位，一次共享一块屏幕 |
| 语音识别 | 部分通过 | 300 毫秒的句中停顿不再切开指令。tiny 仍会产生同音字，未测真人口音、远场和环境噪声 |
| 原生点击、键入、快捷键 | 驱动通过 | 独立 Chrome 收到系统点击，输入“北京 Sky”，按 ⌘A 并替换为“海棠”成功。独立测试未代替用户点击批准按钮 |
| 同一会话切换应用与追问 | 首次超时，之后连续通过两次 | 在 DSH 中先滚动真实 Chrome，再经 DeepSeek 打开计算器，撤去示意图后追问应用名。模型回答正确，确认框中说“停止”结束会话。首次超时原因待查 |
| 跨应用长任务 | 尚未全面验收 | 需要在真实应用中逐项检查批准后的结果、窗口切换和用户接管 |

## 复测 DSH

在仓库根目录准备好桌面依赖、DSH CLI、Playwright 和 Chrome。先用 `npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination .local` 生成对应版本的包。以下命令使用临时 DSH 配置。带 `--live` 的用例需要在环境中设置 `DEEPSEEK_API_KEY`，会产生费用。

```sh
node --test tests/dsh-*.test.mjs
node tests/dsh-smoke.mjs --packed --ui --desktop
node tests/dsh-smoke.mjs --packed --ui --desktop --live
node tests/dsh-smoke.mjs --packed --ui --desktop --live --calculator
node tests/dsh-smoke.mjs --packed --ui --desktop --live --cross-app
```

最后两项需要先退出计算器。跨应用检查还会移动鼠标，打开临时 Chrome 并执行一次本地滚动，随后向模型追问一次。测试向独立 Electron 测试入口注入合成麦克风和测试画面，使用正式 DSH 插件、模型管道、音频处理、动作执行器和确认框。仅允许启动一次计算器，不允许派发文字。

## 仍有差距

DeepSeek 路径在本机持续采集语音和共享屏幕，断句后发送文本和按需截取的画面。模型不会收到连续的音视频流。DSH 模式会将提交的截图作为本机附件保存。未验证与 Skydive 相同的延迟、长任务成功率或任意应用兼容性。系统保护窗口、缺少权限和用户接管都会限制操作。
