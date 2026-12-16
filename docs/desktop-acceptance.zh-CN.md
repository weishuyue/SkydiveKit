# Mac 桌面语音验收记录

2026-12-16 · macOS arm64 · DSH 0.2.2-rc.5 · 插件 0.44.0 · DeepSeek Flash · 本地 X-ASR 与 faster-whisper tiny

本轮以 [OpenSky 桌面版](https://github.com/saadkamal/opensky/tree/a838a07d1c24d1f1a445f79e7a1f7fa44fb6ddb8) 和 [Skydive 公开介绍](https://openai.com/index/meet-skydive/) 为对照。运行步骤见[桌面说明](../desktop/README.md)。实际控制操作限定在本次创建的窗口和系统计算器。语音来自 macOS 合成的普通话音频。

| 功能 | 验收结果 | 范围 |
| --- | --- | --- |
| 首次授权和取消 | 0.44 隔离 DSH 通过 | 插件显示等待麦克风授权，点取消后私有通道收到退出消息。随后再次启动，合成普通话“停止”使侧栏恢复空闲。授权等待使用模拟事件，未确认系统弹窗。单元测试覆盖分项等待、取消后迟到的授权和超时。 |
| 单按钮连续语音、打断和追问 | 0.44 隔离 DSH 离线与真实 DeepSeek 通过 | 打包插件从默认侧栏启动。合成普通话先询问蓝色圆形，再要求长回答，收到部分回答后换成绿色并开口追问。验证旧请求取消、下一轮保留第一轮完整回答，模型依次答蓝、绿。说“停止”后恢复启动页。合成画面不含个人桌面，不验证前台输入。 |
| 单按钮语音打开计算器 | 0.44 前台检查未通过 | 合成语音通过本地识别，系统启动了计算器。DeepSeek Harness 的系统麦克风授权弹窗占据前台，计算器留在后台。未验证前台操作和后续口头停止。现在测试会提前检查是否有系统通知弹窗。 |
| DSH 单按钮启动和停止 | 0.43 通过 | 打包后在隔离 DSH 侧栏连续两次启动、停止。默认页只有一个按钮，无输入框或勾选项。屏幕流开始播放并收到首个麦克风音频包后才报告正在聆听。本项不向模型提交桌面。 |
| 语音停止回到启动页 | 0.43 通过 | 隔离 DSH 的单按钮页面中，合成普通话“停止”经过 AudioWorklet 和本地识别，浮动栏退出，侧栏恢复“启动”，未保存自动监听偏好。 |
| 本机 DeepSeek Harness 桌面端 | 等待系统授权 | 已正常重启应用，原生侧栏只有一个启动按钮。点击后提示缺少辅助功能、屏幕录制和麦克风权限。已触发系统麦克风弹窗，未代替用户授权。隔离 DSH 进程的权限与桌面应用不同。 |
| 启动异常 | 0.43 自动化测试通过 | 覆盖旧后台的两种命令错误、运行时不匹配、缺少权限、语音模型或媒体流启动失败。 |
| DSH 手动打开、重新唤起、退出浮动栏 | 通过 | 兼容旧命令，实验模式单独测试。 |
| 首次连接 | 通过 | 真实浮动栏从连接页进入权限页，使用 DSH 时不需要再次填密钥，保存为文字模式后没有启动麦克风或屏幕共享 |
| 独立密钥及 DSH 模型通道 | 通过 | 两条路径均真实调用 DeepSeek，蓝圆变绿使用合成画面，点击仅检查模型坐标 |
| 说话启动应用 | 通过 | DSH 发出模型请求，macOS 确认系统计算器成为前台。复查画面由测试程序依据前台状态绘制 |
| 取消待确认操作 | 通过 | 真实确认框显示后播放“停止”，确认框关闭、写入次数为零，音频流和画面流释放 |
| 真实流式回答期间改口 | 0.37 DSH 真实 DeepSeek 通过 | 在北京测试页面用合成普通话要求长回答。浮动栏显示第一段文字且未抢焦点，停止按钮可见。第二句中断推理，按标题切换到杭州窗口并全选。新请求不含第一轮对话和答案，读到杭州，随后切回并停止。该次从发出模型请求到收到首段为 799 毫秒，确认浮动栏文字为 838 毫秒。从主进程收到连续四个响音块的第一个到本地取消信号为 64 毫秒。单次数据，不含真人拾音和服务端停止时长。 |
| 打断后忽略迟到的操作 | 通过插件回放 | `--changes --replay` 在真实浮动栏中先说启动计算器，再改口问颜色。第二句开始时旧请求已中止，比较结果返回后再送入迟到的启动指令，动作派发次数为零。两轮模型回复均为脚本生成 |
| 窗口切换时拦截旧操作 | 通过 | 针对窗口 A 准备的滚动在 B 成为前台后被拦截，随后对 B 发出的独立指令成功执行。没有可用窗口标识时退回画面比对 |
| 原生滚动 | 通过 | 窗口 A 从 0 滚到 715，追问“再滚动一点”后到 953。切到窗口 B 滚到 715，窗口 A 仍在 953 |
| 浏览器滚动和读屏 | 通过 | 原生手势滚动独立 Chrome，模型从新视口读到“海棠”。仅提交测试页面，未提交私人桌面 |
| 跨标签页快捷键 | 通过 | DSH 0.25 插件接入真实 DeepSeek。播放“请用快捷键切换到浏览器的第二个标签页然后告诉我城市名”，实测系统 ⌘2、生效后的前台标题及模型回答“苏州”，再启动计算器并追问应用名，最后语音撤回输入提议 |
| 本地切换标签页 | 独立桌面与 DSH 0.31 插件回放通过 | 用合成普通话依次播放“上一个标签页”“下一个标签页”“切换到第一个标签页”“切换到第二个标签页”。Chrome 实际收到四个快捷键，每一步通过 macOS 前台窗口标题核验。四句合计新增模型请求为零。另有第八个和最后一个标签页的指令映射单元测试 |
| 同一应用切换窗口 | 通过 | 合成语音要求切换到当前应用的下一个窗口并读城市名。真实 DeepSeek 通过打包的 DSH 插件发送 macOS 快捷键。用两个不同的 Chrome 窗口 ID 和系统前台标题核验，模型从新画面读出“杭州”，随后启动计算器、追问并撤回操作 |
| 本地切换窗口 | 通过插件回放 | 切到第二个窗口后再说“上一个窗口”“下一个窗口”。macOS 辅助功能验证两次真实焦点变更，这两句没有触发模型调用 |
| 原生屏幕采集与窗口切换 | 通过插件回放 | 保留真实的显示器采集和桌面执行，只替换麦克风和模型。检查切换前后交给模型替身的两张实际桌面截图，每次在临时窗口内检测 12 个背景采样点，至少 8 个符合目标颜色。另核对系统窗口标题及停止后流的释放。未上传桌面 |
| 按标题切换窗口和全选 | 0.36 独立桌面与 DSH 打包插件通过 | 合成普通话先说两个临时 Chrome 窗口的共同标题“城市计划”，确认原窗口仍在前台。随后在同一句中指定“城市计划杭州”并全选。独立检查两个窗口的选区、前台窗口和真实屏幕采样，切回“城市计划北京”并停止。模型调用为零。 |
| 切到指定窗口后读屏与追问 | 0.36 DSH 真实 DeepSeek 通过 | 先从独立网页读出北京，再用一句语音按标题切到另一个窗口并读出杭州。第三次仅提供空白图，模型按顺序复述北京、杭州。系统采集的显示器图仅供本机比对，发给模型的两张网页图仅来自临时页面，提问文本不含标题和答案。 |
| 按应用名切换 | 通过插件回放 | 真实桌面上从临时 Chrome 发出不存在的应用名，Chrome 仍保持前台。合成语音“切换到应用计算器”使先前启动的同一计算器进程回到前台，模型请求数保持不变。最初在系统状态刷新前曾误报未能确认，改为处理窗口事件后核对进程 ID，通过复测 |
| 本地语音指向 | 独立桌面和 DSH 0.29 插件回放通过 | 临时 Chrome 开启网页辅助功能，向第二个窗口添加“静音”按钮。合成语音“请指出静音按钮”经本机转写，直接在系统浮层标记，未触发模型请求、点击或焦点变更。用网页按钮中心和实际浮层内容坐标独立比对，修复前偏右约 222 点、偏下约 38 点，修复后两轴误差均小于 1 点 |
| 默认 Chrome 网页控件 | DeepSeek 看图定位通过 | 临时 Chrome 未指定 `--force-renderer-accessibility`，辅助功能树没有提供网页按钮。合成语音“请指出静音按钮”经本地识别，DSH 发送一次请求，交给真实 DeepSeek 的只有临时网页视口和空白背景。模型从四个按钮中选中静音，系统浮层箭头落在按钮内，焦点未变，网页点击数为零。说“停止”后采集结束。不能据此保证默认 Chrome 离线指向 |
| 目标区域变化 | 回放通过 | 获取画面后，同一网页把“静音”从下方移到上方，模型替身返回原坐标。显示前检查画面变化，拒绝旧坐标，未出现箭头。对照组目标不动时正常显示 |
| 两台显示器 | 通过 | 1512 × 982 和 2560 × 1440。实测采集色块、旧流停止和浮层内容区域与整个显示器边界一致，一次共享一块屏幕 |
| 跨显示器连续语音 | 独立桌面与 DSH 0.34 打包插件通过 | 合成普通话在主屏切到 Chrome 第二个标签页，换到副屏，按应用名唤起“文本编辑”并全选临时文档，再切回主屏、停止。每次比对显示器色块、同一个音频流和音频上下文、旧视频轨道已结束。另核验标签页、选区、文档文字及文件内容。六句本地指令均未请求模型 |
| 跨屏读图与追问 | 真实 DeepSeek 通过 | DSH 0.34 打包插件的同一段语音会话中，第一次从主屏测试网页读出“苏州”，第二次从副屏测试文档读出“青岛”。第三次只附空白图，依靠本轮文字问答按原顺序复述两个城市。三次请求，未发送整屏图 |
| 按文档标题跨应用换屏 | 0.36 独立桌面与 DSH 打包插件通过 | 主屏 Chrome 切到第二个标签页后，合成语音一句话换到副屏、按标题找“城市会议记录”并全选。检查临时文档路径、选区和屏幕高亮。切回主屏后，指定主屏的文本编辑全选被阻止。测试不调用模型。 |
| 单句换屏、切到指定应用并继续操作 | 0.35 桌面回放和 DSH 打包通过 | 主屏上的 Chrome 切到第二个标签页。一句普通话指定第二块屏幕、切换到已运行的“文本编辑”并全选临时文档。另一次将最后一段改为询问文档里的城市名，真实 DeepSeek 读出“青岛”，随后只附空白图，按顺序复述“苏州、青岛”。真实整屏只在本机检查 |
| 换屏中途停止 | 通过 | 新会话换屏期间延迟返回模拟视频流，检查浮动栏可见，播放“停止”，再交付迟到的轨道。迟到轨道已结束，未重新共享或报告成功。另测待机时仅输入文字换屏，没有启动麦克风或视频 |
| 语音识别 | 合成语音部分通过 | 300 毫秒的句中停顿不再切开指令。X-ASR 在本机实时解码，未测真人口音、远场和环境噪声 |
| 0.24 流式普通话跨应用 | 通过 | 打包的 DSH 侧栏与真实 DeepSeek 完成五次请求。滚动独立 Chrome、读到“海棠”、启动计算器、复查、追问，最后语音撤回真实确认框。另在本机已安装的 desktop 配置中验证启动、权限状态和退出 |
| 0.25 说话期间的画面变化 | 通过 | 合成语音提问时将测试画布上的蓝圆改成橙圆。打包的 DSH 插件向真实 DeepSeek 提交两帧，单次请求按顺序答对两种颜色。未开放工具，未执行桌面操作 |
| 0.26 短暂画面变化 | 通过 | 独立计时器让蓝圆变成橙色约 600 毫秒，再恢复蓝色。DSH 打包插件将三帧按时间顺序传给真实 DeepSeek，一次请求答对“蓝、橙、蓝”。测试用合成画布和合成普通话，没有提交个人桌面 |
| 开口前的短暂画面变化 | 桌面和 DSH 回放、真实 DeepSeek 通过 | 确认偏好设置默认关闭后，在临时配置中开启。蓝圆在开口前变成橙色约 600 毫秒，再恢复蓝色。提问时变为绿色。DSH 0.32 打包插件仅提交蓝、橙、蓝三帧，未提交绿色，不提供工具。真实 DeepSeek 单次请求按顺序答对。第一次测试的画布流仍显示占位图，改为创建流前绘制蓝圆。两次蓝色画面的 JPEG 编码不同，分别核对每一帧的来源、颜色和顺序 |
| 开口前切换真实窗口 | 独立桌面与 DSH 插件回放通过 | 两个独立的临时 Chrome 窗口在开口前依次显示 A、B、A，切换由测试程序完成。macOS 前台窗口标题核验每次切换，再从交给模型替身的实际屏幕采样中检查 12 个背景色块，至少 8 个符合对应窗口才算命中。顺序核验通过，语音停止后释放采集。禁用网络模型通道，不上传桌面 |
| 原生点击、键入、快捷键 | 驱动通过 | 独立 Chrome 收到系统点击，输入“北京 Sky”，按 ⌘A 并替换为“海棠”成功。独立测试未代替用户点击批准按钮 |
| 系统文本编辑 | 驱动通过 | 验证临时文档 URL 和选区，输入“北京 · 海棠”，按 ⌘S 保存，读回磁盘内容一致，文档及测试进程已关闭 |
| 同一会话切换应用与追问 | 首次超时，之后连续通过两次 | 在 DSH 中先滚动真实 Chrome，再经 DeepSeek 打开计算器，撤去示意图后追问应用名。模型回答正确，确认框中说“停止”结束会话。首次超时原因待查 |
| 五轮模型请求 | 0.23 打包验收通过 | DeepSeek 指示 Chrome 滚动，从真实测试页新画面回答“海棠”，打开计算器、复查、回答追问。说“停止”撤回提议，退出临时应用。之前的测试曾被暂停、返回不支持的动作或在关闭浏览器时超时 |
| 单句跨应用读取与全选 | 真实 DeepSeek 通过 | DSH 侧栏播放合成普通话，四次请求，三次系统操作。Chrome 切到第二个标签页，读取“苏州”，打开已经加载临时文档的系统“文本编辑”，全选后读到“青岛”。核验回答顺序、macOS 选区、文件内容未变和语音停止。使用独立 Chrome 测试页和按进程、窗口及文档 URL 核验的 TextEdit 窗口截图，未上传整张桌面。未测试用户批准写入 |
| Chrome 与“文本编辑”的真实整屏反馈 | 独立桌面与 DSH 打包插件离线回放通过 | 采集主屏验证两个标签页、文档文字、全选高亮共四帧。另用同一版运行时和隔离测试画面再次走通真实 DeepSeek 四次请求。两项独立验收，未向模型发送整屏图 |
| 单句跨应用往返五步操作 | 0.38 独立桌面、DSH 整屏回放与真实 DeepSeek 通过 | 合成普通话触发六轮请求。真实 Chrome 切换标签页读到苏州，打开文本编辑并全选，读到青岛，再返回起始浏览器窗口，切到第一个标签页，依次答出苏州、青岛、山茶。核对前台窗口、选区、文档内容和答案顺序，最后通过语音停止。首次整屏回放发现系统窗口管理器在场景切换时仍遮住目标，增加窗口中心归属检查后通过。此用例不涉及写入或提交。 |
| 跨应用读值并填写 | 0.39 DSH 真实 DeepSeek 三次通过两次，离线整屏通过 | 合成普通话指令经本地转写。七轮请求中完成六步操作，返回原窗口第一个标签页后向当前输入框输入青岛，按顺序答出苏州、青岛，最后语音停止。独立检查 Chrome 收到的可信输入事件和两个框的内容。初测出现漏记、暂停和意外动作，均中止。收紧单步提示和读值要求，给测试表单加上可见焦点后通过。同一版本第三次运行时模型在文档内提出额外点击，测试在点击前终止。 |
| 输入焦点变化 | 0.39 DSH 离线回放通过 | 在测试确认阶段将焦点切到同窗口另一个文本框，画面不变，原生输入未调用，两框保持为空。测试浏览器显式开启辅助功能。只提供窗口信息的应用无法验证同窗焦点变化。 |
| 跨应用输入前语音取消 | 0.39 DSH 离线整屏通过 | 显示正式确认框后核对“青岛”、选区提示和单次授权按钮。合成语音“停止”关闭确认框及音频和画面流，没有调用输入，两个文本框仍为空。 |
| 默认 Chrome 输入核验 | 0.40 DSH 离线整屏写入、焦点变化拦截及正式确认框语音取消通过 | 测试浏览器去掉强制辅助功能启动参数。按 [Chromium 的应用角色查询实现](https://github.com/chromium/chromium/blob/main/chrome/browser/chrome_browser_application_mac.mm) 在采集时先读取应用角色。独立测试连续三次识别选区、光标位置变化及输入框变化，未修改浏览器设置。 |
| 默认 Chrome 中的连续复测 | 0.40 桌面代码经 DSH 真实 DeepSeek 连续三次通过 | 沿用同一条合成语音，重新创建隔离的 Chrome 页面和文本编辑文档。明确要求模型在文档已处于前台时直接全选。三次分别完成七轮请求，写入青岛、核验备注框为空并按顺序回答两个城市名，最后语音停止。输入授权由测试回调提供。三次测试不足以推断其他应用或真人语音的成功率。 |
| 同屏按应用名切换并返回 | 0.41 DSH 整屏回放通过，真实 DeepSeek 连续三次通过 | 合成语音先让 Chrome 切到第二个标签页。下一句触发本机记录起始窗口、激活文本编辑、读出青岛、返回 Chrome 读出苏州，按顺序回答。再说一句切回应用全选文档，独立核验选区，最后语音停止。每次只发两轮模型请求。初版首次运行在第一轮断言失败，未能确定具体原因，原样复测通过。增加首轮已切换窗口的提示后连续通过三次。 |
| 一句话双屏读值并返回 | 0.42 独立桌面和 DSH 整屏回放、真实 DeepSeek 通过 | 主屏 Chrome 第二个标签页出发。合成普通话要求切到第二个屏幕，激活文本编辑读青岛，再返回起始窗口读苏州。核对答案顺序、浮动栏位置、两次真实采集画面、旧视频轨道结束和音频会话未重建。下一条指令切到第一个标签页，随后语音停止。线上仅发送独立核验的文档窗口和测试网页。 |
| 跨屏返回期间打断 | 0.42 DSH 离线通过 | 主屏原窗口重新激活后，测试程序延迟交付新的视频流。在等待期间说“停止”，确认音频和画面释放，迟到的测试视频轨道被关闭，未再请求模型或发出操作。 |
| 跨应用长任务 | 尚未全面验收 | 需要在真实应用中逐项检查批准后的结果、窗口切换和用户接管 |

## 本机语音对比

在 `desktop` 目录运行 `node scripts/check-mandarin.js --compare --realtime`。将同一批 macOS Tingting 音频按 20 毫秒分块送入实际断句流程，去掉空格、标点及英文字母大小写差异后比较。计时从检测到句尾到文本返回，不含 440 毫秒静音等待、模型推理或桌面执行。

| 本机识别器 | 24 句转写完全匹配 | 额外 8 句否定和暂停匹配 | 断句后中位耗时 |
| --- | --- | --- | --- |
| faster-whisper tiny | 13 | 5 | 210 毫秒 |
| X-ASR int8 | 23 | 8 | 110 毫秒 |

X-ASR 将“请在 Chrome 里面查找 OpenAI”的最后一个词听成了“OPEN I”。短语词表根据这批样本调过，结果仅用于回归，不代表实际使用准确率。否定句检查只覆盖语音转写和本地快捷操作，未测模型对每种否定句的反应。

## 复测 DSH

在仓库根目录准备好桌面依赖、DSH CLI、Playwright 和 Chrome。先用 `npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination .local` 生成对应版本的包。以下命令使用临时 DSH 配置。带 `--live` 的用例需要在环境中设置 `DEEPSEEK_API_KEY`，会产生费用。

```sh
node --test tests/dsh-*.test.mjs
node tests/dsh-smoke.mjs --packed --ui --desktop
node tests/dsh-smoke.mjs --packed --ui --desktop --visual-point --replay
node tests/dsh-smoke.mjs --packed --ui --desktop --visual-point --replay --moved-point
node tests/dsh-smoke.mjs --packed --ui --desktop --visual-point --live
node tests/dsh-smoke.mjs --packed --ui --desktop --changes --replay
node tests/dsh-smoke.mjs --packed --ui --desktop --changes --live
node tests/dsh-smoke.mjs --packed --ui --desktop --changes --transient --live
node tests/dsh-smoke.mjs --packed --ui --desktop --changes --transient --before-speech --replay
node tests/dsh-smoke.mjs --packed --ui --desktop --changes --transient --before-speech --live
node tests/dsh-smoke.mjs --packed --ui --desktop --cross-app --replay
node tests/dsh-smoke.mjs --packed --ui --desktop --live
node tests/dsh-smoke.mjs --packed --ui --desktop --live --calculator
node tests/dsh-smoke.mjs --packed --ui --desktop --live --cross-app
node tests/dsh-smoke.mjs --packed --ui --desktop --live --cross-app --tabs
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --tabs
node tests/dsh-smoke.mjs --packed --ui --desktop --displays
node tests/dsh-smoke.mjs --packed --ui --desktop --display-questions --live
node tests/dsh-smoke.mjs --packed --ui --desktop --displays --combined
node tests/dsh-smoke.mjs --packed --ui --desktop --titles
node tests/dsh-smoke.mjs --packed --ui --desktop --titles --live
node tests/dsh-smoke.mjs --packed --ui --desktop --titles --interrupt
node tests/dsh-smoke.mjs --packed --ui --desktop --titles --interrupt --live
node tests/dsh-smoke.mjs --packed --ui --desktop --displays --combined --document-title
node tests/dsh-smoke.mjs --packed --ui --desktop --display-questions --live --combined
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --tabs --editor
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --tabs --editor --native-screen
node tests/dsh-smoke.mjs --packed --ui --desktop --live --cross-app --tabs --editor
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --tabs --editor --round-trip --native-screen
node tests/dsh-smoke.mjs --packed --ui --desktop --live --cross-app --tabs --editor --round-trip
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --tabs --editor --round-trip --by-app --native-screen
node tests/dsh-smoke.mjs --packed --ui --desktop --live --cross-app --tabs --editor --round-trip --by-app
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --tabs --editor --round-trip --by-app --across-screens --native-screen
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --tabs --editor --round-trip --by-app --across-screens --native-screen --stop-return
node tests/dsh-smoke.mjs --packed --ui --desktop --live --cross-app --tabs --editor --round-trip --by-app --across-screens
node tests/dsh-smoke.mjs --packed --ui --desktop --live --cross-app --tabs --editor --round-trip --transfer
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --tabs --editor --round-trip --transfer --native-screen
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --tabs --editor --round-trip --transfer --divert-input
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --tabs --editor --round-trip --transfer --native-screen --cancel-input
node tests/dsh-smoke.mjs --packed --ui --desktop --live --cross-app --windows
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --windows
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --windows --native-screen
node tests/dsh-smoke.mjs --packed --ui --desktop --replay --cross-app --windows --native-screen --before-speech
```

`--visual-point` 打开一个独立的 Chrome 窗口，移动鼠标并播放合成语音。在线用例仅提交测试页，以按钮边界核验箭头落点。加 `--moved-point` 仅用于回放，测试回答前移动按钮。`--native-screen --before-speech` 单独验证开口前的窗口变化，不启动计算器。除 `--editor` 外，其余带有 `--cross-app` 或 `--calculator` 的用例需要先退出计算器。`--replay` 使用固定模型回复。`--changes` 只用合成画布，`--cross-app` 会操作真实测试窗口。跨应用检查还会移动鼠标，打开临时 Chrome，并将测试页视口放在空白背景上供模型选择滚动位置和读取新内容。使用 `--cross-app` 时最多发起五次请求。加 `--tabs` 后在同一临时窗口创建两个标签页，第一步改为让模型按 ⌘2，随后读出第二页的城市名。测试先核对两个页面的浏览器窗口 ID，再通过 macOS 辅助功能核对临时进程当前窗口的标题。改用 `--windows` 时先确认测试页面在两个不同窗口，再通过系统标题验证切换结果。只检查该进程，标题不发给模型。`--native-screen` 只允许在 `--replay` 配合 `--windows` 或 `--tabs --editor` 时使用。`--windows` 不带 `--before-speech` 时会在临时 Chrome 启用网页辅助功能并测量语音指向误差。会采集真实屏幕，在测试入口内禁用模型管道和直接 API 请求。其余测试向独立 Electron 测试入口注入合成麦克风和隔离的测试画面，使用正式 DSH 插件、模型管道、音频处理、动作执行器和确认框。仅允许启动一次计算器，不允许派发文字。

## 跨应用验收范围

用 `--titles --interrupt` 检查回答过程中打断、切窗、全选和下一轮读图。默认使用保持打开的本地流，添加 `--live` 后用两次真实 DeepSeek 请求，分别发送两个临时网页的视口。显示器采集只在本机核对。首段时间以收到非空文字为准，显示时间以轮询确认浮动栏可见且呈现文字为准。

单屏可运行 `--titles`，需要 Chrome、屏幕录制、辅助功能权限和本地语音识别。加 `--live` 会将两张临时网页图片和一张空白图片经 DSH 发送给 DeepSeek。测试前请不要移动鼠标或切走测试窗口。`--displays --combined --document-title` 在双屏环境中验证按标题切换到副屏的临时文档。

`--displays` 独立测试双屏，仅在线下运行，拒绝同时指定 `--live`。需要两块扩展显示器、Chrome 和已退出的“文本编辑”。系统权限与普通话识别器需就绪。测试把临时文档放在第二块屏幕，在同一次语音会话中分句换屏和激活应用，使用真实系统截图做本地比对，结束时恢复测试文档位置。未测试让模型自行切换显示器，也未把两块屏幕一起发给模型。

另一个用例 `--display-questions --live` 在上述操作中插入三句普通话提问。每次先在本机比对实际屏幕，再为模型单独构造测试附件。仅允许独立 Chrome 的测试页、已核验窗口与文档身份的“文本编辑”截图、空白图各一次。逐次核对会话历史只含之前的文字问答，检查提问中没有城市名。模型不负责切换显示器和应用，测试只允许执行指定本地操作。独立回放把“请只告诉我”转成了“请知告诉我”，说明语音转写仍会出错。

加 `--combined` 后，换屏、切到应用和全选或读图使用同一段合成普通话。第一次全选验收缺少高亮前的参考图，现于测试文档打开时采集独立参考图，再检查最终选区与画面。切换时核对指定应用进程、前台窗口和屏幕范围。离线桌面和打包插件还实际将文档留在副屏，用文字指定主屏上的“文本编辑”并要求全选。窗口不匹配时返回暂停提示，未再次派发按键或请求模型，文件内容未变。独立单元测试还模拟了应用重名、屏幕不存在、换屏被打断和模型返回操作前失去焦点。

`--editor` 需要先退出“文本编辑”，无需退出计算器。测试先打开临时 RTF 文件和带两个标签页的独立 Chrome。不带 `--native-screen` 时，为避免采集其他窗口，测试画面流只接收独立测试页或核验过的文档窗口，每个动作结束后刷新画面，再调用原有反馈检查。测试早期发现过画面刷新滞后和缺失截图尺寸，已增加尺寸、非空画面与画面变化检查。首次真实请求没有通过最终断言，复测确认切到文档后缺少浏览器城市名。增加单次任务内的短文本字段后复测通过。之后一次复测在第一步未通过完整参数比对，当时的日志无法区分具体差异。0.33 只在用户明确要求逐步执行时限制每轮最多一个动作，在派发前拒绝多动作组合。验收逐项检查动作、快捷键、坐标和每次请求的步数限制，忽略无关的可选字段。打包回放和真实 DeepSeek 复测均通过，核验了后续请求的工具参数包含第一座城市。此检查不代表所有多步任务都会成功。

加上 `--native-screen` 后用真实主屏采集，禁用外部模型请求，不注入反馈画面。测试将临时文档移到主屏，结束时恢复原位置。前两帧采样验证标签页背景。后两帧用系统辅助功能查询文字范围，按 12 列比较整屏图与独立文档窗口截图的平均颜色，另验选区和文件内容。此检查验证了同屏操作，未验证跨显示器切换。模型输出为固定回放，没有用整屏图调用真实 DeepSeek。

早期测试曾在切换标签页后拿到不匹配的画面。Mac 的 DeepSeek 模型操作切应用、切标签页、切窗口或全选后，增加一次间隔 120 毫秒的复查。另一次测试在全选前暂停。复现发现更换窗口时，旧控件搜索结果可能为布尔值，读取控件标识时报错，导致窗口快照被丢弃。现为新窗口分配新标识，旧窗口的动作仍会被拒绝。

加 `--round-trip` 会执行五个动作，先切到临时 Chrome 的第二个标签页，再打开“文本编辑”并全选测试文档，随后通过 macOS 辅助功能返回同一个浏览器窗口，切到第一个标签页。检查之前读到的两个城市名是否仍在各轮工具记录中，并检查答案顺序和第一页花名。线上测试仅提交独立标签页或核验过的临时文档画面。真实整屏回放禁用外部请求。

使用 `--by-app` 会先在本机切到第二个标签页，随后测试在同一条指令中切换到已运行的应用、读屏和返回。首轮请求只允许临时文档，次轮只允许隔离网页，并检查首轮指令未包含应用名。再说一句切到文本编辑并全选，检查操作不新增模型请求。整屏回放不联网。

加 `--across-screens` 需要两台显示器。浮动栏先从主屏切到第二个屏幕，再返回主屏。核对真实画面后线上只提交隔离图像。回程后继续切换浏览器标签页。离线模式加 `--stop-return` 可测试在回程等待视频流时说“停止”。

加 `--transfer` 会继续测试跨应用输入。只在隔离的测试进程中替换确认回调，限定第六轮、临时浏览器、已核验选区和固定文字“青岛”。正式插件仍要求用户确认。加 `--divert-input` 会在测试确认期间切换到同窗另一个输入框，检查没有发出输入事件。`--cancel-input` 单独使用正式确认框，禁用实际键入，在语音停止前后分别核对确认内容和文本框状态。

## 回归测试退出

首次实时标签页测试通过功能检查后，Chrome 辅助进程仍持有测试端的输出管道。手动停止本次临时服务并清理测试目录后，调整了侧栏测试的退出逻辑。模拟辅助进程持有管道 24 秒时，侧栏启动退出测试约 7 秒完成。再次运行 `--live --cross-app --tabs` 时，五次模型请求、操作及清理共约 36 秒，退出码为 0。

## 仍有差距

DeepSeek 路径在本机持续采集语音和共享屏幕，断句后发送文本和按需截取的画面。语音提问画面变化时，按约 240 毫秒的间隔在本机采样，最多发四张图。更短暂的变化可能丢失，模型不会收到连续的音视频流。DSH 模式会将提交的截图作为本机附件保存。未验证与 Skydive 相同的延迟、长任务成功率或任意应用兼容性。系统保护窗口、缺少权限和用户接管都会限制操作。
