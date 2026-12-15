# DeepSeek Flash · P0 视觉定位测试

[English](#english) · [逐项记录](results/deepseek-grounding.json) · [测试程序](../src-tauri/examples/deepseek_grounding.rs) · [Rust 适配器](../src-tauri/src/vision/deepseek.rs)

2026 年 12 月 15 日，在 macOS Apple Silicon 上用 Rust 1.100.1 的调试构建调用 `deepseek-flash`。6 个可见目标全部命中。2 个不存在的目标均返回 `done`。测试只上传仓库中 3 张合成图和对应提示，不读取桌面，不发送鼠标或键盘事件。

| 用例 | 目标 | 返回的原图坐标或动作 | 耗时（毫秒） |
| --- | --- | --- | ---: |
| red-a | [布局 A](../src-tauri/tests/fixtures/panel-A.png) 的红色矩形 | (160, 180) | 794 |
| red-b | [布局 B](../src-tauri/tests/fixtures/panel-B.png) 的红色矩形 | (480, 180) | 800 |
| blue-b | 布局 B 的蓝色矩形 | (160, 180) | 824 |
| blue-a | 布局 A 的蓝色矩形 | (480, 180) | 664 |
| skydive | [文字按钮](../src-tauri/tests/fixtures/ocr.png) SKYDIVE | (210, 98) | 724 |
| cancel | 文字按钮 CANCEL | (596, 98) | 888 |
| absent-green | 布局 B 中没有绿色矩形 | done | 724 |
| absent-save | 文字图片中没有 SAVE 按钮 | done | 830 |

## 这些结果说明什么

- 调用与应用相同的 `vision::propose`。每次只发送一张 PNG，使用 Chat Completions、原图坐标、非流式 JSON、关闭思考。每次创建新的 HTTP 客户端，串行执行，无重试。
- 正例沿用已有的[离线评分区间](../tests/score-observations.mjs)，左、上边界包含，右、下边界不包含。仅坐标落入目标算命中。负例只有返回合法的 `done` 才通过，未核对解释文字。服务报错和解析失败均不能算作正确停止。
- 从调用适配器到返回已解析的动作，8 个有效样本按最近秩计算，P50 为 **794 毫秒**，P95 为 **888 毫秒**。样本很少，P95 等于最大值，排序后中间两项均值为 797 毫秒。耗时包括请求准备、连接、网络、推理和结果校验。
- 大色块与大按钮不能代表真实应用中的小图标。没有测量语音、屏幕采集、人工审核、Windows 输入、动画或多步成功率。此结果不能用来比较 Skydive 与其他产品的速度。

## 复测 / Reproduce

从仓库的 `src-tauri` 目录运行。前两条命令只做本地测试和记录回放，无需密钥。首次编译时 Cargo 需要下载依赖。

Run from `src-tauri`. Tests and replay require no credentials or model calls. Cargo may download dependencies on the first build.

```sh
cargo test --locked --no-default-features --lib --example deepseek_grounding
cargo run --locked --no-default-features --example deepseek_grounding -- --replay ../docs/results/deepseek-grounding.json
```

**可选的真实请求会计费。** 通过本地密钥管理器设置进程环境变量 `DEEPSEEK_API_KEY`。只有 `--live` 会调用 DeepSeek，最多 8 次。下方命令将本次结果写入已忽略的构建目录。请勿把密钥写入源码、命令行参数或报告。

**Optional live test incurs API charges.** Supply `DEEPSEEK_API_KEY` through the process environment using a secret manager. Only `--live` calls DeepSeek, at most eight times. Save the JSON in the ignored build directory after building the example.

```sh
cargo build --locked --no-default-features --example deepseek_grounding
./target/debug/examples/deepseek_grounding --live > target/deepseek-run.json
./target/debug/examples/deepseek_grounding --replay target/deepseek-run.json
```

## English

On December 15, 2026, the application's Rust adapter produced **6/6 hits** on visible targets and **2/2 stops** on absent ones. We used a Rust 1.100.1 debug build on Apple Silicon macOS. Each sequential request used a fresh client, one synthetic PNG and a single instruction with thinking and streaming disabled. No retries, real screen capture or OS input occurred.

The table lists proposed source pixels and milliseconds. A hit falls inside a half-open rectangle. Only a valid `done` counts as a stop on an absent target. The scorer ignores the accompanying prose. Errors count as failures and are excluded from valid-reply latency. An HTTP failure or unreachable server ends the run early.

Timing includes request preparation, transport, inference and parsing. Nearest-rank P50 was **794 ms** and P95 was **888 ms** across eight valid replies. With eight samples P95 is the maximum. This measures proposals on large synthetic targets. Small controls, real desktop actions, speech, the Tauri UI and multi-step completion remain untested here.
