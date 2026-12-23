# SkydiveKit · DeepSeek Harness 插件

## 桌面语音 · v0.54.0

本版修复长任务中第二次遇到按钮移动就停止的问题：动作成功后，后续未发送的点击可以各自重新看图定位一次；同一步持续变化或输入结果不明时仍停止。同名控件会附带明确的左右、上下位置提示，减少只按名称选择的误点。[本机点击实测与限制](../../docs/mac-click-accuracy.md)。

在 Apple 芯片 Mac 上使用带内置 Python 的 DeepSeek Harness（安装到“应用程序”）。在 DSH 插件市场搜索 **SkydiveKit**，安装后从左侧打开插件，点 **启动**。首次启动会从 GitHub 和 PyPI 下载 Electron、Python、本地语音模型和识别组件（约 300 MB），可取消后重试。无需另装桌面运行时。桌面程序内容相同的插件更新会复用同一份运行时。首次升级到 0.51 系列会建立新的共享目录，已有版本目录保留。

下载时会显示已接收的 MB 和百分比（服务器未提供总大小时只显示 MB）。可随时点“取消启动”，再点“启动”重试。已完整下载并通过校验的组件会复用，未下载完的文件会重新下载。取消后的安装退出前，新任务会显示“等待上次安装退出”。

网络中断、服务器不可用、磁盘空间不足和文件校验失败会显示对应原因。准备超过 45 分钟会自动停止，可排除问题后重试。

