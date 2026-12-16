# SkydiveKit Desktop

本目录基于 [OpenSky 0.7.0](https://github.com/saadkamal/opensky/tree/a838a07d1c24d1f1a445f79e7a1f7fa44fb6ddb8) 的 Electron 应用，保留原应用、图标、运行时测试和 [MIT 许可](LICENSE)。应用使用独立的本机配置目录。这里不包含上游网站、宣传视频、基准数据和发布工作流。

请在本目录用 Node.js 22.13 以上版本运行。首次安装需获取 Electron 运行时。

```sh
npm ci --ignore-scripts
node node_modules/electron/install.js
npm test
npm run smoke
```

浮动栏会面向当前前台程序。启用语音会访问麦克风，复杂请求会把所选屏幕图像和指令发送到所选模型。请先收起敏感内容。Esc 可中断，已提交的动作无法撤回。

## DeepSeek

用 `npm start` 启动。首次连接选择 DeepSeek Flash，使用环境变量 `DEEPSEEK_API_KEY` 或在连接设置中输入密钥并保存到系统密钥库。默认关闭自动监听。模型按需接收屏幕图像与指令，使用 `desktop` 工具执行动作。上一个动作的截图在下一次请求前移除。运行 `node scripts/check-deepseek.js` 用两张合成图测试真实 DeepSeek API，最多两次请求，可能计费。

## DSH 桌面插件 · macOS

安装依赖后在本目录运行 `node scripts/install-dsh.js`。脚本将运行时独立复制到 `~/.dsh/local-plugins/`，更新 `skydivekit-desktop` 符号链接，保留旧版本。使用 `dsh plugin --profile desktop add ../plugins/dsh-skydivekit` 安装插件。看不到入口时保存工作并重启 DSH。

在 DSH 右侧栏打开 **SkydiveKit → 打开桌面语音**。也可以在会话输入 `/skydive 桌面 启动`、`/skydive 桌面 状态` 或 `/skydive 桌面 停止`。启动时不自动监听。默认直接使用独立的 DeepSeek 密钥。勾选「使用 DSH 的 DeepSeek 配置」后，DSH 代为调用 DeepSeek Flash，浮动栏无需密钥。此模式把每次发送的截图写入 DSH 本机附件库，结束会话不会自动删除。两种模式都可能计费，切换前请退出浮动栏。检查连接设置、麦克风、屏幕录制和辅助功能权限，再点击麦克风。说“向下滚动”测试本地操作。Esc 可中断当前任务，点击 **退出浮动栏** 会关闭由该 DSH 实例启动的进程。

### 本地流式普通话识别

在 Mac 上用 Python 3.11 或 3.12 运行以下命令。只需安装一次。脚本下载并校验约 128 MiB 的 [X-ASR 中英双语模型](https://k2-fsa.github.io/sherpa/onnx/x-asr/index.html)，在 `~/.dsh/local-plugins/skydivekit-asr-v1` 安装单独的 Python 环境和模型。已有相同文件时可以用 `--archive 文件路径` 指定本机模型压缩包。启动浮动栏不会自动下载。

```sh
python3 -I scripts/install-streaming-asr.py
python3 -I scripts/check-streaming-asr.py
node scripts/check-mandarin.js
```

重新打开浮动栏，选择 DeepSeek 和简体中文。连接页显示“已安装 X-ASR”后点麦克风。语音分块在本机处理，只有断句后的完整文本会进入指令流程。测试命令使用 macOS 的 Tingting 合成语音，不打开麦克风。加上 `--compare --realtime` 可以和已安装的 Whisper 对比。

### 其他语言及 Whisper

没有安装 X-ASR、使用自动语言检测、选择其他语言或设置 `SKYDIVEKIT_ASR=whisper` 时，沿用本地 Whisper。用 `SKYDIVEKIT_VOICE_PYTHON` 指向安装好 faster-whisper 和 numpy 的 Python，默认也会查找项目的本地环境及 /opt/anaconda3。提前缓存 tiny 模型或用 `SKYDIVEKIT_WHISPER_MODEL` 指定本机模型目录。识别进程离线运行，不会上传音频。也可在独立启动时设置 `OPENSKY_WHISPER_PORT` 使用已有的 Whisper 服务。

在空闲 Mac 上运行 `node scripts/start.js scripts/check-mac-voice.js` 会移动指针，在两个临时窗口依次输入合成语音指令“向下滚动”“再滚动一点”“向下滚动”，检查追问、前台滚动与后台位置。标准滚动条已实测。没有可写滚动条的控件仍依赖系统滚轮事件，部分控件可能不响应。

运行 `node scripts/start.js scripts/check-mac-app.js` 测试浮动栏、AudioWorklet、本地语音识别、系统计算器启动与停止。测试前需退出计算器。添加 `--live` 和 `DEEPSEEK_API_KEY` 后会改用自然语言长句，最多调用两次 DeepSeek。测试程序只允许启动一次计算器，检查系统前台应用标识，根据结果绘制供模型复查的示意图。不会发送桌面截图或使用真人麦克风。

## 说话时画面变化

选好屏幕后点麦克风。比如页面正在刷新，可以说“刚才屏幕有什么变化”。说话期间，本机会约每 240 毫秒采样一次，跳过重复画面，优先保留开头、结尾和明显变化。收到明确询问变化的语音指令后，如果检测到变化，DeepSeek 会在一次请求中收到按时间排序的两至四张截图，只能回答问题，不能执行动作。使用 DSH 配置时，发送的截图会保存在 DSH 本机附件库。

本机只在当前这句话期间暂存采样画面。普通指令仍按需传一张当前截图，本地快捷操作不上传画面。说“停止”、被打断或开始下一句后，不能追溯前一句的画面。短于采样间隔、很小或变化过于频繁的内容可能被漏掉。

## 按名称切到已运行的应用

在 Mac 上可以说“上一个标签页”“下一个标签页”“切换到第二个标签页”或“最后一个标签页”。完整的中文单句在本机转成浏览器快捷键。按序号切换支持第一至第八个标签页。先让目标浏览器处于前台。

在 Mac 上说“请指出静音按钮”，浮层会用箭头指向按钮，不会点击。前台应用通过辅助功能提供唯一匹配的按钮时，本机即可定位。若本机找不到唯一匹配，浮动栏会将当前画面发给 DeepSeek 定位。单独说这句时，模型最多返回一个箭头，不能点击。显示前会复核窗口和目标区域，位置变化时会暂停。

在 DeepSeek 连接下，说“切换到应用计算器”，或输入 `switch to app Calculator`。可以把“计算器”换成其他正在运行的应用全名。本机按应用显示名或应用包文件名匹配，忽略英文字母大小写。只有唯一匹配时才会请求激活，系统确认应用进程已到前台后才显示成功。若应用尚未运行、重名或没有常规应用界面，会提示无法切换。该操作不会打开新应用或指定文档。

切换指令单独成句时，语音识别和应用匹配都在本机完成，不向模型提交应用列表。听错名字、使用简称或中英混说时可能匹配失败，可改用文字输入完整名称。复合指令仍走常规模型流程。

## 同一应用的多个窗口

在 Mac 上用 DeepSeek 连接，说“下一个窗口”或“上一个窗口”会在本机执行，不调用模型。也可以输入这些指令。语音控制取决于本地转写结果。系统需要保留[切换当前 App 窗口的快捷键](https://support.apple.com/zh-cn/102650)，应用要有可切换的窗口。全屏、最小化或分属不同桌面的窗口可能无法切换。

可以继续说“切换到当前应用的下一个窗口，然后告诉我城市名”。模型只能单独发出切换命令，切换后会重新观察屏幕。使用浏览器的多个标签页时，请明确说“标签页”。

## Mac 多显示器

使用 DeepSeek 时，先把浮动栏拖到要操作的屏幕，再说话或输入指令。截图、控件坐标、标记和确认框使用同一块屏幕。跨屏拖动会停止当前任务与共享，需重新启动。每次仅共享一块屏幕。

运行 `node scripts/start.js scripts/check-mac-displays.js` 在各屏放置临时色块并检查实际采集结果、旧流释放和标记位置。图像留在本机，测试不调用模型。

## Chrome 实测

确保独立 Node.js 能加载 `playwright`、`koffi`，并将 `CHROME_PATH` 指向本机 Chrome 可执行文件。运行 `node scripts/check-mac-chrome.js` 将打开一次性配置的 Chrome，先校验前台窗口和指针下的进程，再通过本机语音路径派发一次原生滚动。测试会移动鼠标，检测到用户移动后会停止。

加上 `--live` 并提供 `DEEPSEEK_API_KEY` 将使用合成语音提出复合请求，最多两次调用模型，可能计费。仅发送临时测试页的视口截图，核对滚动后新出现的第二页花名。浏览器仅用于准备、抓取和读取结果，不通过 Playwright 滚动。附加 `--input` 可在同一个临时 Chrome 窗口中实测原生点击、中文输入、全选与替换。该测试直接调用驱动，检查真实焦点、进程和输入结果，不涉及操作确认按钮。

## 语音打断

DeepSeek 听到新一句话会中断上一次模型请求。说“停止”或“取消”可在本地结束语音并关闭共享。等待确认时，说话会撤回该次请求，不能通过口头回应批准点击或输入。语音识别可能听错，需立即停止时请按 Esc。

## Mac 文本编辑

先退出“文本编辑”，运行 `node scripts/check-mac-textedit.js`。需要辅助功能权限和 Swift 编译器。脚本新建临时纯文本文档，在全选、输入、保存前复核前台进程、文件 URL、焦点和预期文本。写入中文后从磁盘读回校验，关闭测试文档并清理。若焦点或文档不匹配，会停止输入并保留测试文档。测试不调用模型，不操作确认框。
