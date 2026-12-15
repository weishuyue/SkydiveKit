# Windows 实测记录

## Windows 首个预览版

- **真实记事本，固定指令 4/4。** [b03c4c9a 的 Rust 测试](https://github.com/weishuyue/SkydiveKit/actions/runs/49571764937)依次点击编辑区、输入中文、退格、补标点，逐步检查新截图和编辑器的实际文本。[操作与失败记录](notepad.md) · [实测动作](results/notepad-manual.json)。
- **真实 OCR 点击，1/1。** 在 `fcde822a` 上，驱动逐像素核验 800 × 200 独立测试窗口。Windows OCR 给出 (209, 95)，目标窗口在该点收到了鼠标按下和抬起。单次截图核验 18.721 毫秒、定位 194.436 毫秒、从开始分发至收到回执 32.975 毫秒。测试预先限定了可点击区域。
- **独立 DeepSeek Flash 接口。** 8 次合成图请求均返回 HTTP 200，6 个目标位置命中，2 个缺失目标均返回停止，中位耗时 443 毫秒。[观测记录](results/deepseek-synthetic.json)来自独立客户端。桌面安装包直接调用模型并执行的整条链路尚未实测通过。

[English](validation.md) · [Windows 原始样本](results/windows.json) · [本地视觉模型样本](results/smolvlm2.json) · [浏览器评测](benchmark.md)

Windows 驱动在一次完整运行中按预设坐标执行了 **15 个动作，逐项验证通过**。本地 SmolVLM2 组合在 **4 次目标定位中均未命中**。两项测试分别回答驱动能否准确执行给定动作，以及模型能否自行找出正确坐标。

Windows 程序由 GitHub Actions 使用 MSVC 编译为 release 版本，2026 年 12 月 15 日在本机 Windows x64 上运行。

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
