# DSH 插件验证记录

## v0.19 插件内直接试用 · 2026 年 12 月 16 日

[试用结果](results/dsh-trial19.png) · [插件说明](../plugins/dsh-skydivekit/README.md)

在干净的 DSH Web 测试配置中安装插件包，清除所有 `SKYDIVEKIT_MAC_*` 配置后，点击“试用 Mac 窗口”。由插件临时编译并启动 AppKit 窗口。验证本地解析、撤销、点击、中文输入、勾选、上下滚动与退出。联网测试由脚本确认三次提议，DeepSeek 报告完成共 2064 ms，不计编译和启动时间。联网测试使用临时配置，未读取桌面端个人会话。第二条命令会调用模型。

```sh
node tests/dsh-smoke.mjs --packed --ui --mac --trial
node tests/dsh-smoke.mjs --packed --ui --mac --trial --live --preview
```

## v0.18 连续语音操作 · 2026 年 12 月 16 日

[语音实测侧栏](results/dsh-operator18.png) · [语音测试](../tests/dsh-mac-ui.mjs) · [使用说明](../plugins/dsh-skydivekit/README.md)

参考 [OpenSky 本地语音路径](https://github.com/saadkamal/opensky/blob/main/docs/fast-voice.md)，上下滚动直接在本机解析。检测到开口就撤销旧提议，允许在旧模型请求尚未返回时接受新目标。正在操作驱动时仍保留互斥检查。

在 DSH Web 0.2.2-rc.5 中以 macOS Tingting 合成的普通话驱动 Chrome 虚拟麦克风。使用真实 AudioWorklet、faster-whisper tiny、DeepSeek、独立 AppKit 进程与本机合成语音。自动化脚本核对并点击确认，播报音量设为零，核验合成结束事件。未使用实体麦克风或测试环境噪声。

- 本地测试说“向下滚动”，再开口打断并重新提出滚动建议。确认一次后应用独立报告 25%。说“停止”释放了麦克风。
- 联网测试改口说“请帮我展开设置，填写标签名称为北京，然后勾选显示预览”。自安排第二段音频播放起，320 ms 时旧滚动提议消失，滚动位置仍为零。该计时含音频启动延迟，不能与语音结束到首次动作的耗时直接比较。
- 识别结果将“预览”写成了“遇览”。模型根据当前可用控件选对了目标。展开、填入“北京”和勾选分别在 8051、8456、8940 ms 通过独立核对。9738 ms 收到完成回复，含约 6 秒音频及自动确认。语音停止后会话结束，未请求桌面截图。

复现时使用下方 v0.17.1 的准备步骤，并安装中文 Tingting 语音和缓存好的 faster-whisper tiny。通过 `SKYDIVEKIT_VOICE_PYTHON` 指定 Python。测试自行启动本地语音服务，需空出 17653 端口。第二条使用真实 API，可能计费。

```sh
node tests/dsh-smoke.mjs --packed --ui --mac --external --mic
node tests/dsh-smoke.mjs --packed --ui --mac --external --mic --live --preview
```

### Chrome 实测

- [真实标签页截图](results/dsh-tab18.png)使用独立 Chrome 的原生共享功能。测试每次创建随机标题的标签页，生成六位数并显示在中央。核实共享类型、背景色和轨道停止状态后，将该帧和问题发送给 DeepSeek。提问不含答案。实测读出 447385，与当轮随机值一致。一次试跑在 Chrome 共享选择阶段超时，重新运行通过。
- [可见窗口中的三步任务](results/dsh-visible18.png)使用独立 Chrome 和离线测试页面。DeepSeek 依次提议展开、填写“青松”、生成预览并核对结果。含测试脚本确认共 4644 ms。另用本地驱动在 Python 中文教程原站滚动后点击章节链接，核实目标路径。原站测试没有调用模型。
- 最终回归再次验证跨进程语音，第二条指令播放至模型报告完成共 9073 ms。仍出现同音误识别，建议逐步核对。

```sh
node tests/dsh-smoke.mjs --packed --ui --tab --live --preview
node tests/dsh-smoke.mjs --packed --ui --control --visible --live --preview
node tests/dsh-control-probe.mjs --public
```

## v0.17.1 跨进程操作 · 2026 年 12 月 16 日

[DeepSeek 运行结果](results/dsh-mac-external.png) · [独立测试应用](../tests/fixtures/mac-window.swift) · [界面测试](../tests/dsh-mac-ui.mjs)

在 macOS 14.6.1 上用临时 DSH Web 0.2.2-rc.5 安装插件包。辅助功能检查通过后，测试启动一个独立的 AppKit 应用，使用每轮随机生成的应用标识和完整窗口标题。测试程序在每一步向目标进程查询真实控件状态，文字只核对是否等于“青松”。未操作个人应用。截图只保存 DSH 测试侧栏。

### DeepSeek 实测

以一条中文指令发起任务。deepseek-flash 逐步提出动作，测试脚本核对目标、代替用户点击确认。每步执行后重新读取原生控件。以下为单次累计耗时，包含自动确认和状态核对，不含编译、启动和建立会话。

| 检查点 | 累计耗时 |
| --- | ---: |
| 展开设置，出现输入框和复选框 | 1215 ms |
| 独立进程确认文本恰为“青松” | 2141 ms |
| 独立进程确认已勾选“显示预览” | 2659 ms |
| DeepSeek 根据最新状态报告完成 | 3469 ms |

### 本地操作和回归

- 取消第一条待执行的滚动建议，目标仍在顶部。点击、填入中文和勾选均通过。
- 旧助手拒绝了标准滚动条操作。诊断发现中心命中的是滚动条内部的 `AXIncrementPage`。新助手只额外接受同进程、同窗口、直接隶属于目标滚动条的翻页按钮或滑块，仍只写原滚动条的值。
- 按每次 25% 从顶端滚到底部再返回，目标应用独立核实了全部 8 次位置变化。重新提出滚动建议后由同一应用的第二个窗口遮住目标，确认时操作被拒绝，位置保持 0%。
- 125 项 Node 测试通过。测试仅覆盖所列 AppKit 控件，未验证第三方应用。

### 复现

先按[插件说明](../plugins/dsh-skydivekit/README.md)配置 DSH、Playwright、Chrome 和辅助功能权限。从仓库根目录运行。最后一条需要在本地提供 `DEEPSEEK_API_KEY`，最多调用模型 7 次，可能计费。测试会短暂显示窗口并自动关闭。

```sh
mkdir -p .local
export SKYDIVEKIT_TEST_MAC_HELPER="$PWD/.local/skydivekit-mac-0.17.1"
swiftc -O plugins/dsh-skydivekit/mac-control.swift -o "$SKYDIVEKIT_TEST_MAC_HELPER"
"$SKYDIVEKIT_TEST_MAC_HELPER" --check
npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination .local
node --test tests/dsh-*.test.mjs
node tests/dsh-mac-probe.mjs
node tests/dsh-smoke.mjs --packed --ui --mac --external
node tests/dsh-smoke.mjs --packed --ui --mac --external --live --preview
```

## v0.17 macOS 原生控件 · 2026 年 12 月 16 日

[使用说明](../plugins/dsh-skydivekit/README.md#macos-原生控件--v017) · [侧栏实测截图](results/dsh-mac17.png) · [Swift 助手](../plugins/dsh-skydivekit/mac-control.swift) · [DSH 驱动](../plugins/dsh-skydivekit/mac.js)

本次验证覆盖助手自己创建的 AppKit 控件和外部应用的权限拒绝路径。测试环境为 macOS 14.6.1、Swift 5.10 和临时 DSH Web 0.2.2-rc.5。辅助功能信任检查返回 false，未修改系统设置，未对其他应用执行操作。跨进程验证结果见上方 v0.17.1。

设计参考 [OpenSky macOS 控件驱动](https://github.com/saadkamal/opensky/blob/main/app/controls/mac.js)及其[控件测试](https://github.com/saadkamal/opensky/blob/main/test/mac-controls.test.js)。本项目用 Swift 持有控件对象，通过标准输入输出连接 DSH。只对外提供当前编号、控件类型、名称和状态。模型输入还包含用户目标和本轮操作记录，可能包括用户新指定的文字。没有调用截屏接口。报告中的截图由界面测试单独保存。

### 真实 DeepSeek 与本机 AppKit 演示

[界面测试](../tests/dsh-mac-ui.mjs)要求 deepseek-flash 展开设置、填写“青松”、勾选显示预览。输入框和复选框在展开后才进入可用控件列表。脚本逐步核对模型提议并代替用户点击确认。最后一次模型请求读取“已填写”和“已选中”状态。助手本地检查写入值，模型只知道用户要求填写的文字。

| 阶段 | 首轮累计耗时 | 最终包累计耗时 |
| --- | ---: | ---: |
| 展开设置 | 438 ms | 946 ms |
| 填写标签名称 | 789 ms | 1395 ms |
| 勾选显示预览 | 1154 ms | 2238 ms |
| 返回完成描述 | 1969 ms | 3042 ms |

两轮共 8 次模型请求。计时从输入目标前开始，含自动确认，不含启动 DSH 和打开会话。最终包本地模式三次从点击确认到界面显示新状态分别为 53、62、56 毫秒。执行后先直接读取状态，仅当未见变化时延迟 150 毫秒再读取一次，不重发动作。这些数字仅供复现，无法代表真实应用或人工确认速度。

### 回归与复现

- [原生协议测试](../tests/dsh-mac-probe.mjs)检查重复操作、两次不同的非空输入、旧值不出现在输出中、滚动、取消及权限不足。目标配置固定为演示控件和不存在的应用。
- [会话测试](../tests/dsh-mac.test.mjs)检查宿主配置、无图规划、拒绝错误目标与失效操作、状态未变时暂停。125 项 Node 测试通过。
- 打包安装、Chrome 操作与虚拟麦克风改口通过。旧版离线快测 10 项事件全部通过。

在仓库根目录运行。界面测试使用临时 DSH 和 Playwright，需要按插件说明配置 CLI、NODE_PATH 和 Chrome。最后一条使用真实模型，每轮最多 7 次调用，可能计费。

```sh
mkdir -p .local
swiftc -O plugins/dsh-skydivekit/mac-control.swift -o .local/skydivekit-mac
npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination .local
node --test tests/dsh-*.test.mjs
node tests/dsh-mac-probe.mjs
node tests/dsh-smoke.mjs --packed --ui --mac
node tests/dsh-smoke.mjs --packed --ui --mac --live --preview
```

## v0.16 DeepSeek 通用操作 · 2026 年 12 月 16 日

[使用说明](../plugins/dsh-skydivekit/README.md#通用操作--v016) · [输入前的目标标记](results/dsh-control-review16.png) · [实测结果](results/dsh-control-done16.png)

参考 [OpenSky 的本地指令与模型分流方式](https://github.com/saadkamal/opensky#how-fast-is-it)。[会话调度](../plugins/dsh-skydivekit/harness.js)管理指令、打断、单次确认和步数上限。[DeepSeek 适配器](../plugins/dsh-skydivekit/grounding.js)只提出下一步。[浏览器驱动](../plugins/dsh-skydivekit/control.js)负责观察和执行。页面对应的测试目标与预期结果只在测试中指定。

### 一条目标，三次执行，四次模型请求

在 macOS 临时 DSH Web 0.2.2-rc.5 中安装打包插件。向 deepseek-flash 发送[动态测试页](../tests/fixtures/control.html)截图和中文指令“展开设置，将标签名称填为青松，然后点击生成预览。看到预览结果就停止并报告显示的名称。”

| 步骤 | 实际结果 | 最终包累计耗时 |
| --- | --- | ---: |
| 点击 | 展开设置，出现输入框和按钮 | 1.905 秒 |
| 输入 | 标签名称变为青松 | 3.754 秒 |
| 点击 | 生成预览，页面显示青松 | 5.039 秒 |
| 核对 | 模型读回青松并停止 | 6.344 秒 |

[界面测试](../tests/dsh-control-ui.mjs)核对每个提议，再代替用户点确认。计时从填写任务前开始，包含自动确认和测试截图，不含启动浏览器和人工思考时间。首轮用时 4.789 秒，两轮均调用模型四次。仅验证了该任务，模型的完成描述仍需要用户核对。

### 分开验证的能力

- 用合成语音、虚拟麦克风和本地 voice.py 在滚动待确认时打断。旧动作没有执行，转写替换了输入框中的指令，未自动发送。随后本地点击、中文填写、上下滚动及 Esc 退出通过。
- [独立浏览器测试](../tests/dsh-control-probe.mjs)核对被替换的同外观控件、原地修改的链接、密码页面和实际字段值。另在 [Python 中文教程原网页](https://docs.python.org/zh-cn/3/tutorial/)由脚本滚动一次并点击第二章，核对跳转 URL，未调用模型。
- 120 项 Node 测试通过。安装包回归覆盖旧版离线寻答、资料库错误路径恢复和 10 个离线事件。当前通用操作使用独立 Chrome 的 DOM，尚未接管个人浏览器、系统鼠标键盘或其他应用。

### 复现

按插件说明配置 DSH、Playwright、Chrome。加 `--mic` 还需要本机语音依赖及 v0.11 测试使用的合成音频。倒数第二条只访问公开教程。最后一条使用离线合成页面，真实 DeepSeek 请求最多七次，可能计费。

```sh
mkdir -p .local
npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination .local
node --test tests/dsh-*.test.mjs
node tests/dsh-control-probe.mjs
node tests/dsh-smoke.mjs --packed --ui --control --preview
node tests/dsh-smoke.mjs --packed --ui --control --mic
node tests/dsh-control-probe.mjs --public
node tests/dsh-smoke.mjs --packed --ui --control --live --preview
```

## v0.15 公开网页寻答 · 2026 年 12 月 16 日

[使用说明](../plugins/dsh-skydivekit/README.md#公开网页寻答--v015) · [界面测试](../tests/dsh-explore-ui.mjs) · [网络与取消测试](../tests/dsh-public.test.mjs) · [离线阅读页测试](../tests/dsh-public-probe.mjs)

在 macOS 临时 DSH Web 0.2.2-rc.5 安装打包插件，允许目录为 [Python 中文教程](https://docs.python.org/zh-cn/3/tutorial/)。使用键盘输入问题，询问教程第二章建议把哪个目录加入 Unix shell 搜索路径。测试脚本只提供起点和问题，自动模式完成后再核对答案、证据和来源网址。

| 实测 | DeepSeek 选择的步骤 | 结果 | 请求次数 | 端到端用时 |
| --- | --- | --- | ---: | ---: |
| 首轮 | 向下滚动 → 2. 使用 Python 的解释器 | `/usr/local/bin` | 3 | 8.905 秒 |
| 最终安装包复测 | 向下滚动 → 2. 使用 Python 的解释器 | `/usr/local/bin` | 3 | 5.894 秒 |

两次均由 deepseek-flash 选择操作并从[第二章正文](https://docs.python.org/zh-cn/3/tutorial/interpreter.html)摘录答案。时间包括启动浏览器、获取页面、动作预览及模型请求。本次只验证同一问题的两次运行，不能推断其他网站的表现。阅读页保留文本和部分链接，未加载原站 CSS、图片和脚本。原站目录与内容变化可能导致测试失败。界面截图仅保留在本地 `.local/dsh-explore-public.png`。

### 测试范围

- 手动联网浏览验证了超出允许目录的起点被拒绝、修改网址撤销授权、进入章节、返回及停止。未请求桌面共享。
- 112 项 Node 测试通过。网络层使用模拟响应检查地址范围、重定向、响应格式、大小和取消。独立 Chrome 使用合成网页检查脚本、跳转标签、外链、隐藏内容、内联文字和返回缓存。
- 安装包通过注册、离线寻答、资料库错误路径恢复和 10 项离线事件测试。未测试登录站点、动态单页应用或其他平台。

### 复现

按插件说明配置 DSH CLI、Playwright、Chrome。最后两条会访问 Python 官网，仅最后一条需要 DeepSeek 凭据，最多 7 次模型请求。

```sh
mkdir -p .local
npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination .local
node --test tests/dsh-*.test.mjs
node tests/dsh-public-probe.mjs
node tests/dsh-smoke.mjs --packed --ui --public --preview
node tests/dsh-smoke.mjs --packed --ui --public --live --preview
```

## v0.14 网页寻答 · 2026 年 12 月 16 日

[操作说明](../plugins/dsh-skydivekit/README.md#网页寻答--v014) · [活动页截图](results/dsh-guide14.png) · [船期页截图](results/dsh-ferry14.png) · [自备站点样本](../tests/fixtures/guide-site.json)

在 macOS 临时 DSH Web 0.2.2-rc.5 中安装 v0.14.0 打包文件。两份虚构站点均在隔离的离线 Chrome 中运行。DSH 通过 deepseek-official 调用 deepseek-flash。下表记录最后一轮从点击自动寻答到看到结果的耗时，含启动浏览器和每次执行前的预览。

| 问题 | 模型选择的操作 | 回答 | 调用 | 耗时 |
| --- | --- | --- | ---: | ---: |
| 周日的星空摄影课在哪里集合？只回答地点名称 | 活动与课程 → 周日 · 星空摄影课 | 北岸天文台 | 3 | 4.391 秒 |
| 周日南线的末班船几点离港？仅回答 HH:MM | 周末班次 → 向下滚动 | 18:45 | 3 | 4.401 秒 |

第一题的答案在折叠区里，第二题首屏有周六南线和周日北线两个干扰时间。两次实测均按预期找到两题的原文，合计 12 次模型请求。测试脚本负责输入问题和核对结果，未提供正确路径。模型只能返回当前动作编号、带文本编号的原文片段或停止。插件核对片段存在于当前可见文本，无法保证所选文字与问题语义匹配。样本仅覆盖这两题，不代表任意网站的准确率或响应速度。

### 离线与异常路径

- [侧栏测试](../tests/dsh-explore-ui.mjs)从失物招领页返回首页、改走活动页，随后在另一站点滚动。确认本地模式零次模型请求、修改问题撤销授权、Esc 和停止按钮均可退出。两种模式都未请求桌面共享。
- [浏览器测试](../tests/dsh-explore-probe.mjs)检查站外链接、下载、弹窗、隐藏和屏幕外文字、两个同名折叠项，并用外观不变的替换节点验证旧目标失效。
- [单元测试](../tests/dsh-explore.test.mjs)覆盖错误路径、错误证据、重复执行、等待模型时停止和六步上限。第七次请求只能给出答案或停止。

### 回归记录

104 项 Node 测试和 6 项 Python 语音接口测试通过。语音输入在虚拟麦克风和本机转写服务上单独测试，确认只填写问题、释放音轨并清除授权。上表两次自动寻答使用键盘输入。原生标签页共享有一次等待超时，单独重跑通过。语音查书测试改为等待播报开始后再播放下一句，避免启动时被提前打断。离线快测的 10 个事件全部通过。批量运行的最后一项语音对话测试在确认无口令的问题保留在本机后未退出。单独重跑通过了打断、口令停止及轨道释放检查，原进程已清理。挂起原因尚未定位。

### 复现

先按插件说明配置 DSH、Playwright 和 Chrome。在仓库根目录运行以下命令。只有最后一条需要配置 DeepSeek 凭据并产生模型请求，每次运行两题合计最多 14 次。

```sh
mkdir -p .local
npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination .local
node --test tests/dsh-*.test.mjs
node tests/dsh-explore-probe.mjs
node tests/dsh-smoke.mjs --packed --ui --explore --preview
node tests/dsh-smoke.mjs --packed --ui --explore --live --preview
```

## v0.13 语音追问、本机播报与离线查书 · 2026 年 12 月 16 日

[操作说明](../plugins/dsh-skydivekit/README.md#语音追问播报与查书--v013) · [追问结果](results/dsh-follow13.png) · [搜索结果](results/dsh-search13.png) · [第一本](results/dsh-open13.png) · [下一本](results/dsh-next13.png)

在 macOS 临时 DSH Web 0.2.2-rc.5 安装 v0.13.0。语音输入使用 Tingting 合成音频、Chrome 虚拟麦克风和本机 faster-whisper tiny。播报选用浏览器返回的本机普通话音色。测试将单条播报音量设为零，通过浏览器语音事件验证，不改变系统音量。没有测试真实麦克风、声音听感或外放回声。

### 共享窗口追问

| 语音输入 | 观察结果 | DeepSeek 调用 |
| --- | --- | ---: |
| 请问，第一行的文件名是什么 | 年度规划.pdf | 1 |
| 再说一遍 | 本机重复上次回答，发送帧数保持为 1 | 0 |
| 请问，刚才那个文件的负责人是谁 | 侧栏显示目标为“年度规划.pdf”的负责人，返回“苏遥” | 1 |

三次播报均启动。前两次播放因下一句话开始而收到 interrupted 事件。新问题使用当时的单张截图。会话只保留上一条有效结果及有限的文件名或用户定位目标，不回传旧图、坐标或整段历史。[对话测试](../tests/dsh-dialogue.test.mjs)分别在说话前、说话中和等待画面稳定时切换画面，确认过期追问未发出。

### 语音逛馆

三条离线指令共执行五个浏览器动作。每条指令使用新的独立 Chrome 实例。插件通过 DSH 的本地执行路径逐步核对页面、控件与一次性操作凭据。界面保留实际搜索顺序和刚才打开的书目。本轮没有请求屏幕共享，也没有调用云端模型。

| 语音输入 | 结果 | 从播放到显示 |
| --- | --- | ---: |
| 搜索星空 | 找到《星空漫游》和《星空摄影入门》 | 3.314 秒 |
| 打开第一本 | 查看《星空漫游》 | 3.815 秒 |
| 打开下一本 | 查看《星空摄影入门》 | 3.818 秒 |

前两条播报被插话打断，最后一条正常播放到结束，浏览器返回 end 事件。

短语音识别曾把“搜索星空”写成“收索星空”或“搜索新空”。仅在离线馆藏的完整搜索指令中允许这两个变体。“新空”按“星空”搜索时会提示用户。其他主题和自由文本不做替换。样本只有两类任务，不能由此推算真实环境的成功率。

[浏览器测试](../tests/dsh-voice-ui.mjs)检查当前书目、播报文本、本机音色以及退出时的音轨状态。[宿主测试](../tests/dsh-browser.test.mjs)检查搜索结果顺序和拒绝收藏、未知目标及云端执行。语音逛馆的自动执行仅限内置离线资料库。

### 复现

先按下方 v0.11 和 v0.12 的步骤准备本机依赖、当前版本安装包、question11.wav、dialog12.wav 和 stop12.wav。升级后要使用新版 voice.py。测试自行启动和关闭语音服务，需空闲端口 17653 和可用的浏览器本地中文音色。

```sh
say -v Tingting -r 160 -o .local/search13.aiff '搜索星空。'
say -v Tingting -r 160 -o .local/open13.aiff '打开第一本。'
say -v Tingting -r 160 -o .local/next13.aiff '打开下一本。'
say -v Tingting -r 160 -o .local/follow13.aiff '请问，刚才那个文件的负责人是谁？'
say -v Tingting -r 160 -o .local/repeat13.aiff '再说一遍。'
for sample in search13 open13 next13 follow13 repeat13; do
  ffmpeg -v error -i ".local/$sample.aiff" -ar 16000 -ac 1 -c:a pcm_s16le ".local/$sample.wav"
done
node --test tests/dsh-*.test.mjs
"$SKYDIVEKIT_VOICE_PYTHON" -B tests/dsh-voice-service.py -v
node tests/dsh-smoke.mjs --packed --ui --tour --preview
```

仅在已通过环境配置 DEEPSEEK_API_KEY 且接受计费时运行 `node tests/dsh-smoke.mjs --packed --ui --dialogue --live --follow --preview`，验证真实追问。正常流程触发两次读屏调用。

## v0.12 共享窗口里的语音问答与定位 · 2026 年 12 月 16 日

[使用说明](../plugins/dsh-skydivekit/README.md#语音对话--v012) · [第一次回答](results/dsh-dialogue-0.png) · [恢复行序后的回答](results/dsh-dialogue-1.png) · [定位标记](results/dsh-dialogue-point.png)

在 macOS 临时 DSH Web 0.2.2-rc.5 中安装 v0.12.0。独立 Chrome 以虚拟麦克风播放系统合成的普通话，用合成视频流共享虚构文件列表。语音由本机 faster-whisper tiny 识别，截图和口令后的文字经 DSH 交给真实 DeepSeek Flash。两次问答在同一轮共享中完成，定位另起一轮。

| 说出的问题或目标 | 浏览器中观察到的结果 | 从播放到显示 |
| --- | --- | ---: |
| 请问，第一行的文件名是什么？ | 说话期间交换前两行，读出“设计规范.pdf” | 5.685 秒 |
| 再问同一个问题 | 恢复原顺序，旧答案自动清除，读出“年度规划.pdf” | 5.661 秒 |
| 帮我找右上角的新建按钮 | 侧栏标记映射到原图 (1820, 124)，在按钮内，没有点击 | 5.894 秒 |

两条问答各用一次模型调用，定位和独立复核合用两次。表中耗时包含播放、停顿、本机识别、等待画面稳定、模型请求和界面更新。测试从原始 1920 × 1080 图片的蓝色像素独立量出“新建”按钮横向范围 [1781, 1876)、纵向范围 [105, 147)。前两张截图拍于追加语音段数显示之前。

### 中断与边界

- [浏览器测试](../tests/dsh-voice-ui.mjs)延迟返回第一次转写，在同一条音轨播放第二句话。第二句话检测到时，第一条请求的取消信号已触发，后来返回的文字未显示。说“停止对话”、按 Esc 或折叠侧栏，音频与视频轨道都结束。再次进入需要重新授权。没有“请问”等前缀的问题只在本机处理。
- [状态测试](../tests/dsh-dialogue.test.mjs)使用可控的延迟响应检查插话、过期回答、标记移除、持续动画、超时、隐藏页面、录音上限和简繁体口令。第六段结束即关闭麦克风。最后一次请求可在 60 秒内完成，期间仍监测画面变化。
- 实测仅涵盖这组虚构画面和合成语音。没有测试真实麦克风、嘈杂环境或其他网站。语音活动检测依赖音量，噪声可能打断回答，错误转写也可能触发上传。画面检测使用缩略图，细小变化可能漏掉。此模式只返回文字或标记，不朗读、不点击。每个问题单独看当时的截图。

### 复现

先按下方 v0.11 的步骤准备测试环境、安装包和 .local/question11.wav。测试自行启动本机语音服务。以下命令使用 macOS 的 Tingting 和 ffmpeg，生成的音频仅保存在 .local 下。

```sh
say -v Tingting -r 165 -o .local/dialog12.aiff '请问，第一行的文件名是什么？'
say -v Tingting -r 165 -o .local/stop12.aiff '停止对话。'
say -v Tingting -r 155 -o .local/point12.aiff '帮我找右上角的新建按钮。'
for sample in dialog12 stop12 point12; do
  ffmpeg -v error -i ".local/$sample.aiff" -ar 16000 -ac 1 -c:a pcm_s16le ".local/$sample.wav"
done
node --test tests/dsh-*.test.mjs
node tests/dsh-smoke.mjs --packed --ui --dialogue
```

已配置 DEEPSEEK_API_KEY 且接受计费时，可用以下两条命令分别验证换行问答和语音定位。各自正常最多两次模型调用。测试没有使用真实麦克风或桌面。

```sh
node tests/dsh-smoke.mjs --packed --ui --dialogue --live --preview
node tests/dsh-smoke.mjs --packed --ui --dialogue --live --point --preview
```

## v0.11 本地中文语音和单帧中断 · 2026 年 12 月 16 日

[本机配置和操作](../plugins/dsh-skydivekit/README.md#本地中文语音--v011) · [真实回答截图](results/dsh-voice.png) · [浏览器测试](../tests/dsh-voice-ui.mjs) · [取消测试](../tests/dsh-voice.test.mjs) · [语音服务测试](../tests/dsh-voice-service.py)

在 macOS 临时 DSH Web 0.2.2-rc.5 安装 v0.11.0。独立 Chrome 打开虚构文件列表，使用 Web Audio 将测试 WAV 送入虚拟麦克风。录音、停顿检测、音频解码和本机识别均运行实际代码。识别服务使用 faster-whisper 1.2.1、缓存的多语言 tiny 模型和 CPU int8。未打开电脑的物理麦克风。

| 阶段 | 观察结果 |
| --- | --- |
| 本机听写 | 从点击语音输入到回填“第一行的文件名是什么”共 3.872 秒，包括播放、等候停顿和转写 |
| 发送前 | 音轨已结束，文字可编辑，尚未显示模型结果 |
| 手动确认 | 测试脚本代点“发送这一帧并提问”，一次 DeepSeek Flash 调用返回“年度规划.pdf”，没有定位标记 |
| 撤销 | 拒绝授权、授权迟到、Esc、收起侧栏均未遗留活动音轨。取消后返回的模拟转写没有覆盖新问题 |
| 并发 | 使用延迟的模拟模型流，分别发送两条提问，中断第一条后只有第二条返回答案。插件卸载会中断未完成的请求 |

这次只验证了一个合成普通话问题。未测试真实麦克风、口音、环境噪声、实时双向通话或服务商停止计费。单帧请求会尝试中断宿主调用，界面同时忽略旧结果。连续观察仍然使用原有的手动停止流程。旧版本的十条连续任务另跑了本地快速测试，10/10 通过。

### 复现语音测试

先按插件说明准备本机 Python 环境和缓存模型，确保 PATH、NODE_PATH 和 CHROME_PATH 能找到 DSH、Playwright 和 Chrome。测试自行启动和关闭临时语音服务，请让 17653 端口保持空闲。以下生成例子需要 macOS 的 Tingting 语音和 ffmpeg，其他平台可通过 SKYDIVEKIT_VOICE_WAV 提供同一句普通话的 16 kHz 单声道 WAV 文件。

```sh
mkdir -p .local
npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination .local
say -v Tingting -r 165 -o .local/question11.aiff '第一行的文件名是什么？'
ffmpeg -v error -i .local/question11.aiff -ar 16000 -ac 1 -c:a pcm_s16le .local/question11.wav
export SKYDIVEKIT_VOICE_PYTHON="$PWD/.local/voice-env/bin/python"
"$SKYDIVEKIT_VOICE_PYTHON" -B tests/dsh-voice-service.py -v
node --test tests/dsh-*.test.mjs
node tests/dsh-smoke.mjs --packed --ui --voice --preview
```

本机测试只验证转写与取消。已通过环境配置 DEEPSEEK_API_KEY 且接受一次可能计费的模型调用时，可用 `node tests/dsh-smoke.mjs --packed --ui --voice --live --preview` 验证真实回答，截图写入 .local/dsh-voice.png。

## v0.10 截图问答和中文连续任务 · 2026 年 12 月 16 日

[侧栏实测截图](results/dsh-read.png) · [逐条记录](results/dsh-journey-v1.json) · [测试页](../tests/fixtures/journey.html) · [离线评分器](../tests/journey-score.mjs)

在 macOS 临时 DSH Web 0.2.2-rc.5 中安装 v0.10.0。独立 Chrome 打开虚构的青屿行程，分三屏，每屏 800 × 480。第 0 秒发出第一条文字指令，之后每 6 秒一条。第十条在第 54 秒发出，第 54.512 秒完成核对。一次实测通过 **10/10**，其中视觉任务 4/4，本地动作 6/6。

| 指令 | 实际观察 | 模型调用 | 核对耗时 |
| --- | --- | ---: | ---: |
| 读集合时间 | 07:35 | 1 | 794 ms |
| 下翻一页 | 滚动到 480 px | 0 | 43 ms |
| 读南线发车时间 | 09:40 | 1 | 859 ms |
| 定位南线的详情按钮 | (658, 328) 落在目标内，未点击 | 2 | 895 ms |
| 下翻一页 | 滚动到 960 px | 0 | 69 ms |
| 填写昵称 | 松子 | 0 | 185 ms |
| 选择路线 | 南线 | 0 | 177 ms |
| 开启提醒 | 已勾选 | 0 | 209 ms |
| 上翻一页 | 回到 480 px，三项填写仍保留 | 0 | 53 ms |
| 读北线发车时间 | 08:15 | 1 | 512 ms |

**如何分工**　[测试驱动](../tests/dsh-journey.mjs)只向真实 DSH 命令传递当前截图和单条问题或目标。三次读屏各调一次 DeepSeek Flash，定位分点和边界框两次，合计五次。计数来自插件调用模型流的次数，无法推算实际账单。翻页由测试驱动执行，填写复用仓库中的插件表单匹配和执行代码，评分器另按元素 ID 检查滚动、字段值和按钮位置。只有测试页自动执行预设动作。共享桌面只读。没有语音、自由规划或真实网站操作，这一次的命中率不能外推到其他页面。

**怎样评分**　参考 OpenSky 的[按时间发出任务](https://github.com/saadkamal/opensky/blob/7e24815f08979522b14fea97a8ed7416a9dda0b1/demo/run.cjs)和[事后评分](https://github.com/saadkamal/opensky/blob/7e24815f08979522b14fea97a8ed7416a9dda0b1/demo/report.cjs)，这里使用自己的[中文指令表](../tests/journey-cues.mjs)。从计划时刻计到命令返回，再截帧并回读页面。记录里的 events 是驱动发出的动作。评分器核对动作序列和浏览器实际状态，按右、下边界不含的规则判定坐标。超出六秒的结果丢弃且计失败，缺失或乱序的记录拒绝评分。分位数按成功项的最近秩计算。视觉核对 P50 / P95 为 794 / 895 ms，本地核对为 69 / 209 ms。样本量较小，P95 即各组最大值。

**单独验证侧栏**　另用一次模型调用，经过侧栏按钮发送虚构文件列表的单帧截图，准确读出第一项“年度规划.pdf”。没有生成定位标记，编辑问题后清除旧答案。此项独立于上表。

### 重跑

仓库根目录只需 Node.js 就能对已提交的记录重新评分，不会调用模型。

```sh
node tests/journey-score.mjs docs/results/dsh-journey-v1.json
node --test tests/dsh-*.test.mjs
```

新跑一轮需本机可用的 dsh、Playwright 和 Chrome。按[插件说明](../plugins/dsh-skydivekit/README.md)配置好路径。以下快速测试用可见 DOM 代替模型，不等待定时节拍。

```sh
mkdir -p .local
npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination .local
node tests/dsh-smoke.mjs --packed --journey --quick
node tests/journey-score.mjs .local/journey-dom-quick.json
```

仅在环境中已设置 DEEPSEEK_API_KEY 且接受计费时运行以下命令。第一项最多五次调用，第二项一次。新记录保存在 .local 下，不自动覆盖仓库中的样本。

```sh
node tests/dsh-smoke.mjs --packed --journey --live
node tests/journey-score.mjs .local/journey-deepseek-flash.json
node tests/dsh-smoke.mjs --packed --ui --read --live --preview
```

## v0.9 跨字段表单填写 · 2026 年 12 月 16 日

[操作说明](../plugins/dsh-skydivekit/README.md#表单填写--v09) · [匹配结果](results/dsh-form-0.png) · [滚动前](results/dsh-form-3.png) · [最终核对](results/dsh-form-done.png)

在 macOS 的临时 DSH Web 0.2.2-rc.5 环境安装 v0.9.0。测试使用独立的离线 Chrome 和[仓库里的观鸟报名表](../tests/fixtures/form.html)，该表单未打进插件。脚本向侧栏输入六对字段和内容，输入顺序与页面顺序不同。DeepSeek Flash 通过一次请求匹配全部字段。Playwright 在 DSH 侧栏分七次确认，其中一次用于滚动。

| 输入的字段名 | 浏览器中的字段 | 回读结果 |
| --- | --- | --- |
| 集合时间 | 出发时段 | 清晨 |
| 成员昵称 | 队员代号 | 松子 |
| 如何到达 | 交通方式 | 集体大巴，原选项已取消 |
| 备注 | 补充说明 | 偏好林间路线 |
| 需要借望远镜 | 借用望远镜 | 已勾选 |
| 查看装备提醒 | 装备提示 | 已打开原生提示弹层 |

**数据与动作范围**　插件仅将首屏截图、请求中的字段名和从表单读取的字段摘要用于匹配。摘要包含首屏以外的字段与可选项。模型只能返回字段编号，输入值由插件从原要求取出。每次确认前重读画面和控件，执行后核对值、表单约束和其他字段。DSH 记录仍可能保留用户输入和截图。请使用无隐私的虚构数据。

**独立验证**　[浏览器检查脚本](../tests/dsh-form-probe.mjs)另行使用 Playwright 按标签回读上述六个控件，检查滚动位置和提示内容，确认提交按钮点击及表单提交事件均为零。它还验证了被替换的输入框和含密码框的页面会被拒绝。[单元测试](../tests/dsh-form.test.mjs)检查字段映射冲突、模型返回额外内容、无效选项、漏填必填字段、误改相邻字段和重复确认。[界面测试](../tests/dsh-ui.mjs)覆盖无效选项和 Esc 停止。

**限制**　仅适用于单个静态原生表单，最多六项。按钮仅允许打开原生 popover，不提交、不持久保存。真实接口只测试了上述一份表单，不能推算其他网站的成功率。内置报名表另用本地匹配验证。

按[开发验证](../plugins/dsh-skydivekit/README.md#开发验证)准备环境后，运行 `node tests/dsh-form-probe.mjs` 和 `node tests/dsh-smoke.mjs --packed --ui --form`。后者加 `--live --preview` 时使用近义字段名，发送一次计费请求并保存截图。

## v0.8 从可访问性树识别控件 · 2026 年 12 月 16 日

[启用与复现](../plugins/dsh-skydivekit/README.md#控件识别--v08) · [表格](results/dsh-ax-table.png) · [展开前](results/dsh-ax-before.png) · [展开后](results/dsh-ax-after.png) · [最终状态](results/dsh-ax-done.png)

在 macOS、DSH Web 0.2.2-rc.5 临时配置中安装 v0.8.0。Playwright 启动独立的离线 Chrome，侧栏显示其 800 × 480 视口。测试脚本逐步代替用户确认。以下三种文档复用[同一套控件读取与核对逻辑](../plugins/dsh-skydivekit/accessibility.js)。

| 页面与调用方式 | 目标 | 实测结果 |
| --- | --- | --- |
| 表格，DeepSeek Flash | 深海声学 | 3 个可用复选框都叫“提醒”。选择第二行 c2，另两行保持原状态，禁用行没有编号 |
| 折叠卡片，DeepSeek Flash | 能教我听声音识别鸟类的活动 | 选择右侧“鸟鸣辨识”的 c2，展开后重新取图并选中新增的 c3。两次独立定位均落在选中控件内 |
| [单独提供的列表 HTML](../tests/fixtures/options.html)，本地运行 | 取消勾选森林徒步 | 识别出两个可操作的选项，点击右侧的复选框。被遮挡的“山顶日出”不可选。该页面未打入插件包，未发送给模型 |

**模型与宿主分工**　Chrome 可访问性树提供角色、名称、状态和所属行或分组。插件从对应的 DOM 元素计算位置，在中心和四边采样，排除无法命中的控件。模型结合当前截图与编号列表选择一项。名称或上下文能唯一匹配时，浏览器只允许这一项。描述没有直接命中文字时，第二次请求只带图和定位问题。定位结果用于核对，实际点击始终使用浏览器重新确认的控件中心。

**失败检查**　[界面测试](../tests/dsh-ui.mjs)还验证了重名时停止、目标已经勾选时不重复操作。[单元测试](../tests/dsh-accessibility.test.mjs)用模拟页面状态验证了视觉与控件选择不一致、截图相同但底层节点被替换、相邻控件意外改变及重复确认。每次展开后只允许继续操作同组的复选框。

**范围**　每次真实模型运行最多两次确认、四次调用。两份内置页面各跑了一轮真实接口。样本不足以推断其他站点的成功率。当前只支持视口内有名称的原生复选框和一层展开控件。遮挡检查不能覆盖所有绘制效果。关闭后不保存页面改动。启动时提供的 HTML 应仅包含可分享的测试内容。

按[开发验证](../plugins/dsh-skydivekit/README.md#开发验证)准备环境并打包后执行 `node tests/dsh-smoke.mjs --packed --ui --options`。追加 `--live --preview` 会自动确认两份内置页面的真实模型建议，最多六次计费调用，并在本机保存截图。

## v0.7 自然语言网页任务与纠错 · 2026 年 12 月 16 日

[启用和操作方法](../plugins/dsh-skydivekit/README.md#网页任务--v07) · [发现书名不符](results/dsh-correct-3.png) · [返回后重新选择](results/dsh-correct-4.png) · [最终书架](results/dsh-correct-done.png)

在 macOS 的临时 DSH Web 0.2.2-rc.5 配置里安装 v0.7.0，通过 Playwright 和两个独立的无头 Chrome 实例操作侧栏和资料库。资料库仅有两个主题、四本虚构图书。输入文本和页面截图经 DSH 交给 DeepSeek Flash，测试脚本代替用户逐步确认。

**真实接口用例**使用“帮我把那本讲野外记录与测量方法的书收藏到书架”。描述取自馆藏简介，未提供书名。模型首次调用将描述匹配到《潮汐观测手册》及加入书架的意图。随后每次规划只传入已识别的目标、当前截图及必要的纠错提示。插件从浏览器独立读取实际书名、表单值和页面状态。

| 已确认动作 | 实测结果 |
| --- | --- |
| 1–2 输入“潮汐”并搜索 | 出现两条结果，目标在第一行 |
| 3 打开第一行详情 | 测试故意响应了《潮汐图谱》的详情，插件发现书名不符，禁止加入书架 |
| 4 返回结果 | 模型定位了返回按钮，重新看到两条结果 |
| 5–6 重新打开目标并向下滚动 | 详情书名正确，加入书架按钮进入视口 |
| 7 加入书架 | 书架页显示《潮汐观测手册》，任务结束 |

**本地演练**另行验证了“搜索星空”通过热门检索一步完成，“请帮我查看《星空摄影入门》的详情”两步即停。这两条使用本地规则，没有调用模型。[回归用例](../tests/dsh-browser.test.mjs)还检查重复错跳、语义变化但截图相同、将只读目标误解为收藏、过期和并发确认。错跳由测试主动注入，只有同主题的错误详情允许一次返回。所有恢复动作仍需确认。其他错误会终止，不会自动重放写入。

[任务规则](../plugins/dsh-skydivekit/goals.js)根据目标和当前页面限制可用动作。精确匹配书名、检索结果和书架内容后才判定相应任务完成。模型仍可能误解自然语言，请核对侧栏中的目标。此记录仅描述一次受控的模型演练，不能推断开放网站的成功率。

按[开发验证](../plugins/dsh-skydivekit/README.md#开发验证)安装依赖并打包后，运行 `node tests/dsh-smoke.mjs --packed --ui --browser` 核对正常路径，加 `--divert` 注入一次错跳。再加 `--live --preview` 才会在最后一轮发送真实模型请求并保存截图。每轮最多七次确认、十五次模型调用。

## v0.6 独立浏览器 · 2026 年 12 月 16 日

[启用方法](../plugins/dsh-skydivekit/README.md#网页任务--v06) · [选择同名按钮](results/dsh-web-2.png) · [滚动前](results/dsh-web-3.png) · [滚动后](results/dsh-web-4.png) · [最终书架](results/dsh-web-done.png)

在 macOS、DSH Web 0.2.2-rc.5 和临时配置中安装 v0.6.0。Playwright 1.60.0 启动两个独立的无头 Chrome。第一个操作 DSH 侧栏，第二个运行插件的[资料库](../plugins/dsh-skydivekit/library.js)，视口为 800 × 480。资料库的四个文档由 Playwright 在内存中响应，不读取真实账号或系统桌面。

一次真实 DeepSeek Flash 演练完成了全部五步。每步都给模型当前截图和同一个任务。模型选择动作，插件只接受预期顺序，输入值、滚动距离和允许命中的控件均由宿主固定。输入和点击还会分别核对控件边界。测试脚本代替用户逐步点击确认，无自动重试。

| 步骤 | 模型建议 | 确认后的核对 |
| --- | --- | --- |
| 1 | 在关键词框输入 | 聚焦正确，输入框值为“潮汐” |
| 2 | 点击搜索 | 提交表单，结果页包含《潮汐图谱》 |
| 3 | 点击第二行的“查看详情” | 打开目标详情，加入书架按钮仍在视口下方 |
| 4 | 向下滚动 | 滚动位置改变，按钮完整进入视口 |
| 5 | 点击加入书架 | 书架页出现书名和成功状态，关闭浏览器 |

[执行端](../plugins/dsh-skydivekit/web.js)对每一步签发一次性确认，派发前重新截图，检查页面状态和实际命中的元素。页面变化、建议过期、动作不符或结果异常会终止本轮。单轮三分钟内最多五次规划、九次模型调用。停止不会撤销已经发出的请求。截图可能进入 DSH 会话记录。书架页是固定内容，成功跳转仅证明在这一组受控网页中完成了流程，无法证明跨站泛化能力或持久保存。

按[开发验证](../plugins/dsh-skydivekit/README.md#开发验证)打包后运行 `node tests/dsh-smoke.mjs --packed --ui --browser`。本地回归检查 Esc、逐步确认、六个不同页面状态和无屏幕采集请求。实测后为[界面测试](../tests/dsh-ui.mjs)补充了独立的截图像素检查，核对蓝色按钮数量、第二行标记与最终书架的绿色文字。加 `--live --preview` 可用真实模型复现并保存截图。另见[过期、并发、停止和模型格式测试](../tests/dsh-browser.test.mjs)。

## v0.5 多步归档 · 2026 年 12 月 16 日

[使用说明](../plugins/dsh-skydivekit/README.md#多步归档--v05) · [第一步](results/dsh-step-1.png) · [第二步](results/dsh-step-2.png) · [完成状态](results/dsh-complete.png)

在 macOS 的临时 DSH Web 0.2.2-rc.5 配置中安装 v0.5.0 包，用无头 Chrome 输入“归档两封邮件”。DeepSeek Flash 从允许的标题中选择目标并在 800 × 360 模拟图中定位按钮。Playwright 代替用户分两次点“确认本步”。第一步通过验证后才发送更新后的图片，第二步只允许选择剩下的邮件。

| 步骤 | 模型选择 | 界面标记中心（画布像素，四舍五入） | 浏览器独立检查 |
| --- | --- | --- | --- |
| 1 | 产品周报 | (680, 152) | 收到一次点击，只有周报变为已归档 |
| 2 | 设计评审 | (682, 280) | 累计两次点击，两封已归档，确认按钮消失 |

[浏览器测试](../tests/dsh-ui.mjs)另行统计画布事件、采样两个按钮的颜色并检查面板状态。本地演练时故意拦下第二次点击，第一封保持已归档，插件暂停且没有自动补点。手动重新规划并再次确认后，只归档剩下的一封。测试还覆盖拒绝无效指令、指定顺序、交换行、按 Esc 和用完规划次数。[单元测试](../tests/dsh-archive.test.mjs)另行检查重复建议、迟到响应和确认过期等情况。

每轮最多规划三次，每次最多调用模型两次。暂停会撤销当前建议，已发起的规划仍计入上限。关闭面板不保存进度。参考了 OpenSky [每步取图和限制调用次数](https://github.com/saadkamal/opensky/blob/4bed6b40cbf648816212bfc828b3fadd8fa1e202/app/chat-completions.js)的做法。这里的任务只支持预设的两封模拟邮件和有限的归档指令，插件知道按钮边界。此次没有采集真实桌面、访问邮箱或发送系统输入，单次演练无法衡量通用桌面操作成功率。

按[开发验证](../plugins/dsh-skydivekit/README.md#开发验证)准备环境并打包后，运行 `node tests/dsh-smoke.mjs --packed --ui --archive`。加 `--live --preview` 会在最后一轮通过 DSH 调用真实模型并将截图写到本机 `.local`。该轮测试不重试，两步合计最多四次计费调用。

## v0.4 模拟点击 · 2026 年 12 月 16 日

[使用说明](../plugins/dsh-skydivekit/README.md#模拟点击--v04) · [确认前截图](results/dsh-review.png) · [点击后截图](results/dsh-verified.png)

环境为 macOS、DSH Web 0.2.2-rc.5、独立临时配置和无头 Chrome。使用插件绘制的 800 × 360 收件箱，两封邮件都有“归档”按钮。真实模型只接收模拟图和指定邮件的名称及定位指令。测试脚本代替用户在插件内点确认。没有系统输入、真实邮箱操作或共享窗口采集。

| 任务 | DeepSeek Flash 建议 | 期望范围（右、下边界不含） | 浏览器实际结果 |
| --- | --- | --- | --- |
| 产品周报在第一行 | (681, 151) | x 608–752，y 122–186 | 一次点击，只有第一行变为已归档 |
| 产品周报在第二行 | (683, 270) | x 608–752，y 246–310 | 一次点击，只有第二行变为已归档 |

以上是开发时的第一轮结果。增加渲染回读校验后，用 v0.4.0 安装包重新调用 DeepSeek，同样的两种行序分别得到 (680, 154) 和 (681, 280)，两次均通过点击和结果验证。两轮只覆盖两个不同的合成布局，不能推算真实桌面的成功率。模拟应用知道目标的边界，可拒绝指向另一行的建议。真实应用未必能提供这些信息。

### 验证方法

- **派发前**核对模型返回格式、图像尺寸和指定控件的边界。将确认绑定到这张图片、目标和 30 秒有效期。执行前比较完整截图，再用浏览器命中测试检查是否有遮挡。只有模拟画布能接收这次事件。
- **派发后**从模拟应用读取操作次数、归档列表和顺序。比较当前图像与该画布刚完成渲染时保存的图像，并核对两个按钮的颜色。浏览器测试另行计数并从画布采样，避免只根据成功提示评分。对同一渲染器内部的系统性绘图错误，这些检查不能提供完整保证。
- **失败用例**包括错误行、过期、重复确认、取消后旧响应到达、交换后换回、目标改变、单像素变化、遮挡、点击被吞掉和点击后画面损坏。失败后不自动重试。测试还覆盖了第二次归档时保留前一次的状态。
- 参考 OpenSky [滚动检查](https://github.com/saadkamal/opensky/blob/4bed6b40cbf648816212bfc828b3fadd8fa1e202/scripts/check-scroll.js)对比动作前后的实际状态、[演示评分](https://github.com/saadkamal/opensky/blob/4bed6b40cbf648816212bfc828b3fadd8fa1e202/test/demo.test.js)注入错误动作和[桌面演示](https://github.com/saadkamal/opensky/blob/4bed6b40cbf648816212bfc828b3fadd8fa1e202/test/desktop-demo.test.js)独立检查最终结果的做法。模拟收件箱和确认逻辑由本项目实现。

在仓库根目录按[插件说明](../plugins/dsh-skydivekit/README.md#开发验证)打包。运行 `node tests/dsh-smoke.mjs --packed --ui --lab` 以预设坐标检查完整流程。加 `--live` 会通过 DSH 发送两张模拟图，最多四次计费调用。另加 `--preview` 可将第一种布局的确认前后截图写到被忽略的 `.local` 目录。

## v0.3 连续观察 · 2026 年 12 月 16 日

在 macOS 上的临时 DSH Web 0.2.2-rc.5 配置里，通过 Chrome 侧栏运行。测试用仓库的[按钮图片](../src-tauri/tests/fixtures/ocr.png)合成 800 × 200 视频，目标始终是 SKYDIVE 按钮。使用真实 DeepSeek Flash，未采集用户桌面或执行系统输入。

| 画面 | 累计发送帧数 | 观察结果 |
| --- | ---: | --- |
| SKYDIVE 在左侧 | 1 | 标记 (210, 99)，位于按钮内 |
| 首次返回后保持静止 3.6 秒 | 1 | 没有重复发送 |
| 交换两个按钮的位置 | 2 | 旧标记消失，新标记 (610, 100) 命中右侧按钮 |
| 只剩 CANCEL | 3 | 不再标记，等待变化 |
| 手动停止 | 3 | 视频轨道已结束 |

![连续观察首次命中](results/dsh-observe.png)

这是一次简单场景的功能验证。发送帧数按提交给 DSH 的图片计，每帧最多两次模型调用。测试没有覆盖任意应用窗口或密集小图标的连续跟踪，也没有解决 v0.2 记录的小目标漏检。

### 变化检测与测试边界

- 每 250 毫秒在本机横向或纵向最长 640 像素的缩略图上做比较。任一 RGB 通道相差至少 24 视为像素变化。8 × 8 区块中至少 5 个像素变化，或全图变化达到约 0.1%（至少 5 个像素），即更新画面版本。分辨率变化也会使旧结果失效。
- 画面稳定 500 毫秒后才编码整帧 PNG。两次发送至少相隔 3 秒，单轮最多 60 秒和 6 帧。等待回复期间持续检查变化，回复到达时额外检查一次。不会把旧画面排队发送。低对比度、短于采样周期的变化可能漏检，光标闪烁和动画也可能干扰检测。
- [调度器测试](../tests/dsh-observer.test.mjs)使用模拟时钟。静止一分钟的 240 次采样仅提交一次，突发变化只处理最新稳定画面。覆盖画面变回原状、响应落在采样间隔、停止后迟到、模型报错和预算耗尽。此测试无需密钥。
- 方案参考 [OpenSky 实时会话](https://github.com/saadkamal/opensky/blob/4bed6b40cbf648816212bfc828b3fadd8fa1e202/app/realtime.js)限制上传并淘汰过时处理的思路，以及 [Screenpipe 事件采集](https://github.com/screenpipe/screenpipe/blob/b1ba2002f07fcb30e3abf1906f3309573f1ea98d/crates/screenpipe-engine/src/event_driven_capture.rs)的变化检测与限频。这里使用浏览器视频采样和 DSH 命令通道，阈值为本项目初始设置。
- 复现步骤见[插件文档](../plugins/dsh-skydivekit/README.md#开发验证)。`node tests/dsh-smoke.mjs --ui --watch` 验证授权与退出，不调用模型。增加 `--live` 会向 DeepSeek 自动发送合成关键帧，可能计费。再加 `--preview` 会将首次命中保存到已忽略的 `.local/dsh-observe.png`。

## v0.2 右侧栏 · 2026 年 12 月 16 日

在 macOS 上使用 DSH Web 0.2.2-rc.5、独立临时配置和无头 Chrome。右侧栏走宿主的命令通道，复用 `/skydive`。测试没有接触用户桌面。

- **原生标签页共享**使用同一浏览器中新建的随机命名纯色页面。确认视频轨道类型为 browser，截帧颜色与源页面一致，截帧后轨道已停止。没有实测 macOS 其他应用的原生窗口选择或 Electron 桌面端。
- **交互检查**使用合成画布视频流替代选择器。拒绝授权、误选整屏、取消后才授权、收起侧栏和系统停止共享均能退出。核对了截帧后不再播放、空目标不能发送、丢弃会清除截图。
- **模型检查**用 1920 × 1080 的[合成图](../src-tauri/tests/fixtures/dense/24.png)生成视频。经侧栏截帧并点击发送，真实 DSH 宿主向 DeepSeek Flash 请求定位。前置单例测试中，复选框因核对不一致或范围不适合而停止。以下是随后完整一轮，保留了所有失败结果。

| 24 px 用例 | 侧栏结果 |
| --- | --- |
| 设计规范复选框 | (357, 309) 命中 |
| 访谈提纲下载 | (1790, 596) 命中 |
| 设计规范备份收藏 | 核对不一致或范围不合适，漏检 |
| 项目周报更多 | (1833, 945) 命中 |
| 不存在的文件 | 首轮停止 |
| 不存在的垃圾桶 | 第二次检查未确认目标，停止 |

本轮可见目标 **3/4**，缺失目标正确停止 **2/2**。三个标记的渲染中心与截图点位按比例换算后的误差均小于 1 CSS 像素，修改目标后旧标记消失。评分脚本对漏检返回非零退出码。样本不足以估算日常使用的准确率，两次检查也可能同时出错。

![在右侧栏核对冻结截图中的复选框](results/dsh-panel.png)

参见[插件复现步骤](../plugins/dsh-skydivekit/README.md#开发验证)。`node tests/dsh-smoke.mjs --ui --live` 会对合成图发起最多十二次计费模型调用。增加 `--preview` 将首次命中的面板截图保存到已忽略的 `.local/dsh-panel.png`。

## v0.1 命令模式 · 2026 年 12 月 16 日

[使用说明](../plugins/dsh-skydivekit/README.md) · [合成截图](../src-tauri/tests/fixtures/dense/24.png) · [原图评分范围](../src-tauri/tests/fixtures/dense/cases.json) · [逐项记录](results/dsh-skydivekit.json)

macOS，DeepSeek Harness 0.2.2-rc.5，Node 24.21.0。将 `dsh-skydivekit@0.1.0` 的本地 tgz 安装进临时 Web 配置。测试通过宿主的命令注册表、图片附件服务和 `deepseek-official` 路由调用 `deepseek-flash`。会话日志使用内存替身。未接入常用 profile，未自动化浏览器输入框，未操作真实桌面。

| 24 px 用例 | 结果 | 命令耗时（毫秒） |
| --- | --- | ---: |
| 设计规范复选框 | (354, 305) 命中 | 2511 |
| 访谈提纲下载 | (1786, 598) 命中 | 1348 |
| 设计规范备份收藏 | (1738, 825) 命中 | 1894 |
| 项目周报更多 | (1835, 942) 命中 | 1626 |
| 不存在的文件 | 首轮停止 | 737 |
| 年度规划旁不存在的垃圾桶 | 首轮停止 | 504 |

每个用例运行一次，耗时从调用 `ctx.commands.execute` 到返回结果，包含图片准入和一至两次推理。四个可见目标都通过两次检查，建议点位于 Playwright 测得的按钮范围。两个负例在首次查询时停止。模型异常与解析错误不会计为正确停止。

[上一轮](deepseek-grounding.md)在同图同任务中曾把“更多”当成垃圾桶。这一轮未复现。两轮更换了接口、提示词和调用流程，且本轮两个负例均未进入第二次核对，无法据此确定二次核对的收益。两次同模型调用仍可能一致地选错目标。离线测试单独验证了第一次给出错误点、第二次拒绝时不输出坐标的逻辑。

## 复现

按[插件文档](../plugins/dsh-skydivekit/README.md)从仓库根目录生成安装包。以下首条命令离线回放并测试异常路径，第二条在临时 DSH Web 宿主中检查安装和命令。第三条需要在本地安全配置 DEEPSEEK_API_KEY，会向 DeepSeek 发送合成图和任务，最多十二次模型调用，可能计费。

```sh
node --test tests/dsh-skydivekit.test.mjs
node tests/dsh-smoke.mjs --packed
node tests/dsh-smoke.mjs --packed --live-dense
```
