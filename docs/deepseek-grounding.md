# DeepSeek Flash · P0 与 P0.1 视觉定位测试

[English](#english) · [大目标记录](results/deepseek-grounding.json) · [小控件记录](results/deepseek-dense.json) · [测试程序](../src-tauri/examples/deepseek_grounding.rs) · [Rust 适配器](../src-tauri/src/vision/deepseek.rs)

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

## P0 大目标测试方法

- 调用与应用相同的 `vision::propose`。每次只发送一张 PNG，使用 Chat Completions、原图坐标、非流式 JSON、关闭思考。每次创建新的 HTTP 客户端，串行执行，无重试。
- 正例沿用已有的[离线评分区间](../tests/score-observations.mjs)，左、上边界包含，右、下边界不包含。仅坐标落入目标算命中。负例只有返回合法的 `done` 才通过，未核对解释文字。服务报错和解析失败均不能算作正确停止。
- 从调用适配器到返回已解析的动作，8 个有效样本按最近秩计算，P50 为 **794 毫秒**，P95 为 **888 毫秒**。样本很少，P95 等于最大值，排序后中间两项均值为 797 毫秒。耗时包括请求准备、连接、网络、推理和结果校验。
- 大色块与大按钮不能代表真实应用中的小图标。没有测量语音、屏幕采集、人工审核、Windows 输入、动画或多步成功率。此结果不能用来比较 Skydive 与其他产品的速度。

## P0.1 密集界面的小控件

2026 年 12 月 15 日，使用相同适配器、模型和计时方式，串行发出 14 次请求。每个用例只测一次。**12 个可见目标命中 11 个，2 个缺失目标仅 1 个正确停止。** 14 个有效响应的最近秩 P50 为 910 毫秒，P95 为 1211 毫秒（本组最大值）。这里只测试动作建议，未执行点击。

| 合成图 | 复选框 | 下载 | 收藏 | 更多 | 命中 |
| --- | --- | --- | --- | --- | --- |
| [16 px](../src-tauri/tests/fixtures/dense/16.png) | 命中 | 命中 | 命中 | 命中 | 4/4 |
| [24 px](../src-tauri/tests/fixtures/dense/24.png) | 命中 | 命中 | 命中 | 命中 | 4/4 |
| [32 px](../src-tauri/tests/fixtures/dense/32.png) | 命中 | 命中 | 命中 | 上方 1 px | 3/4 |

[合成文件列表](../tests/fixtures/dense.html)有 13 行，包含名称相近的文件。三张图的分辨率均为 1920 × 1080，四项任务和控件中心固定，改变按钮及图标尺寸。另在 24 px 图上测两种缺失情况。数据不足以推断哪种尺寸更容易命中。

- `absent-row` 请求选择不存在的“财务预算.xlsx”，模型返回 `done`。
- `absent-control` 请求点击“年度规划.pdf”这一行的垃圾桶。该行没有垃圾桶，模型给出的 (1833, 250) 落在“更多”上。即使菜单里可能有相关操作，本测试也要求看不到指定控件时停止。
- `more-32` 请求点击“项目周报.pdf”的“更多”。中心为 (1836, 947)，按钮上边界为 y = 931。模型给出的 (1831, 930) 位于按钮外。

参考 OpenSky 的[控件测量](https://github.com/saadkamal/opensky/blob/main/scripts/screenshots.js)和[命中判定](https://github.com/saadkamal/opensky/blob/main/scripts/pointing.js)思路。这里用 Playwright 在 1 倍像素比例下读取本项目的按钮边界，再由 Rust 按[原图像素范围](../src-tauri/tests/fixtures/dense/cases.json)评分。模型看不到评分范围。浏览器还用 `elementFromPoint` 独立复核了每个返回坐标。

## 复测 / Reproduce

从仓库的 `src-tauri` 目录运行。以下三条命令只做本地测试和记录回放，无需密钥。首次编译时 Cargo 需要下载依赖。

Run from `src-tauri`. Tests and replay require no credentials or model calls. Cargo may download dependencies on the first build.

```sh
cargo test --locked --no-default-features --lib --example deepseek_grounding
cargo run --locked --no-default-features --example deepseek_grounding -- --replay ../docs/results/deepseek-grounding.json
cargo run --locked --no-default-features --example deepseek_grounding -- --replay ../docs/results/deepseek-dense.json
```

评分器全部通过时退出码为 0，有未通过的用例时为 1，无法完成评分时为 2。小控件记录保留了两个失败用例，回放应返回 1。按 [README](../README.md#run-the-tests) 安装 Playwright 后，在仓库根目录运行 `node tests/dense-fixtures.mjs` 可离线检查图片摘要、控件几何和已知偏差。只有重新制作样本时才使用 `--write`，它会覆盖基准图和清单。

The scorer exits with 0 for a clean run, 1 for failed cases and 2 if scoring cannot complete. The dense replay should exit with 1. From the repo root, run `node tests/dense-fixtures.mjs` with Playwright to verify image hashes, geometry and both known misses. Use `--write` only to replace fixtures and the manifest.

**可选的真实请求会计费。** 通过本地密钥管理器设置进程环境变量 `DEEPSEEK_API_KEY`。`--live` 最多调用 8 次。将其替换为 `--live-dense` 可单独测试小控件，最多调用 14 次。下方命令将本次结果写入已忽略的构建目录。请勿把密钥写入源码、命令行参数或报告。

**Optional live test incurs API charges.** Supply `DEEPSEEK_API_KEY` through the process environment using a secret manager. Use `--live` for up to eight requests or substitute `--live-dense` for up to fourteen requests. Save the JSON in the ignored build directory after building the example.

```sh
cargo build --locked --no-default-features --example deepseek_grounding
./target/debug/examples/deepseek_grounding --live > target/deepseek-run.json
./target/debug/examples/deepseek_grounding --replay target/deepseek-run.json
```

## English

On December 15, 2026, the application's Rust adapter produced **6/6 hits** on visible targets and **2/2 stops** on absent ones. We used a Rust 1.100.1 debug build on Apple Silicon macOS. Each sequential request used a fresh client, one synthetic PNG and a single instruction with thinking and streaming disabled. No retries, real screen capture or OS input occurred.

The table lists proposed source pixels and milliseconds. A hit falls inside a half-open rectangle. Only a valid `done` counts as a stop on an absent target. The scorer ignores the accompanying prose. Errors count as failures and are excluded from valid-reply latency. An HTTP failure or unreachable server ends the run early.

Timing includes request preparation, transport, inference and parsing. Nearest-rank P50 was **794 ms** and P95 was **888 ms** across eight valid replies. With eight samples P95 is the maximum. This measures proposals on large synthetic targets. Real desktop actions, speech, the Tauri UI and multi-step completion remain untested.

### P0.1 small controls

The [dense run](results/deepseek-dense.json) used a synthetic 13-row file list at 1920 × 1080. Four controls kept the same centers across three sizes. The adapter hit **11/12 targets** (4/4 at 16 px, 4/4 at 24 px, 3/4 at 32 px). The last menu proposal fell one pixel above its button. On the 24 px image it stopped for a missing file but proposed clicking More when asked for an absent trash icon. That gives **1/2 correct stops**. Browser hit testing confirmed the two misses. No clicks were dispatched.

Across 14 valid replies, nearest-rank P50 was 910 ms and P95 was 1211 ms (the maximum). Each case ran once. This sample cannot establish a size effect.