请在 DSH 中配置 DeepSeek 官方连接，按 macOS 提示允许麦克风、屏幕录制和辅助功能。看到“正在聆听”后直接说“向下滚动”。同一个按钮变为 **停止**。语音在本机转写，复杂指令使用 DSH 的 DeepSeek Flash，文字和画面会交给模型，提交的截图会保留在本机 DSH 附件库。也可按[桌面说明](https://github.com/weishuyue/SkydiveKit/blob/main/desktop/README.md#直连-deepseek-官方-api)在 macOS 钥匙串配置官方密钥。此时桌面语音不经过 DSH 的模型连接和附件库，普通聊天配置不变。

**偏好设置**　启动前选择“每次确认”或“无需确认”。后者会直接执行发送、删除和付款等明确指令。可以更换浮动栏图标，或选择不超过 256 KB 的 PNG 或 JPEG。

**运行检查**　主页可检查系统、DSH 安装、桌面程序和本机语音组件，不会录音、截屏或调用模型。组件存在不代表模型连接或系统权限已通过验证，后两项仍需启动时确认。

**历史对话**　可按“全部 / 今天 / 最近七天”筛选，多关键词以空格分隔，同时匹配指令和回答。支持展开长回复、复制整轮对话，以及导出当前筛选结果到本机文本文件。列表每次显示 20 轮，可点“显示更多”，导出仍包含全部筛选结果。最近 100 轮默认只在内存中保留，退出 DSH 后清除。选择“保存到本机”并确认后，已有和后续记录将以明文写入 `~/Library/Application Support/SkydiveKit Desktop/voice-history.json`。每轮对话记录本机标识、时间、指令（最多 1000 个字符）和回复（最多 3000 个字符），不保存音频或截图。

“关闭保存”会删除本机历史文件并保留本次内存记录。“清空历史”会清除全部记录，包括搜索结果之外的内容，保留保存偏好。这两项都需要确认。清空列表不会清除当前模型上下文或 DSH 附件。

**执行记录**　历史页可展开查看最近 100 次任务的总耗时、分阶段耗时、模型请求次数和成功返回的操作调用次数。记录区分正常结束、暂停、失败和用户打断，并显示停止阶段。转写、屏幕观察、请求等待、回复处理、准备与执行、等待页面分别累计。“准备与执行”包含操作确认等待，计时从开始处理指令算起，不包含全部讲话时长。正常结束不代表独立核验了任务结果。旧对话不会补造耗时数据。

执行记录默认只在内存中保留，和对话共用“保存到本机”“关闭保存”和“清空历史”。记录只保留指令、时间、分类及计数，不记录密钥、原始异常或截图。当前“导出结果”只导出对话文字，执行记录可在页面查看。

**持续目标**　数值进度持续增长时，保留原始目标继续执行。操作后画面未变化时，会等待并重新截图，最多额外观察 3.5 秒。模型明确报告页面仍在加载时，会间隔 2 秒继续观察，连续等待最多 5 次。等待本身不会重复点击或输入，用户打断会取消等待。明确阻碍、重复无进展和总轮次上限仍会暂停任务。完成判断仍依赖模型读屏，不能保证任意真实任务成功。

**纯语音浮动栏**　说出目标，例如“玩 2048，直到合成 512 方块”。点“暂停”停用音频和屏幕轨道，点“开始”恢复。点“关闭”或按 Esc 结束。目标执行可能连续调用 API 并产生费用。详见[持续目标、确认和暂停](https://github.com/weishuyue/SkydiveKit/blob/main/desktop/README.md#语音浮动栏和操作确认)。

双屏 Mac 上，让浮动栏和浏览器位于主屏，副屏打开文本编辑。试试“切换到第二个屏幕，然后切换到应用文本编辑，然后记住文档里的城市名，再切回原来的窗口，最后依次告诉我文档和网页里的城市名”。返回时会核验原窗口，浮动栏和共享画面也会切回来。两块屏幕的截图会先后发给模型，请提前收起敏感信息。

已打开的应用可以直接按名字切换并继续操作。比如“切换到应用文本编辑，然后全选当前文档内容”。从浏览器出发，也可以说“切换到应用文本编辑，然后记住文档里的城市名，再切回原来的窗口，最后依次告诉我文档和网页里的城市名”。没有指定换屏时，请把两个窗口放在同一屏幕上。

跨应用填写时，先把光标放在目标输入框，可以说“打开文本编辑，记住文档里的城市名，然后切回原来的窗口，把城市名输入当前文本框”。请核对待输入的文字和光标位置，再选择“仅允许一次”。Mac 确认框会说明能核对窗口、输入框还是选区。Chrome 可按常规方式启动。若确认框提示只能检查窗口，切换同一窗口内的输入框可能无法识别。输入中途停止时，已输入的部分会保留。

在 Mac 上需要跨应用往返时，可以说“打开文本编辑，读出文档里的城市名，然后切回原来的窗口”。请在同一条指令中明确说出“切回原来的窗口”。程序只在本次任务中保留当前屏幕上起始窗口的系统引用，返回后会核对窗口身份。返回窗口不会自动还原浏览器标签页，需要时可接着说“切换到第一个标签页”。

DeepSeek 思考和逐段回答时，浮动栏会显示停止按钮。可以直接开口改指令，例如“切换到标题包含城市计划杭州的窗口，然后全选当前文档内容”。新语音触发后，本地取消旧请求并丢弃未完成的回答。已经执行的动作不会自动撤销。遇到待确认操作时，说话只能撤回申请。

同一应用打开多个窗口时，请把“城市计划杭州”换成目标窗口标题中的一段连续文字。只在选定屏幕搜索辅助功能可读取且未最小化的窗口。匹配多个窗口时，请补充标题再试。搜索在本机完成，后续读屏仍会按所选连接发送画面。

启动和状态查询不会写入 DSH 聊天记录。直连时短暂断网、模型回复异常或目标变化会暂停当前指令，仍可继续说话。请先检查已完成的操作，插件不会重放上一步。麦克风断开、屏幕共享结束或密钥无效时，桌面语音会停止。侧栏会保留原因，排除问题后点同一个 **启动** 按钮重试。主动说“停止”会回到空闲页。

升级后如果仍然看到多个按钮，或启动时出现“请用 /skydive 定位”，请保存工作并按 ⌘Q 完全退出 DSH，再重新打开。首次使用需要辅助功能、屏幕录制和麦克风权限。请为 **DeepSeek Harness** 开启系统提示的权限。侧栏显示正在等待的权限，每项最多等待两分钟。点 **取消启动** 会结束本次请求，后来允许权限也不会自动开始监听。若 macOS 要求重启，请先保存工作并按 ⌘Q 退出 DSH，重新打开后再点启动。

双屏 Mac 上，单独说“切换到第二个屏幕”或“切回主屏”，可以换掉共享画面并保持语音会话。主屏编号为 1。换屏只移动浮动栏和采集范围，键盘仍操作前台应用。要使用副屏上已打开的“文本编辑”，可以说“切换到第二个屏幕，然后切换到应用文本编辑，然后全选当前文档内容”。也可将最后一句换成“告诉我当前文档里的城市名”。应用必须已经运行，目标窗口的中心需在指定屏幕上。窗口核验未通过时会暂停后续操作。确认窗口和选区后再继续。单独的换屏指令只在本机处理，后续复杂请求会将新屏幕画面发给模型。

在同一条指令中，可以让 DeepSeek 先读网页，再切到另一个应用继续操作。例如“切换到第二个标签页记住城市名，再打开文本编辑，全选文档，最后按顺序告诉我两个城市名。每次只执行一步。”请先打开测试文档。模型可以在当前任务的工具调用中带上简短的观察结果，后续步骤只发送最新截图。这个字段不会写入下一轮对话，但最终答复会进入会话上下文。

在 Mac 上可以说“上一个标签页”“下一个标签页”“切换到第二个标签页”或“最后一个标签页”。完整的中文单句在本机转成浏览器快捷键。按序号切换支持第一至第八个标签页。先让目标浏览器处于前台。

在 Mac 上说“请指出静音按钮”，浮层会用箭头指向按钮，不会点击。前台应用通过辅助功能提供唯一匹配的按钮时，本机即可定位。若本机找不到唯一匹配，浮动栏会将当前画面发给 DeepSeek 定位。单独说这句时，模型最多返回一个箭头，不能点击。显示前会复核窗口和目标区域，位置变化时会暂停。

说“切换到应用计算器”或输入 `switch to app Calculator`，可以按名称切到已运行的 Mac 应用。请使用完整应用名。单条切换命令在本机处理，找不到或重名时不会打开新进程。应用列表不会交给模型。

在 Mac 上说“下一个窗口”或“上一个窗口”切换当前应用的窗口。单独说这两句会在本机执行。“切换到当前应用的下一个窗口，然后告诉我城市名”这类复合请求会让 DeepSeek 切换后再查看新画面。需要应用有多个可切换的窗口并启用系统默认快捷键。

说“刚才屏幕有什么变化”可以比较说话期间的画面。检测到变化时按时间顺序发送最多四张截图给 DeepSeek，使用 DSH 配置时会保存为本机附件。比较时禁用桌面操作。默认仅比较当前这句话，模型不会看到上一轮的截图。

想回看开口前的变化，请先在浮动栏的 **设置 → 偏好设置** 开启 **回看开口前的画面**，再点麦克风。这个选项默认关闭。开启后，在等待你说话时，本机会在内存中保留最近约 3 秒内最多四张不同的画面。说“我开口前屏幕有什么变化”可以把这些画面按顺序交给 DeepSeek 比较。说话期间的画面不会混入这次比较。停止或打断会清除待用画面。使用 DSH 连接时，已发送的截图仍会保存在本机附件库。

可选安装[本地流式普通话识别](https://github.com/weishuyue/SkydiveKit/blob/main/desktop/README.md#本地流式普通话识别)。选择简体中文后，连接页会显示“已安装 X-ASR”。原有 Whisper 仍可使用。

可以说“打开计算器”或“向下滚动”。模型调用可能计费。点击、输入文字等操作需要单独确认。模型返回操作时会复查 Mac 前台窗口。切换窗口后若操作暂停，请重新说一次指令。说“停止”或按 Esc 可中断。确认时开口会撤销当前提议。

## 独立试用窗口 · v0.19

以下功能仅在实验模式展示。运行 `./scripts/try-skydive.command` 会使用隔离配置启动实验模式，也可在 DSH Web 测试环境中设置 `SKYDIVEKIT_LAB=1` 后启动。在实验模式的会话中选择 **右侧栏 → SkydiveKit → 通用操作 → 试用 Mac 窗口**。

插件只在点击试用后用本机 Swift 编译随包源码，打开专用 AppKit 窗口。无需设置环境变量、手工运行脚本或授权辅助功能。需要 macOS 及 Xcode 命令行工具。窗口和插件在同一台 Mac 上运行，结束会话后关闭并清理临时程序。

1. 试用窗口已预填三步任务。勾选本次授权，点击 **DeepSeek 规划**，使用当前 DSH 的 DeepSeek 配置，可能计费。逐步核对并确认，观察窗口内展开设置、输入“北京”、勾选预览。
2. 不调用模型时，把任务替换为 `点击 展开设置`，点 **本地解析** 再确认。之后可填入 `填写 标签名称=北京` 和 `点击 显示预览`。按 DSH 页面上的 Esc 或点“结束操作”退出。
3. 本入口仅操作自带试用窗口。访问指定外部应用、独立 Chrome 和本机语音服务仍按下文分别配置。试用时无需开启窗口共享。

## 截图定位

在 DSH Web 右侧栏选择窗口，找到目标控件。默认只在本机预览，不录音、不操作鼠标键盘。选择单帧定位，或另行授权自动发送关键帧。两种模式都会调用已配置的 DeepSeek 服务，可能计费。

## 可选的独立 Mac 开发环境

在仓库根目录运行 `./scripts/try-skydive.command` 或在 Finder 中双击这个文件。需要 DeepSeek Harness、Xcode 命令行工具和 Chrome。语音功能另需下文介绍的 faster-whisper 和已缓存的 tiny 模型。可以用 `SKYDIVEKIT_VOICE_PYTHON` 指定 Python。

1. 已配置 `DEEPSEEK_API_KEY` 时直接启动。否则在终端隐藏输入密钥，或直接回车只试用本地解析。启动器创建临时 DSH 环境，使用仓库内的插件源码，不修改日常 DSH 配置。
2. 默认浏览器打开后，选择 **右侧栏 → SkydiveKit → 通用操作 → 连接原生窗口**。若没有辅助功能权限，启动器会切到内置演示。已获授权时，保持独立测试窗口可见，避免浏览器挡住它。
3. 展开 **连续语音操作**，按下文试用。启动器四分钟后自动退出，或在终端按 Ctrl+C 提前退出。网页关闭后也可在终端退出。临时 DSH 环境会清理，浏览器可能保留本机访问地址，请勿转发。
4. 仅做自检可运行 `./scripts/try-skydive.command --check`。它会检查原生助手、测试控件、本地语音服务和 DSH Web，不打开浏览器或调用模型。

## 连续语音操作 · v0.18

启动下文的本机 `voice.py`，连接原生窗口或打开独立 Chrome。在 **通用操作 → 连续语音操作** 中确认发送范围并点击 **同意并开启连续语音**。建议戴耳机。

- 说“向下滚动”或“向上滚动”在本机生成建议。说“请帮我展开设置，填写标签名称为北京，然后勾选显示预览”会重新观察窗口并自动向 DeepSeek 请求规划。请先核对识别出的指令、控件和文字，每步必须点击确认。
- 检测到开口时立即撤销待确认建议并打断旧规划，已发出的动作无法撤回。说“暂停”继续聆听，直接说新目标即可改口。说“停止”或按 Esc 结束操作。识别可能出错，紧急停止请用侧栏的结束按钮或在 DSH 页面按 Esc。
- 单轮最长 60 秒，最多处理 6 段语音、3 个模型目标。仅本机转写音频。带“请帮我”的目标会连同操作记录、控件及浏览器逐步截图发给 DeepSeek，可能计费。原生模式不发送截图。请避开敏感信息和背景人声。结果只用本机中文语音播报简短提示，详细内容见侧栏。
- 关闭连续语音会打断当前任务并保留会话。普通“语音输入”仍只填写指令。

## macOS 原生控件 · v0.17

打开 **SkydiveKit → 通用操作 → 连接原生窗口**。原生模式使用 macOS 辅助功能接口（AX）。它与独立 Chrome 共用 DeepSeek 规划、单步确认、语音改口和停止逻辑。只需本机 DSH Web、插件和 Swift 助手。原生模式无需 Playwright、录屏或打开 Chrome 操作会话。

### 编译并尝试本机演示

安装 Xcode 命令行工具并按下方“安装与使用”加载插件。安装包提供 Swift 源码，请在仓库根目录执行以下命令。也可以将编译命令中的路径替换为解包后的 `package/mac-control.swift`。

```sh
mkdir -p .local
swiftc -O plugins/dsh-skydivekit/mac-control.swift -o .local/skydivekit-mac
export SKYDIVEKIT_MAC_HELPER="$PWD/.local/skydivekit-mac"
SKYDIVEKIT_MAC_DEMO=1 dsh web --host 127.0.0.1
```

本机演示只操作助手自己创建的 AppKit 控件，不需要辅助功能权限。打开原生会话后可以按以下方式试用。

1. 输入“点击展开设置，填写标签名称为青松，然后勾选显示预览。看到已填写并且已选中时就报告完成。”勾选授权，点击 **DeepSeek 规划**。核对每步高亮的控件和操作内容再确认。
2. 也可在新会话依次用 **本地解析** 尝试 `点击 展开设置`、`填写 标签名称=青松`、`点击 显示预览`。本地模式按唯一名称匹配，不调用模型。
3. 通过“打断并改口”撤销待执行建议。使用语音需要本机 voice.py。“刷新控件”重新读取列表。按 Esc、关闭侧栏或切到隐藏标签页会结束会话。

### 指定一个外部应用窗口（实验性）

外部应用路径需要[辅助功能授权](https://support.apple.com/zh-cn/guide/mac-help/mh43185/mac)。助手只检查权限，不会弹出授权请求或修改系统设置。可执行 `"$SKYDIVEKIT_MAC_HELPER" --check` 查看当前启动环境的权限。启动 DSH 的进程可能具有不同的权限。

先关闭演示服务。仅用可信应用中的无敏感数据测试窗口，替换下方应用标识和完整窗口标题。保持窗口可见，避免 DSH 遮住目标控件。请只在本机运行 DSH，勿将访问令牌或操作会话共享给他人。

```sh
unset SKYDIVEKIT_MAC_DEMO
SKYDIVEKIT_MAC_BUNDLE='org.example.MyApp' SKYDIVEKIT_MAC_TITLE='测试窗口' \
  dsh web --host 127.0.0.1
```

助手只接受一个匹配的进程和一个标题完全匹配的标准窗口，并在本次会话保留窗口与控件身份。当前支持部分有名称的按钮、单选项、复选框、可写普通文本框及唯一可写的纵向滚动条。点击使用 AXPress，输入替换整个字段并读回核对。无法访问、控件发生变化或中心被遮挡时会停止当前动作。没有全局鼠标、键盘或剪贴板回退。部分应用不会提供标准 AX 控件或接受后台操作。v0.17.1 已通过独立 AppKit 测试窗口的跨进程点击、中文输入、勾选、滚动和遮挡拒绝测试。旧助手需要重新编译才能使用滚动修复，建议另存为新文件，更新 `SKYDIVEKIT_MAC_HELPER` 并在启动环境复查 `--check`。

**隐私和限制**　原生模式不截屏。窗口标题、原文本框内容和原生对象引用不作为模型输入。DSH 接收控件列表、应用标识和输入，授权后通过 DeepSeek 发送任务、控件名称和状态及本轮操作记录。名称可能包含文档内容，用户要求填写的新文字也会出现在目标和记录里。请避开敏感窗口。字段状态只显示是否有值，模型无法据此读取原文。逐步确认不等于撤销能力，点击可能产生实际影响。单步有效期 30 秒，每个目标最多 6 步、7 次模型请求，整个会话最长 5 分钟。

## 通用操作 · v0.16

打开 **SkydiveKit → 通用操作**。你可以连续输入不同任务，或用本机语音填入指令。同一独立 Chrome 页面保留操作结果。DeepSeek 每次根据最新画面、可见控件及本轮已执行步骤选择一个动作，侧栏用红圈标记目标。你确认后才执行，随后自动检查新画面。没有旅行、邮件等特定业务的规划规则。

### 试用

按下方“安装与使用”和“网页任务”配置 DSH、Playwright 1.60 和 Chrome。以下命令在仓库根目录运行，使用离线控件样本。插件会执行页面内的 JavaScript。只使用可信、无隐私的内容。

```sh
SKYDIVEKIT_BROWSER=1 SKYDIVEKIT_CONTROL_HTML="$(cat tests/fixtures/control.html)" dsh web --host 127.0.0.1
```

1. 点击“打开操作会话”。输入“展开设置，将标签名称填为青松，然后点击生成预览。看到预览结果就停止并报告显示的名称。”
2. 勾选本次目标的授权，点“DeepSeek 规划”。逐步检查目标、待填文字和新画面，再决定是否点“确认执行本步”。单步有效期 30 秒。模型给出的完成描述可能有误，请查看实际画面。
3. 在等待模型或确认时点“打断并改口”，可以换任务。“打断并说话”会先取消旧建议，再用本机 voice.py 转写一段语音，最多 8 秒。核对后手动发送。Esc、隐藏页面、收起侧栏或五分钟超时结束会话，已执行操作不会回滚。
4. 也可以用“本地解析”依次输入 `点击 展开设置`、`填写 标签名称=青松`、`点击 生成预览`。必须精确匹配一个可见名称。上下滚动也可通过按钮发起。每步仍须确认，不使用云模型。

### 使用真实网页

如需在桌面直接看到 Chrome 的动作，启动前再执行 `export SKYDIVEKIT_CONTROL_VISIBLE=1`。默认在后台运行。可见模式仍使用独立临时浏览器，结束操作时关闭。不使用日常浏览器配置。请勿在窗口输入敏感内容或切换到个人页面。手动修改页面后，请在 DSH 侧栏刷新再提议操作。Esc 需要在 DSH 页面按下。

改用 `SKYDIVEKIT_CONTROL_URL`，不要同时设置 `SKYDIVEKIT_CONTROL_HTML`。起始网址必须由启动 DSH 的人指定，使用无查询参数或锚点的 HTTPS。下例打开 Python 中文教程的原始页面。

```sh
SKYDIVEKIT_BROWSER=1 SKYDIVEKIT_CONTROL_URL=https://docs.python.org/zh-cn/3/tutorial/ dsh web --host 127.0.0.1
```

这是会运行原站脚本的操作模式，与“公开网页寻答”的纯文字阅读页分开。只配置可信的公开测试站点。网页请求限同源 GET，拦截重定向、跨站资源、WebSocket 和非 GET 请求。页面脚本、点击和输入仍可能产生外部效果，GET 也可能修改服务端状态。禁止用于账号、支付、敏感表单或会造成实际损失的操作。插件不读取个人浏览器配置，不操作其他应用。

- 每次打开会话及刷新均会把页面截图交给 DSH。模型模式每个目标最多 6 步、7 次模型调用，发送当前截图、控件摘要、目标和已执行记录，可能计费。打断无法撤回已发送的请求。
- 模型只可选可见控件、滚动、回答或停止。填写会替换整个字段，文字必须出现在用户指令中。插件在执行前复查页面像素、控件身份和链接目的地。遇到不稳定页面，请手动刷新后重新下达任务。
- 浏览器为 960 × 600 的独立 Chrome，默认无头运行。操作通过网页 DOM 实现，不发送系统键鼠事件。仅支持部分带名称的可见控件，跳过提交按钮、禁用控件和跨站链接。含密码框或嵌入框架的页面会被拒绝。复杂动画、依赖真实按键或跨域资源的应用可能无法使用。

## 公开网页寻答 · v0.15

从 **SkydiveKit → 网页寻答 → 公开网页** 输入公开文档网址和问题。插件按需联网读取文档，在隔离 Chrome 中显示重新排版的纯文字阅读页。结果包含回答、对应段落、来源网址和操作路径。请用来源核对上下文，文字匹配无法保证选对了答案。

先按下方“安装与使用”和“网页任务”说明准备 DSH、Playwright 和 Chrome。公开网页默认关闭。以下命令只允许 Python 中文教程目录。多个允许目录用英文逗号分隔，每个都要以斜杠结尾。

```sh
SKYDIVEKIT_BROWSER=1 SKYDIVEKIT_PUBLIC_SITES=https://docs.python.org/zh-cn/3/tutorial/ dsh web --host 127.0.0.1
```

1. 输入 `https://docs.python.org/zh-cn/3/tutorial/`，试问“教程第二章建议把哪个目录加入 Unix shell 搜索路径？”
2. 点击 **联网手动浏览** 可以自己选链接和滚动，无需模型。选择 **DeepSeek 自动寻答** 前要勾选授权。语音输入仅填写问题。修改网址或问题后需要重新勾选。
3. 两种模式都会访问网站，站点可记录请求。自动模式会将问题、阅读页截图、提取的文字和候选操作、操作历史发给 DeepSeek，可能计费。DSH 可能保留网址、附件或输入。按 Esc、停止或隐藏页面会取消后续操作。已发出的请求无法撤回。

仅配置可信、公开、允许自动读取的静态文档目录。请求为 GET，不附个人浏览器 Cookie、登录凭据或 API 密钥。每轮限于起始网址匹配的最具体目录，禁止跨站、跳转响应、查询参数、表单和下载。请勿配置管理后台或通过 GET 改变状态的接口。网页文字可能包含误导性指令。

- 支持标准 HTTPS 端口、公共 IPv4 直连、规范 ASCII 路径和以 `/`、`.htm` 或 `.html` 结尾的网址。不接受起始网址中的锚点。站内链接的锚点会丢弃。
- 仅支持无压缩 UTF-8 HTML，每页 768 KiB、10 秒，最多提取 600 段。脚本、外部样式、图片、表单和嵌入内容不进入阅读页。折叠内容和原站 CSS 隐藏文字可能出现在阅读页，长文可能被截断。动态网站和登录页不适用。
- 首次读取后在本轮复用页面，返回时不重新请求。每轮最多 3 分钟、6 步、7 页、7 次模型请求。浏览器仅显示本机生成的阅读页，模型只能选择当前操作编号、摘录答案或停止。

## 网页寻答 · v0.14

在 DSH Web 右侧栏打开 **SkydiveKit → 网页寻答**。先按照下方“安装与使用”和“网页任务”配置插件、Playwright、Chrome 和 `SKYDIVEKIT_BROWSER=1`。每轮会打开一个新的离线浏览器，不读取个人标签页或桌面。可以在内置“青屿自然中心”里试问“周日的星空摄影课在哪里集合？”

- **本地浏览** 由你选择站内链接、展开、滚动或返回，全程不调用模型。按 Esc 或点击停止退出。
- **语音输入** 需要启动下方说明的本机 voice.py，最多录制 8 秒。转写只填入问题框，允许修改。也可以直接打字，限 100 字。
- **DeepSeek 自动寻答** 每轮需勾选授权。插件通过 DSH 向 DeepSeek 发送问题、当前截图、提取的页面文字、可选操作和已执行的操作名称。DSH 可能留存输入或附件，请只用可信且无隐私的网页。最多 3 分钟、6 步、7 次模型请求，可能计费。按 Esc、点击停止或隐藏标签页会取消后续步骤，已发出的请求可能仍会计费。

每步动作都要通过截图、页面状态和目标检查。回答必须是当前页一条可见文本里的连续片段，空白会归一化。请对照原文和截图核实，匹配文字不能保证模型选对了日期或行，也无法识别所有 CSS 遮挡。此模式不填写表单、不访问互联网网页、不执行网页脚本。

### 换成自己的站点

从仓库根目录启动 DSH，选择“自备站点”。以下示例可以问“周日南线的末班船几点离港？”

```sh
SKYDIVEKIT_BROWSER=1 SKYDIVEKIT_SITE="$(cat tests/fixtures/guide-site.json)" dsh web --host 127.0.0.1
```

`SKYDIVEKIT_SITE` 是路径到 HTML 字符串的 JSON 对象，例如 `{"/":"<a href='/hours'>开放时间</a>","/hours":"<p>每日九点开门。</p>"}`。必须包含 `/`，最多 24 页、总计 100000 个 UTF-16 代码单元，另受系统环境变量大小限制。使用规范路径、内联样式、普通站内链接和原生 `details/summary`。避免输入框、嵌入页、动画、外部资源和依赖脚本的内容。每屏最多提取 60 条文本和 36 个链接或折叠项，跨节点的答案可能无法核对。

## 语音追问、播报与查书 · v0.13

升级时请一并替换并重启 [voice.py](voice.py)。v0.13 为共享窗口和资料库分别配置了本机识别词表。单帧听写仍可独立使用。

**追问同一个目标**　按下方步骤开启语音对话。说“请问第一行的文件名是什么”，等看到文件名后再说“请问刚才那个文件的负责人是谁”。你也可以先说“帮我找新建按钮”，再问“请问刚才那个按钮是什么颜色”。只支持上一条已完成的定位目标或格式明确的文件名。插件会在新问题中补上目标名称，并按本轮授权发送问题和最新截图。侧栏显示实际使用的目标。页面变化、无法确认目标或重新开始共享后，请重新说出名称。

**本机播报**　开始对话前可选“本机中文播报回答”。播报默认关闭，只使用浏览器提供的本机普通话音色。没有可用音色时请查看文字。说“再说一遍”可重现本轮上一次有效回答，无需重新截图或调用模型。新语音、页面变化或退出会打断播报。建议戴耳机，外放可能触发误识别。敏感内容可能被周围的人听到。

**语音逛馆**　先按[网页任务](#网页任务--v07)配置 Playwright 和 Chrome，以 `SKYDIVEKIT_BROWSER=1` 启动 DSH，并运行[本机语音服务](#本机语音服务)。在侧栏直接选择 **语音逛馆**，按需勾选本机播报，点 **开启麦克风并自动查书**。无需共享桌面。

1. 说“搜索星空”或“搜索潮汐”。搜索结果按浏览器里实际显示的顺序记录。仅在本模式下，“搜索新空”会按“搜索星空”处理并显示纠正提示。
2. 等结果出现后，说“打开第一本”，再说“打开下一本”。也可以说“打开第二本”“打开上一本”或“打开刚才那本书”。
3. 说“停止逛馆”、按 Esc 或点停止按钮。每轮最多 60 秒、六段语音。

仅在内置离线资料库自动检索和查看详情，每条指令在独立浏览器中执行并核对最多三步。每次任务结束即关闭该浏览器。侧栏保留核对过的书目、顺序和本次查看位置，退出后清除。不收藏、不提交、不打开任意网址、不调用云端模型。DSH 仍可能保存任务及截图。其他网页任务继续逐步确认。

## 语音对话 · v0.12

先按下方[本机语音服务](#本机语音服务)的说明启动 voice.py。打开本机 Chrome 中的 DSH Web，选择 **SkydiveKit → 选择窗口**。在预览下方展开 **语音对话 · 边看边问**，确认你愿意持续录音并自动发送截图和文字，再点 **开始语音对话**。每轮需要重新同意。窗口和标签页保持只读。

- 说“请问，第一行的文件名是什么？”可直接读屏。也可以用“读屏”开头。
- 说“帮我找下载按钮”或“定位搜索框”可标出位置。不会自动点击。
- 开始说下一句就能打断旧问题。说“停止对话”、按 Esc 或点 **停止对话并结束共享** 结束。语音可能听错，急停请用按键或按钮。
- 连续对话最多 60 秒，最多转写六段语音，每段约 8 秒以内。背景人声也可能打断回答或消耗次数。达到六段后关闭麦克风，仍可查看最后一条结果。切到后台或收起侧栏会结束对话及共享。

麦克风音频仅交给本机服务。识别到提问或定位口令后，会自动将当前稳定画面和问题或目标文字交给 DSH 保存并发送给 DeepSeek。每次提问调用一次模型，定位最多两次，每轮最多发送六帧、调用十二次，可能计费。识别错误也可能触发发送，请在安静环境使用，避免共享敏感窗口。已发送的请求无法撤回。需要先核对文字时请使用下方单帧模式。

画面变化时，插件会尝试清除旧答案或标记。变化检测采用缩略图采样，细微变化可能漏检，持续动画可能导致本轮不发送。每条新问题都基于当时的单张截图，只有同一画面中的有限追问可沿用上一条目标。

## 本地中文语音 · v0.11

在 DSH Web 里选择窗口，点 **截取一帧并停止共享**。启动下面的本机服务后，点 **语音输入** 并允许麦克风，说“第一行的文件名是什么”。停顿约 0.8 秒后结束，或点 **说完了**，每段最多 8 秒。检查输入框中的文字，再点 **发送这一帧并提问** 或 **发送这一帧并定位**。只有这一步会通过 DSH 发送截图和文字，可能计费。

等待答案时点 **打断并重新说**，或按 Esc 取消。侧栏立即忽略旧答案，并尝试通知宿主中断旧的单帧请求。已发送的请求仍可能计费。切到后台、收起侧栏或丢弃截图会停止语音输入。转写失败或取消会保留原输入。此版本按次录音，连续观察不使用麦克风。

### 本机语音服务

此项可选。使用本机 Chrome 和本机 DSH Web。在仓库根目录用独立的 Python 环境安装依赖并预取多语言模型。需要首次下载，已有缓存可跳过。也可用 `--model` 指定自己的本地 faster-whisper 目录。

```sh
python3 -m venv .local/voice-env
.local/voice-env/bin/python -m pip install faster-whisper==1.2.1
.local/voice-env/bin/python -c 'from faster_whisper import WhisperModel; WhisperModel("tiny", device="cpu", compute_type="int8")'
.local/voice-env/bin/python plugins/dsh-skydivekit/voice.py --origin http://127.0.0.1:8765
```

将示例地址改成浏览器地址栏中实际的 DSH 来源，只保留协议、主机和端口，不含路径、问号、令牌或末尾斜杠。使用 localhost 打开 DSH 时也要照写 localhost。安装包内的 voice.py 可以单独运行。看到 `SkydiveKit voice ready` 后保持终端打开，结束时按 Ctrl+C。

服务只在 127.0.0.1 的 17653 端口监听。只在可信本机运行，若端口被其他程序占用，请先解决冲突。插件发送单声道 16 kHz PCM 到本机服务，服务使用缓存模型，不写录音文件。单帧听写的转写不会自动进入 DSH 会话。识别可能有误，请避免口述隐私信息。未启动服务时仍可键盘输入。

## 截图问答 · v0.10

选择窗口，点 **截取一帧并停止共享**，在输入框写下问题，例如“下一班车几点出发？只回答时刻”。核对画面后点 **发送这一帧并提问**。也可以在 DSH 对话中附上一张截图，输入 `/skydive 读屏 下一班车几点出发？`。

每次提问把这一张图和问题通过 DSH 发给 DeepSeek Flash，调用一次，可能计费。DSH 可保存附件，请先移除隐私信息。回答仅作为文字显示，不会执行其中的指令。看不清时模型可以拒答，也可能读错，请核对原图。连续观察仍只用于定位。

## 表单填写 · v0.9

按下方[网页任务](#网页任务--v07)的步骤启用独立 Chrome。打开 DSH Web 右侧栏中的 **SkydiveKit → 表单填写**。仅用虚构数据。浏览器离线运行，关闭后不保存草稿，也没有提交功能。可先选择内置的 **体验报名**，或在宿主启动时指定自己的静态示例。

1. 每行输入一项“字段=内容”，也可以用分号分隔。每轮最多六项、共 320 字。下拉和单选填选项原文，复选框填“是”或“否”。仅支持配置了原生 popover 且操作为 show 的普通按钮，填写“打开”可预览。提交、重置和自定义脚本按钮均不可执行。
2. **本地运行** 通过字段名精确匹配。**DeepSeek 运行** 允许使用含义相近的字段名。只在开始时向模型发送首屏截图、用户列出的字段名、页面字段类型、标签和可选项，最多一次计费调用。模型返回与请求顺序对应的字段编号，无法自行增加字段或生成填写内容。首屏截图可能包含原有值，DSH 记录可能包含用户输入和每步截图。
3. 核对映射列表、红圈和本步内容，点 **确认本步**。浏览器按页面顺序处理，滚动也要单独确认。已符合要求的字段会跳过。插件逐步回读实际值并检查其他字段。目标改变、结果异常或预览失败会结束任务。每次确认最多有效 30 秒，每轮上限 12 个动作和 3 分钟，按 Esc 可停止。
4. 完成后查看最后一张截图和核对结果。全部字段符合要求且通过浏览器校验后，插件关闭独立浏览器，不点击提交。点 **再填一份** 可重新开始。

**自备表单** 使用 SKYDIVEKIT_PAGE 中的静态 HTML。只处理单个普通表单，支持有标签的文本框、多行文本框、单选下拉框、复选框及带同名 radio 的分组。建议使用 label、fieldset 和 legend，标签应唯一。复杂组件、跨框架和敏感字段不在支持范围内。拦截常见敏感类型不能代替数据脱敏。仅使用可信的无隐私示例。

在仓库根目录使用已配置 Playwright 和 Chrome 的终端运行以下命令，再点 **自备表单**。

```sh
SKYDIVEKIT_PAGE="$(cat tests/fixtures/form.html)" SKYDIVEKIT_BROWSER=1 dsh web --host 127.0.0.1
```

```text
队员代号=松子；出发时段=清晨；交通方式=集体大巴；补充说明=偏好林间路线；借用望远镜=是；装备提示=打开
```

## 控件识别 · v0.8

按下方[网页任务](#网页任务--v07)中的步骤启用独立浏览器。打开 DSH Web 右侧栏的 **SkydiveKit → 控件识别**。选择表格或折叠卡片，填写能唯一识别目标的名称，例如“深海声学”。默认勾选，打开 **取消勾选** 开关可撤销已有选中状态。

- **本地运行** 按控件名称或附近文字做唯一子串匹配，不调用模型。**DeepSeek 运行** 也接受描述，例如在折叠卡片里输入“能教我听声音识别鸟类的活动”。模型看到目标、截图以及当前可操作控件的编号、名称、类型、附近文字、状态和中心点。每轮最多两张截图和四次模型调用，可能计费。若没有唯一文字锚点，插件要求第二次独立看图定位，坐标须落在同一控件内。模型仍可能误判，请核对红圈和名称。
- 点击 **确认本步** 后，浏览器仅点击对应原生控件的中心。若需要先展开分组，插件会再次读取页面，只允许操作该组中的复选框，需再次确认。按 Esc 或点 **停止任务** 结束。每步最多等待确认 30 秒。不会提交表单或保存选项。
- 使用 Chromium 可访问性树和 DOM，支持当前 800 × 480 视口内有名称的原生 checkbox 和 details/summary。没有依赖页面专用的元素 ID 或固定位置。仅处理一层展开，最多检查 48 个相关控件。重名、禁用、图片或控件身份变化、位置核对失败时可能停止。遮挡检查采样中心和四边，不能保证识别所有视觉遮挡。

### 换用自己的静态示例

在可信的单用户本机环境中，可以把一份无隐私的静态 HTML 作为 SKYDIVEKIT_PAGE 环境变量交给 DSH 进程。该变量是页面正文，长度上限 64000 个 UTF-16 代码单元。插件不会按模型给出的路径或网址加载页面。启动后选择 **自备页面**，对下方示例输入“森林徒步”，打开取消勾选开关后运行。

```sh
SKYDIVEKIT_PAGE="$(cat tests/fixtures/options.html)" SKYDIVEKIT_BROWSER=1 dsh web --host 127.0.0.1
```

仅使用自己信任的测试文件，避免包含个人信息或密钥。页面在独立离线浏览器中打开，脚本关闭，资源不会从外网加载。DSH 会话可能保留截图和控件摘要，宿主的其他插件也可能读取环境变量。停用时重新启动不带该变量的 DSH。此功能尚不能控制个人浏览器标签页或在线网站。

## 网页任务 · v0.7

打开 DSH Web 右侧栏的 **SkydiveKit → 网页任务**。插件在独立的无头 Chrome 中运行云帆资料库。搜索表单和链接会打开真实的网页文档。所有页面均由插件在内存中提供，不访问外部站点，不使用个人标签页、账号或浏览器配置。书架在任务结束后清空。

| 目标 | 本地运行示例 | 任务完成条件 |
| --- | --- | --- |
| 主题检索 | 搜索星空 | 检索结果与该主题馆藏一致 |
| 打开详情 | 查看《潮汐观测手册》详情 | 详情页显示正确的书名 |
| 加入书架 | 收藏《潮汐图谱》 | 书架页显示目标书名及成功状态 |

**本地运行** 支持表中句式和面板示例，自动选择适用的快捷入口或搜索框，不调用模型。**DeepSeek 运行** 支持在上述范围内用自己的话描述目标，例如“帮我把那本讲野外记录与测量方法的书收藏到书架”。馆藏中有潮汐主题的《潮汐观测手册》《潮汐图谱》和星空主题的《星空漫游》《星空摄影入门》。每轮只描述一件事。请勿输入隐私信息。

浏览器功能默认关闭。安装插件后，在装有 Chrome 的 macOS 上可用以下方式为当前 DSH Web 进程启用。需要本机可信的 Playwright，下面用单独目录安装。已有 Playwright 时可直接将其所在的 node_modules 加入 NODE_PATH。其他平台可将 CHROME_PATH 设为本机 Chrome 的完整路径，或使用 Playwright 自带的 Chromium。

```sh
npm install --prefix "$HOME/.skydivekit/browser" playwright@1.60.0
export NODE_PATH="$HOME/.skydivekit/browser/node_modules"
export CHROME_PATH="/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
SKYDIVEKIT_BROWSER=1 dsh web --host 127.0.0.1
```

1. 输入任务，选择本地或 DeepSeek。后者会向模型发送任务文本用于识别目标，随后发送最多七张页面截图。每张图最多两次调用，全程最多十五次模型调用，可能计费。两种模式的命令、截图与结果都可能保存在 DSH 会话中。
2. 核对插件理解的目标、截图、红圈及拟执行动作，点 **确认本步**。模型可能误解描述。输入仅允许写入馆藏主题，滚动不显示红圈。每步完成后，插件重新读取当前页面并核对结果。达到目标即停止。
3. 可展开 **馆藏与纠错演练**，勾选首次打开详情时故意显示另一本书。插件发现同主题的书名不符时，仅允许提议返回结果。确认后重新规划。第二次错跳、画面变化或写入结果异常都会停止任务，不会自动重放点击。
4. 按 Esc 或点 **停止任务** 终止，隐藏页面或关闭侧栏也会请求停止。已发送的请求和已执行的动作无法撤回。每次确认最多有效 30 秒，整轮最多 7 个动作、3 分钟。每个插件实例同时只允许一个任务。连接中断后，宿主会在超时后清理。使用不带 SKYDIVEKIT_BROWSER 的新进程可关闭此功能。

## 多步归档 · v0.5

未开启窗口共享时，在 DSH Web 右侧栏选择 **SkydiveKit → 多步归档**。这里有两封虚构邮件。任务范围是将它们归档，每次确认只在模拟收件箱内点击一次，无需屏幕录制权限。

1. 输入“归档两封邮件”，或者用 **周报优先**、**评审优先** 选择顺序。只支持面板中这类归档指令。**自动排序** 让模型自行选择待办邮件。
2. **本地运行** 按显示顺序和已知按钮位置演练，不发起模型调用。**DeepSeek 运行** 会经 DSH 发送当前模拟图和允许操作的标题。每轮最多规划 3 次，每次最多两次模型调用，可能计费。定位失败、暂停或取消也会消耗已发起的规划次数。
3. 核对红圈和邮件名，选择 **确认本步**。确认有效期为 30 秒。插件会检查归档状态和画面，验证成功后才用新图规划下一步。第二封需要单独确认。归档完成即停止，不再调用模型。
4. 点 **暂停任务**、按 Esc、交换邮件顺序或隐藏页面会撤销当前建议。点 **重新规划** 可从当前进度继续，已成功归档的邮件会被排除。停止不能撤回已经发出的请求。若点击无效，需重新规划和确认，不自动重试。检测到无法核实的状态变化或耗尽预算时，必须重置才能开始新一轮。
5. **重置任务** 清空模拟收件箱的进度并重置预算。离开该面板也会丢弃进度。此功能尚不支持真实邮箱或任意应用。

## 模拟点击 · v0.4

在 DSH Web 右侧栏打开 SkydiveKit，在未共享窗口时点击 **模拟点击**。收件箱内的两封邮件均为虚构数据。此模式不申请录屏权限，不能向实际应用派发输入。

1. 选择 **本地演练** 用已知的按钮中心坐标测试确认流程，不需要密钥。或点 **让 DeepSeek 定位**，将这张模拟收件箱图和任务通过 DSH 发送给 DeepSeek Flash，最多调用两次，可能计费。
2. 检查标记是否落在指定邮件的“归档”按钮内。建议有效期为 30 秒。点击 **交换顺序** 或 **更换目标** 可以测试旧建议失效。按 Esc、点取消或隐藏页面也会撤销建议。取消不会撤回已经发出的定位请求。
3. 选择 **确认模拟点击** 才会向这张合成画布发出一次浏览器点击事件。执行前核对截图像素、目标和遮挡。执行后核对事件数、两封邮件的归档状态和重新读取的结果图。验证失败时不自动重试。
4. 选择 **重置收件箱** 恢复初始状态，或选择 **返回窗口定位** 回到只读模式。共享窗口、连续观察和聊天命令的坐标不能进入模拟点击流程。

## 从右侧栏使用

打开右侧栏，从新标签页选择 **SkydiveKit**。如果已打开其他工具，先点右侧栏的加号。点 **选择窗口**，在浏览器共享面板中选单个窗口或标签页。整屏共享和无法识别类型的来源会被拒绝。请避开包含密码、私信或其他敏感信息的窗口。

### 连续观察

1. 在本机预览中填写目标，例如“设计规范.pdf 左侧的复选框”。
2. 勾选同意后点 **开始连续观察**。修改目标会取消勾选。启动后，插件会自动发送稳定的首帧和有变化的关键帧，每轮最多 60 秒、6 帧、12 次模型调用。每帧上传的是整个所选画面，DSH 会保存附件。
3. 观察画面上的标记、剩余时间、已发送帧数和忽略的过时结果。目标暂未确认时，保持等待。要更改目标，请先停止本轮观察。
4. 点 **停止观察并结束共享** 可随时结束。收起侧栏、切换侧栏标签、隐藏 DSH 页面、超时或请求失败也会结束观察。停止后无法撤回已发送的请求或费用，迟到的结果不会显示。第六帧结果仍有效时，自动结束共享并保留这张静态截图供核对。

本机每 250 毫秒检查一次缩略图，等待画面稳定 500 毫秒。两次发送至少相隔 3 秒，同时只处理一个请求。画面发生明显变化会清除标记，未发送的中间画面会被跳过。缩略图可能漏掉细小变化，连续动画可能导致长时间无法稳定。请自行核对标记。建议保持 DSH 页可见，在旁边的窗口中操作。

### 单帧定位

点 **截取一帧并停止共享**。核对截图，填写目标并点 **发送这一帧并定位**，最多两次模型调用。编辑目标会清除旧标记，丢弃截图会忽略迟到的结果。需要换图时重新选择窗口。

需要浏览器允许窗口共享，建议用桌面 Chrome 打开本机 DSH Web。对无法提供窗口共享的环境，可在聊天输入框手动附一张截图并执行以下命令。

```text
/skydive 定位 “设计规范.pdf”这一行左侧的复选框
```

## 安装与使用

已验证 macOS 上 DeepSeek Harness 0.2.2-rc.5 的 Web 配置。需要 DSH 的 commands、llm 和图片附件服务。使用 DSH 的 DeepSeek API 配置（deepseek-official 路由和 deepseek-flash 模型）。仅登录其他模型提供方可能无法调用。

在仓库根目录，用已有的 DSH CLI 加载本地源码。首次安装前运行一次 web 的配置检查，确保使用 Web 模板。

```sh
dsh web --dump-config
dsh plugin --profile web add ./plugins/dsh-skydivekit
dsh web
```

如果拿到的是本地安装包，将第二条命令里的目录替换为安装包的绝对路径。安装后重启对应的 DSH 实例。在 macOS 上，若桌面版未把 CLI 加入 PATH，可在当前终端执行以下命令。

```sh
export PATH="/Applications/DeepSeek Harness.app/Contents/Resources/runtime/cli/bin:$PATH"
```

以下步骤用于聊天命令模式。

1. 输入 `/skydive 帮助` 检查命令，无需模型调用。
2. 在同一条命令中附上一张已遮挡敏感信息的截图，输入 `/skydive 定位 <目标>`。建议写明具体行和控件。提交“定位”即请求通过 DSH 将图片和目标发给 DeepSeek，每条命令最多发起两次模型调用，可能计费。
3. 按截图左上角为原点的像素坐标核对建议。图片缩放、显示器缩放和窗口移动都会影响位置。请勿将坐标直接传给系统点击工具。

卸载时执行 `dsh plugin --profile web remove dsh-skydivekit`，然后重启。此操作不会清除 DSH 保存的历史或附件。

## 核对规则与局限

第一次询问控件的中心像素。如果目标缺失、遮挡或不唯一，要求模型停止。第二次独立询问同一截图中的控件边界，不传入第一次的坐标。两个请求使用同一模型，仍可能犯相同的错误。只在点位于边界框中心三分之二区域、框宽 4–384 px 且高 4–160 px 时返回建议。该范围为小控件选定，较大的目标可能被拒绝。

每次查询传入当前截图和目标。连续观察的第一次核对还可携带上次有效判断的“已找到”或“未确认”状态，不携带旧图、坐标或模型原文。第二次核对独立进行。DSH 负责附件持久化、缩放、模型请求、文件上传和会话日志，具体端点与保存策略由宿主配置决定。插件不单独接收密钥。只有可选的网页任务依赖本机 Playwright 和浏览器。单次命令的模型调用总时限为 30 秒。

## 开发验证

从 SkydiveKit 仓库根目录执行。第一条只用 Node 内置测试。第二条需要 PATH 中的 dsh，在临时 DSH_HOME 安装本地插件，启动仅监听本机的 Web 宿主，使用内存会话测试命令分派和图片接收，无模型调用。

```sh
node --test tests/dsh-*.test.mjs
node tests/dsh-smoke.mjs
mkdir -p .local
npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination .local
node tests/dsh-smoke.mjs --packed
node tests/dsh-smoke.mjs --packed --ui
node tests/dsh-smoke.mjs --packed --ui --tab
node tests/dsh-smoke.mjs --packed --ui --watch
node tests/dsh-smoke.mjs --packed --ui --lab
node tests/dsh-smoke.mjs --packed --ui --archive
node tests/dsh-smoke.mjs --packed --ui --browser
node tests/dsh-smoke.mjs --packed --ui --browser --divert
node tests/dsh-smoke.mjs --packed --ui --options
node tests/dsh-form-probe.mjs
node tests/dsh-smoke.mjs --packed --ui --form
```

`dsh-form-probe.mjs` 直接从离线浏览器独立读取六项结果，计数提交事件并检查异常页面。`--ui --form` 通过插件测试无效选项、取消和自备表单。加 `--live --preview` 会对仓库内虚构表单发送一次真实模型请求并自动逐步确认。

用 `--ui --options` 测试新布局、遮挡、禁用和重名控件。加 `--live --preview` 后，脚本会在两份内置示例中逐步确认真实模型建议，最多六次计费调用。自备页面测试始终只使用仓库的离线示例。

界面测试需要 Playwright 和 Chromium，支持通过 CHROME_PATH 指定 Chrome。`--ui` 在隔离的无头浏览器里使用合成视频源检查面板。`--ui --tab` 使用 Chrome 原生共享，限定为同一隔离浏览器内新建的随机命名测试标签页，默认不调用模型。加 `--live` 后会将截取的测试页发给 DeepSeek，核对随机生成的六位数字，可能计费。`--ui --watch` 检查连续观察授权和停止。`--ui --lab` 使用预设坐标，在两个行序中验证模拟归档及异常情况。`--ui --archive` 验证两步归档、暂停与第二步失败后的恢复。测试脚本会为 `--ui --browser` 单独启用浏览器功能，检查 Esc、无效目标、搜索、查看详情和加入书架。加 `--divert` 后，最后一轮会引入一次错跳。再加 `--live --preview` 时，仅最后一轮通过真实模型运行，由脚本代替用户逐步确认，最多十五次模型调用，截图保存在被忽略的 `.local` 目录。请勿传入个人浏览器配置。

若已在本地安全配置 DEEPSEEK_API_KEY，运行 `node tests/dsh-smoke.mjs --live` 可另行验证两个合成图用例，最多四次模型调用，可能计费。改用 `--live-dense` 可运行 24 像素组的六个用例，最多十二次模型调用。用 `--ui --live` 单独测试侧栏的六项真实定位，最多十二次模型调用。用 `--ui --watch --live` 运行连续观察，合成按钮先移动再消失，正常发送三帧，每轮最多十二次模型调用。`--ui --lab --live` 使用 DeepSeek 对两张合成收件箱图片分别定位，自动测试会点击确认，最多四次模型调用。`--ui --archive --live` 运行多步归档，脚本代替用户逐步确认，正常两次规划、最多四次计费调用，不会自动重试。不要把真实密钥写入仓库。发布前另行确认包名、目标市场的收录要求和兼容版本。

## English

Version 0.17 adds a macOS Accessibility adapter under 通用操作 → 连接原生窗口. Build mac-control.swift locally as described above. Start with SKYDIVEKIT_MAC_DEMO=1 to exercise AppKit controls owned by the helper. The experimental external mode requires an exact bundle ID and window title plus Accessibility permission. Version 0.17.1 was tested with a separate AppKit test application, including text entry, clicks, scrolling and refusal when covered. Rebuild the Swift helper to get the scrollbar fix. The model receives control metadata, the task and action history without a screenshot. Labels and commands can contain private information.

Version 0.16 adds a supervised DeepSeek action loop. Configure SKYDIVEKIT_BROWSER=1 and one trusted SKYDIVEKIT_CONTROL_URL or SKYDIVEKIT_CONTROL_HTML. Open 通用操作 to review and confirm clicks, text replacement and scrolling in a fresh Chromium context. The host runs page scripts. Only use non-sensitive test content. Screenshots reach DSH, and the optional model mode sends the current frame and task to DeepSeek. Press Esc to close. This mode does not control other desktop applications.

Version 0.15 adds an opt-in public documentation reader under 网页寻答 → 公开网页. Configure SKYDIVEKIT_BROWSER=1 and SKYDIVEKIT_PUBLIC_SITES with trusted comma-separated HTTPS directory URLs ending in a slash. Manual and automatic modes fetch public pages. Only automatic mode sends the question, reader screenshots, text and actions to DeepSeek. Use public static UTF-8 HTML only. Source layouts and scripts are discarded. Verify answers against the source URL. Leave the directory list unset for offline sites only.

Version 0.13 adds opt-in local Mandarin playback and same-screen follow-ups. Restart the bundled voice.py after upgrading. Say 再说一遍 to repeat the last answer locally. The separate 语音逛馆 mode uses voice commands to search the built-in offline catalog and open book details. It never saves books or uses a cloud model. Enable SKYDIVEKIT_BROWSER and install Playwright for this mode.

Optional Mandarin dictation uses the bundled voice.py helper and a locally cached faster-whisper model. Start it with your exact local DSH origin as shown above. After freezing a frame, choose 语音输入. Review the transcript before sending. Esc cancels dictation or dismisses an in-flight answer. For hands-free questions during a share, open 语音对话, opt in to automatic uploads and start listening. Prefix a Mandarin question with 请问 or a target with 帮我找. Up to six utterances in 60 seconds. Recognized commands send the current frame and text to DeepSeek via DSH. Esc stops both sharing and listening.

Use 表单填写 to fill a trusted offline example and check the result without submitting it. Enter up to six field=value pairs separated by semicolons. Local mode uses exact labels. DeepSeek can map aliases to field IDs in one request. The first screenshot may show prefilled values. Use synthetic data only.

Open 控件识别 to try native checkboxes and disclosure controls in offline HTML. The plugin uses Chromium’s accessibility tree and DOM hit testing. It can load a trusted static example from the SKYDIVEKIT_PAGE environment variable. DeepSeek mode sends the goal, visible controls and screenshots to the model. DSH may store them.

The optional 网页任务 lab uses Playwright in a separate headless browser with an in-memory library. Set NODE_PATH and CHROME_PATH as shown above and start DSH Web with SKYDIVEKIT_BROWSER=1. Approve each step separately. Local mode uses no model. Describe a search, detail view or shelf addition in DeepSeek mode. The planner can correct one wrong detail page and make up to fifteen model calls. Press Esc to stop.

SkydiveKit offers read-only window grounding and a separate simulated inbox. Choose 多步归档 to archive both synthetic messages. A fresh frame follows each verified click. Every step needs a new approval. Up to three planning attempts per run can make up to six model calls. Open 模拟点击 with no active share to try local proposals or DeepSeek. An approval expires after 30 seconds and permits one browser click on the mock canvas only. The plugin checks the resulting message states and rendered pixels. In the DSH Web right sidebar, open SkydiveKit, share one window or tab, freeze a frame to end sharing, and review it before sending. Alternatively, enter a target and opt into continuous observation. Stable keyframes are uploaded automatically for up to 60 seconds, six images and twelve model calls per run. Screen changes invalidate the old marker. Install the local bundle as shown above, then attach one redacted screenshot to `/skydive 定位 the checkbox beside the file name`. Use `/skydive help` to check registration. Each submitted frame and target go to the configured DeepSeek route up to twice. Charges may apply. DSH manages storage, credentials, and uploads. The same model proposes a point and separately estimates a bounding box. Agreement does not establish correctness. Verify manually. No desktop input is dispatched.
