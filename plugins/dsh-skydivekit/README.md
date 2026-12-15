# SkydiveKit · DeepSeek Harness 截图定位

在 DSH 的聊天输入框附上一张截图，输入一条命令，得到一个待人工核对的位置，或收到停止提示。适合定位文件列表中的小图标。插件不采集屏幕、不调用鼠标或键盘，也不会把结果交给执行器。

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

1. 输入 `/skydive 帮助` 检查命令，无需模型调用。
2. 在同一条命令中附上一张已遮挡敏感信息的截图，输入 `/skydive 定位 <目标>`。建议写明具体行和控件。提交“定位”即请求通过 DSH 将图片和目标发给 DeepSeek，每条命令最多发起两次模型调用，可能计费。
3. 按截图左上角为原点的像素坐标核对建议。图片缩放、显示器缩放和窗口移动都会影响位置。请勿将坐标直接传给系统点击工具。

卸载时执行 `dsh plugin --profile web remove dsh-skydivekit`，然后重启。此操作不会清除 DSH 保存的历史或附件。

## 核对规则与局限

第一次询问控件的中心像素。如果目标缺失、遮挡或不唯一，要求模型停止。第二次独立询问同一截图中的控件边界，不传入第一次的坐标。两个请求使用同一模型，仍可能犯相同的错误。只在点位于边界框中心三分之二区域、框宽 4–384 px 且高 4–160 px 时返回建议。该范围为小控件选定，较大的目标可能被拒绝。

插件只传本次的任务及图片附件给 DSH 的模型服务。DSH 负责附件持久化、缩放、模型请求、文件上传和会话日志，具体端点与保存策略由宿主配置决定。插件没有独立的密钥输入、文件路径读取、外部服务器或第三方依赖。单次命令的模型调用总时限为 30 秒。

## 开发验证

从 SkydiveKit 仓库根目录执行。第一条只用 Node 内置测试。第二条需要 PATH 中的 dsh，在临时 DSH_HOME 安装本地插件，启动仅监听本机的 Web 宿主，使用内存会话测试命令分派和图片接收，无模型调用。

```sh
node --test tests/dsh-skydivekit.test.mjs
node tests/dsh-smoke.mjs
mkdir -p .local
npm pack ./plugins/dsh-skydivekit --ignore-scripts --pack-destination .local
node tests/dsh-smoke.mjs --packed
```

若已在本地安全配置 DEEPSEEK_API_KEY，运行 `node tests/dsh-smoke.mjs --live` 可另行验证两个合成图用例，最多四次模型调用，可能计费。改用 `--live-dense` 可运行 24 像素组的六个用例，最多十二次模型调用。不要把真实密钥写入仓库。测试不自动打开浏览器，不会操作用户桌面。发布前另行确认包名、目标市场的收录要求和兼容版本。

## English

A read-only screenshot locator for DeepSeek Harness. Install the local bundle as shown above, then attach one redacted screenshot to `/skydive 定位 the checkbox beside the file name`. Use `/skydive help` to check registration. The command sends the image and target to the configured DeepSeek route up to twice. Charges may apply. DSH manages storage, credentials, and uploads. The same model proposes a point and separately estimates a bounding box. Agreement does not establish correctness. Verify manually. No desktop input is dispatched.
