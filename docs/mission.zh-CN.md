# 一句指令，跨两个 Windows 窗口

> 本文记录早期 v0.2.0 命令行实验。当前屏幕要求与便携版运行说明见 [v0.2.1 客户端及插件指南](quickstart.zh-CN.md)。

[English](mission.md) · [逐次实测数据](results/mission.json) · [逐步审批版](../README.zh-CN.md)

v0.2 实验入口独立于 v0.1 的 Tauri 桌面程序。Rust 规划器负责提出动作，Python 监督程序负责 Windows 窗口绑定、输入和回读，Playwright 只负责隔离浏览器、读取页面与验证。普通桌面模式仍然逐步审批。

> 请在网页查找包裹 NP-279 的取件码，只把取件码写入空白记事本。

这就是完整指令。模型每轮获得目标、当前截图、之前的动作与跨窗口记忆、编辑器回读文本，必要时附上提议被拒的原因。模型自己选择下一步，可以点击页面按钮、切换绑定窗口、输入结果或结束。每一次决定都使用 DeepSeek Flash。浏览器进程不会获得模型凭据。

网页用随机种子打乱分组、包裹位置和取件码。按钮范围、所选包裹、事件来源和揭示的答案仅供本地校验，不作为结构化提示发给模型。模型从原图定位按钮、读出答案并在切换窗口时保留信息。只有模型提出的六位字符与目标包裹的实际结果完全相同，程序才允许向新编辑区写入。切换到记事本时，监督程序通过已核对的空白编辑区激活窗口。

## 2026 年 12 月 16 日实测

| 指令 | 页面种子 | 记事本回读 | 任务阶段 | 整条命令 |
| --- | --- | --- | ---: | ---: |
| 英文 · HX-739 | `80624ec4` | `H3XY3A` | 5.270 秒 | 13.069 秒 |
| 中文 · NP-279 | `cc0d1ccf` | `WX43JC` | 5.096 秒 | 12.807 秒 |

两次均由模型选择三次网页点击、一次切换窗口和一次文本输入。第六次请求用于确认任务完成。任务计时从第一次观察页面开始，整条命令还包括四秒空闲倒计时、窗口创建、最终复核和清理。两次成功任务的 12 次提议耗时中位数为 614 毫秒。

[开发记录](results/mission.json)包含 11 次在线模式启动。3 次在初始化阶段停止，6 次在调用模型后因输入回执、焦点、鼠标捕获、遮挡或文本核验问题停止，修复后完成了上面两次。合计发起 31 次模型请求。开发期间修改过监督程序，样本只来自一台电脑，不能用于推算长期成功率。离线排查和模拟测试另计。

## 在 Windows 上复现

[Windows 实验包](https://github.com/weishuyue/SkydiveKit/releases/tag/v0.2.0-lab.1)已附带实测规划器，位于 `.local/bin`。请先对照 `SHA256SUMS.txt` 核对压缩包，再解压并从解压后的根目录运行命令，可跳过单独下载规划器的步骤。程序未签名。

使用独立的 Windows x64 交互会话，准备 Python 3.10 以上、Node.js 和 Chrome。关闭其他私人记事本窗口。当前实验布局要求最右侧屏幕为 1920 × 1080，可用区域至少 1820 × 948，屏幕原点坐标非负。启动前请确认显示器编号。程序会复核布局和键鼠空闲状态，在 `.local/notepad` 新建空白文件，运行结束后保留编辑器供核对，修改不会自动保存。无痕浏览器直接从内存打开随仓库提供的 HTML，不访问实际物流网站。

从仓库根目录运行以下命令。请按本机情况调整显示器编号和浏览器位置。本次实测使用 Python 3.13.5、pywin32 308、psutil 5.9.0、Pillow 11.1.0、Node.js 22.23.3 和 Playwright 1.62.1。

```powershell
python -m pip install pywin32 psutil Pillow
npm install --no-save --no-package-lock --ignore-scripts playwright
$env:CHROME_PATH = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
$display = 6
python -I -B -X utf8 scripts/mission.py --display $display
```

上述检查只验证新编辑器、无痕上下文和页面观察，不点击、不输入、不调用模型。启动时松开键鼠。若出现异常窗口，请中止测试。

到[对应的 Windows 构建](https://github.com/weishuyue/SkydiveKit/actions/runs/49588691250)下载 **mission-planner-x64**，把 `mission.exe` 解压到 `.local/bin`。以下哈希仅适用于这份 `946920ca` 构建。也可审核源码后自行运行 `cargo build --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features --example mission`，使用自己核验过的程序和哈希。

**下面的命令会授权本轮真实输入和最多八次计费请求。** 密钥在本机遮罩输入。如果 Windows 凭据管理器已有 `SkydiveKit/DeepSeek/Flash` 普通凭据，附加 `--credential-manager` 即可。请勿在指令中放入密钥或个人信息。

```powershell
$sha = '8830102421aa965e880027c9236532581ed0c49743f9e75c20a04910bbfdc5df'
python -I -B -X utf8 scripts/mission.py --display $display --live --approve-lab --planner .local/bin/mission.exe --sha256 $sha --max-calls 8 --goal "请在网页查找包裹 NP-279 的取件码，只把取件码写入空白记事本。"
```

省略 `--goal` 可随机选择一个测试包裹。加上 `--seed` 和八位小写十六进制种子可复现同一布局。终端输出动作、用时和核验结果，不含私人窗口标题、原图、完整提示词或密钥。

## 保护范围与限制

- 键鼠介入或按 Esc 就停止后续输入，系统仍会正常接收用户操作。监听期间不记录按键内容。前台复核和系统输入无法保证原子性，已经发出的云端请求仍可能产生费用。禁止在敏感场景使用。
- 程序复核窗口身份、前台焦点、遮挡、物理坐标和页面状态。点击后等待页面版本变化及可信浏览器事件，输入时逐字符核对，最后再核对画面和完整文本。只有在未发送输入且动作格式错误或未命中按钮时，可以重新观察并另提议一次。结果不明的输入不会自动重试。
- 上传范围仅限 780 × 620 网页内容或记事本小块编辑区。其他网站、个人文档、剪贴板、终端、账号、发送和付款操作均不在授权范围内。异常终止后须重新启动。
- [观察接口](../scripts/mission_loop.py)将观察、受控执行和取消分开。当前按需取帧，未接入实时流和全双工模型。

离线验证使用模拟输入与测试数据，不需要密钥。

```powershell
python -B -m unittest discover -s tests -p "test_mission*.py"
node tests/dispatch.cjs
node tests/mission-evidence.cjs
cargo test --manifest-path src-tauri/Cargo.toml --locked --no-default-features --example mission
```

证据复核脚本会在无头浏览器中还原两个测试页面，用记录中的落点独立核对取件码。它不能重现当时的在线推理，也不能证明另一台电脑上的真实输入效果。
