# Prepare an illustration for a website

[中文](#中文) · [Verified JPEG](alpine.jpg) · [Model actions](result.json) · [Scripted comparison](scripted.json)

> Resize the illustration to 1200 pixels wide, preserve the aspect ratio and use MozJPEG quality 85. Keep the file under 200 kB.

![Squoosh after a model-assisted run in a clean Chrome session](preview.jpg)

The screenshot shows the actual [Squoosh](https://squoosh.app/) editor, framed for the README. The [artwork](art.cjs) is an original seeded Canvas drawing. The browser driver loads a 2400 × 1500 PNG into a fresh headless Chrome context, sets the comparison view and reads the resulting JPEG directly from the editor's local output. No personal files, user tabs or system input are involved.

| Check | Input | Output |
| --- | ---: | ---: |
| Dimensions | 2400 × 1500 | 1200 × 750 |
| Bytes | 7,165,729 | 138,447 |
| Format | PNG | JPEG |

Run `node examples/squoosh/verify.cjs` from the repository root for a local check. It reads the JPEG frame dimensions, computes its SHA-256 and compares both run logs. It needs neither a browser nor a key.

The 98.1% reduction combines downscaling and lossy encoding. Results vary by image and encoder. This example runs from source and uses a separate browser driver. It does not add arbitrary website control to the Windows app or Harness.

## What the model did

The [v0.3.0 Rust planner](https://github.com/weishuyue/SkydiveKit/blob/v0.3.0/src-tauri/examples/mission.rs) sends the goal, brief action history and a fresh crop of the settings area to DeepSeek Flash. The model selects the next control using pixels. It gets no DOM selectors or hard-coded target coordinates. The driver checks the page, crop and actual hit target before clicking. Only the resize switch, width and quality fields can receive model clicks. The driver fills the two specified numbers and checks the result. Both modes use the same verifier.

In the [pictured run](result.json), the three proposals selected quality, resize and width in that order. The [repeat](repeat.json) selected the same controls at slightly different points. Both JPEGs matched the scripted output byte for byte. An [earlier trial](recovery.json) shows a rejected proposal followed by a successful re-observation. The log uses full-page coordinates, with each crop origin recorded. A null control means no click. Proposal timings include the worker invocation and exclude browser setup and encoding.

**Limitations.** During development, both the whole-page observation and a narrow vertical crop produced an out-of-bounds proposal for the allowed controls. With a settings-only view, one run succeeded directly and another missed a control. A later run recovered from a miss. In another trial two misses exhausted the budget after resize and width. The final version narrows the crop when only quality remains. The current runner allows one extra observation for a missed or repeated control and caps the run at four proposals. It stops on stale pixels or uncertain input. These are small examples on a live third-party site. Changes to the UI can invalidate them.

## Reproduce

Use Node.js 22 and Chrome. The example was tested with Playwright 1.62.1. Run from the repository root. The scripted version needs internet access to load Squoosh but never calls a model.

```powershell
npm install --no-save --no-package-lock --ignore-scripts playwright@1.62.1
$env:CHROME_PATH = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
node examples/squoosh/run.cjs --scripted
```

For the optional Windows model run, extract the [v0.3.0 archive](https://github.com/weishuyue/SkydiveKit/releases/download/v0.3.0/SkydiveKit-0.3.0-windows-x64.zip) after checking [its SHA-256](https://github.com/weishuyue/SkydiveKit/releases/download/v0.3.0/SHA256SUMS.txt). Set `SKYDIVEKIT_PLANNER` to the extracted `bin\mission.exe`. The example checks its pinned digest. Supply `DEEPSEEK_API_KEY` from a secret manager scoped to the process. Never put the key in a command, screenshot or issue. Only opt in if you agree to send the generated image crops and up to four potentially billable requests.

```powershell
node examples/squoosh/run.cjs --live
```

Open the new `test-results/squoosh-*` directory to inspect the output, unframed screenshot and log. The source artwork and site can render differently on other systems. Verify the included [file](alpine.jpg) with `Get-FileHash examples/squoosh/alpine.jpg -Algorithm SHA256` against `output.sha256` in the log.

## 中文

任务是把一张原创插画做成网页配图。要求等比缩放到 1200 像素宽，MozJPEG 画质 85，文件小于 200 kB。[实际导出的 JPEG](alpine.jpg) 是 1200 × 750，共 138,447 字节。体积减少 98.1% 同时来自缩小尺寸和有损压缩。截图来自真实 Squoosh 页面，外框用于文档排版。

该示例从源码单独运行。驱动在独立的无界面 Chrome 会话中载入[程序生成的图案](art.cjs)，调整对比视图。SkydiveKit 的 Rust 规划器把设置区截图交给 DeepSeek Flash，由模型选择控件。驱动只允许点击缩放开关、宽度和画质输入框，负责填入任务指定的数值、读取输出并核验文件。Windows 客户端和 Harness 仍按各自的授权范围运行。

[图中这次操作](result.json)里，模型依次选中画质、缩放和宽度，成品与[固定操作对照](scripted.json)的 SHA-256 一致。记录中的空值表示未点击。[同版复测](repeat.json)的落点略有区别，输出文件相同。[早期记录](recovery.json)展示了拦截点偏及重新观察的过程。早期两种截图范围和一次重复测试都发生过点偏。开发中有一次重新观察后成功，也有一次因两次点偏而提前停止。最终版本在只剩画质时缩小观察范围，只允许在未发送输入时多观察一次，最多四次提议。第三方页面变化可能导致失败。

在仓库根目录运行 `node examples/squoosh/verify.cjs` 可离线核对 JPEG 文件头、体积、摘要和操作记录。按上方命令安装依赖，先执行 `--scripted`，需要联网加载网页，无需模型密钥。在线版请使用指定的 v0.3.0 规划器并通过本机密钥管理器提供凭据。仅在同意向 DeepSeek 发送合成素材的设置区截图和最多四次可能计费的请求时使用 `--live`。结果保存在新的 `test-results/squoosh-*` 目录。
