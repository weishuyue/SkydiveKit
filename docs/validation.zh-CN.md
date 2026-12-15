# Windows 实测记录

[English](validation.md) · [Windows 原始样本](results/windows.json) · [本地视觉模型样本](results/smolvlm2.json) · [浏览器评测](benchmark.md)

## Windows 首个预览版 · 2026 年 12 月 15 日

### Windows 发行版直连 DeepSeek Flash

在 Windows x64 上运行[公开发布的程序](https://github.com/weishuyue/SkydiveKit/releases/tag/v0.1.0-preview.1)。测试时通过桌面自动化操作 Tauri 界面，核对每张预览图、勾选单次上传，检查模型建议位置后点击“仅批准一次”。每次请求都使用新的实时截图，审批不复用。下表仅记录这台机器上的具体尝试。

| 任务 | 独立核验 | 发行版回读 |
| --- | --- | --- |
| [本地算术网页](lab/calculator.html) 计算 19 + 23 | 等号收到一次浏览器标记为可信的点击，结果为 42 | 输入后回读失败，应用提示检查目标，未重复操作 |
| 新页面计算 44 − 17 | 等号收到一次可信点击，结果为 27 | 新截图显示 27 |
| Windows 自带计算器计算 7 的平方 | 首次因窗口或画面变化拦截，计算器仍为 7 | 重新截图并单独批准后，应用回读和计算器均显示 49 |

网页另有一次因遮挡在上传前被拦截。成功测试时，本地辅助程序仅在专用目标获得前台焦点期间让它保持置顶。重新截取系统计算器前，还将鼠标移到了目标窗口外。早期失败的具体原因未确定，应用的检查始终开启。**如果已发送输入但无法回读，请先检查目标，避免重复操作。** [逐次记录](results/desktop-deepseek.json)

复现网页测试时，在空白浏览器配置中打开[独立 HTML](lab/calculator.html)，默认显示加法。在本地网址末尾加 `#subtract` 可测试减法。本地文件地址可能包含用户名，请用全屏模式隐藏地址栏。上传前核对完整画面，再要求只点击一次等号，检查结果和输入次数。

下列 Rust 实机测试采用单独的预授权测试策略，使用 GitHub Actions 以 MSVC 编译的发布版测试程序。

### DeepSeek Flash 操作记事本

[`b03c4c9a` 的测试程序](https://github.com/weishuyue/SkydiveKit/actions/runs/49571764937)在线调用模型，**四步全部通过**。每次请求前，监督程序将实时截取的 1076 × 496 编辑区与已审核的参考图比对。测试程序每步单独给出指令，`deepseek-flash` 依次提议点击 (538, 248)、输入 `你好世界`、按退格键、输入 `！`。收到提议分别用时 751、435、531 和 486 毫秒。每步执行后再次截图，并独立回读编辑控件，依次得到空文本、`你好世界`、`你好世`、`你好世！`。此次未测试自主规划。

[固定动作对照组](results/notepad-manual.json)未调用模型，同样完成四步。两次测试中，编辑区在首次点击前均已有焦点。[复现方法与早期失败记录](notepad.md) · [在线测试记录](results/notepad-deepseek.json) · [GIF](notepad-deepseek.gif) · [MP4](notepad-deepseek.mp4)

### Windows 按钮点击回执

在 `fcde822a` 版本上，Rust 测试程序截取了显示合成图的 800 × 200 独立窗口，逐像素核对参考图。[两次在线调用 DeepSeek](results/deepseek-button.json) 都建议点击 `SKYDIVE` 按钮上的 (210, 100)。测试要求鼠标按下和抬起的实际坐标都与提议完全一致。

| 测试 | 提议耗时 | 窗口记录 | 坐标严格核验 |
| --- | ---: | --- | --- |
| 第一次 | 698.540 毫秒 | 在正确按钮上按下，坐标为 (213, 120) | 失败 |
| 第二次，使用新窗口并等待空闲 | 610.308 毫秒 | 按下和抬起均在 (210, 100)，从开始分发到收到回执用时 22.087 毫秒 | 通过 |

这两次观察不足以判定首次偏差的原因，也无法据此推断点击可靠性。

**Windows OCR 独立测试。** 同一构建核对了 800 × 200 测试窗口与参考图。Windows OCR 在预先批准的区域内选中 (209, 95)，窗口在该点收到了按下和抬起事件。截图核验用时 18.721 毫秒，定位用时 194.436 毫秒，从开始分发至收到回执用时 32.975 毫秒。

## 在临时窗口中发送真实输入

在 `63b502eb` 版本中，测试子进程在前台创建了一个客户区为 888 × 442 的窗口，内含两个文本框。测试程序预设并批准动作。每轮点击下方文本框、输入 `Skydive 你好Z`、按退格键，连续五轮，每一步都核对控件状态。另一次检查在批准退格后主动改动文本，驱动拒绝了过期动作，改动后的文本保持原样。

| 15 个动作的计时间隔 | P50 | P95 |
| --- | ---: | ---: |
| 首次截图 | 32.367 毫秒 | 93.472 毫秒 |
| 从提交动作到输入分发返回 | 55.232 毫秒 | 181.697 毫秒 |
| 从提交动作到核对控件状态 | 146.169 毫秒 | 379.689 毫秒 |

后两项从同一时刻计时，核对控件状态的耗时已包含输入分发。它们均不含首次截图、模型推理和人工审核时间。分位数采用最近秩法，在这个样本量下，P95 等于最大值。

**此前有三次启动未进入输入测试。** 初版窗口握手两次超时。修复握手后，隐藏启动时又有一次未就绪。改用正常前台子进程后完成了上述测试。15/15 只统计当次运行内的动作，无法据此推断启动成功率、其他应用的执行效果或失焦时的可靠性。

## 启动与文字定位

- 在 `8cae79f` 版本中，三次隐藏运行 `--smoke-test` 分别耗时 **2,793、1,872 和 1,708 毫秒**。计时从启动进程开始，覆盖 WebView 初始化、Rust 就绪回调和进程退出，包含关闭开销，未测量首帧可见时间。
- 在 `9470607b` 版本中，Windows OCR 对同一张 [800 × 200 合成图](../src-tauri/tests/fixtures/ocr.png)重复定位五次，均在 **(209, 95)** 找到 `SKYDIVE`。P50 为 **106.062 毫秒**，P95 为 **183.369 毫秒**。不存在的标签也被拒绝。该测试只产生坐标建议，未点击控件。五次重复反映了该布局下的一致性。

## 合成图片上的视觉定位

**DeepSeek Flash 独立接口测试。** 8 次合成图请求均返回 HTTP 200，6 个目标位置命中，2 个缺失目标均返回停止，中位耗时 443 毫秒。[观测记录](results/deepseek-synthetic.json)来自独立客户端，未测试 Windows 输入。

**本地 Ollama** 的 [Rust 测试](../src-tauri/tests/local_vision.rs)使用 `ahmadwaqar/smolvlm2-256m-video:q8_0`，在两种 640 × 360 布局中定位红色或蓝色矩形。英文和中文指令各两条。四次请求均未出现服务错误，但返回坐标都是 **(0, 0)**，全部落在目标之外，未达到四次命中的测试要求。四次适配器调用分别耗时 9,559、6,653、819 和 987 毫秒。这个小样本结果只适用于此次模型、适配器和提示词的组合。

**GPT-6.1 Terra 的离线记录** 来自当前 Codex 会话中的独立子代理。它只看了[布局 A](../src-tauri/tests/fixtures/panel-A.png)、[布局 B](../src-tauri/tests/fixtures/panel-B.png) 和 OCR 合成图，在一次回复中给出六个建议。[记录中的六个坐标](../tests/terra-observations.json)均在目标矩形内。[离线评分脚本](../tests/score-observations.mjs)核对图片尺寸、动作格式和坐标范围，未走 Responses API，未发送 Win32 输入。这里没有测量 Terra 的速度，两项结果也不支持横向排名。

## 复测方法

从仓库根目录开始。用 Node.js 重算已保存回复的得分。Windows 测试需要 MSVC 版 Rust 工具链、WebView2 和 Windows OCR 语言包。如需复现历史记录，请使用上文对应版本。

```powershell
node tests/score-observations.mjs
Set-Location src-tauri
cargo test --release --locked --no-default-features --test local_ocr -- --ignored --exact local_ocr_fixture --nocapture
cargo build --release --locked
1..3 | ForEach-Object {
  (Measure-Command { Start-Process .\target\release\skydivekit.exe -ArgumentList '--smoke-test' -WindowStyle Hidden -Wait }).TotalMilliseconds
}
```

复测本地视觉模型时，先确保指定模型已安装，本地 Ollama 正在 `127.0.0.1:11434` 运行。在 `src-tauri` 下运行以下命令。测试只发送生成的图片。

```powershell
$env:SKYDIVE_TEST_MODEL = 'ahmadwaqar/smolvlm2-256m-video:q8_0'
cargo test --release --locked --no-default-features --test local_vision -- --ignored --exact local_vision_grounding --nocapture
```

**下方可选测试会发送真实鼠标和键盘事件。** 请在可交互的 Windows 会话中运行，让[临时测试窗口](../src-tauri/tests/windows_fixture.rs)获得并保持前台焦点。可按 Esc 取消。在 `src-tauri` 下运行并查看每个动作的日志。

```powershell
cargo test --release --locked --no-default-features --test windows_fixture -- --ignored --exact supervised_windows_fixture --nocapture --test-threads=1
```
