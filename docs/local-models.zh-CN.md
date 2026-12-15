# 在 Windows 上测试本地视觉模型

[English](local-models.md) · [测试源码](../src-tauri/tests/local_vision.rs) · [视觉客户端](../src-tauri/src/vision.rs)

**交换红蓝矩形的位置后，模型还能指出指定颜色吗？** 这个实验只把程序生成的 640 × 360 测试图和简短指令交给本机 Ollama 服务。全程不截取桌面、不移动鼠标、不执行点击，也无需 API 密钥。下列模型均为实验候选，本文不预设任何型号能通过测试或完全装入显存。

## 选择一个模型

如果 Windows 电脑有 **8 GB 显存**，建议先试 `qwen3-vl:2b`，再单独测试 4B 作对照。也可用体积更小的社区版本检查兼容性。下表是 2026 年 12 月 15 日在模型库查到的下载体积。推理时还要考虑图像处理、上下文长度和其他程序占用的显存。[Ollama 文档](https://docs.ollama.com/context-length)说明了如何查看 CPU 与 GPU 的实际分配。

| Ollama 标签 | 上游模型卡 | 分发方与量化格式 | 下载体积 |
| --- | --- | --- | ---: |
| [`qwen3-vl:2b`](https://ollama.com/library/qwen3-vl:2b) | [Qwen3-VL-2B-Instruct](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct) | Ollama Library · Q4_K_M | 1.9 GB |
| [`qwen3-vl:4b`](https://ollama.com/library/qwen3-vl:4b) | [Qwen3-VL-4B-Instruct](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct) | Ollama Library · Q4_K_M | 3.3 GB |
| [`ahmadwaqar/smolvlm2-256m-video:q8_0`](https://ollama.com/ahmadwaqar/smolvlm2-256m-video:q8_0) | [HuggingFaceTB SmolVLM2-256M-Video-Instruct](https://huggingface.co/HuggingFaceTB/SmolVLM2-256M-Video-Instruct) | ahmadwaqar · Q8_0 | 279 MB |

三份上游模型卡均标注 [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0)。[Qwen 官方项目](https://github.com/QwenLM/Qwen3-VL)发布原始权重，Ollama Library 的两个量化版本也附带 Apache 2.0 许可文本。SmolVLM2 标签由社区账号 **ahmadwaqar** 发布，说明页注明 Apache 2.0，并指向上游模型和 [GGUF 转换版本](https://huggingface.co/ggml-org/SmolVLM2-256M-Video-Instruct-GGUF)。仅凭这些链接无法证明下载包与上游文件完全对应。SkydiveKit 不分发权重。重新分发前，请核对具体版本、许可和随附声明。

## 1. 启动本机服务

准备 [Windows 版 Ollama](https://docs.ollama.com/windows)、Rust 工具链和 Windows C++ 构建工具。Qwen 标签页注明 Ollama 最低版本为 0.12.7，请使用同时支持下方云功能开关的新版。如果托盘中的 Ollama 已占用 11434 端口，先退出该实例。

在 **PowerShell A** 中指定 D 盘的独立模型目录。配置只对当前进程及其子进程生效，原有缓存保留在原处。运行后保持该窗口开启。

```powershell
$env:OLLAMA_MODELS = 'D:\SkydiveKit\models'
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:OLLAMA_NO_CLOUD = '1'
$env:OLLAMA_CONTEXT_LENGTH = '4096'
New-Item -ItemType Directory -Force -Path $env:OLLAMA_MODELS | Out-Null
ollama serve
```

确认服务日志中出现 `Ollama cloud disabled: true`。若没有，请按 [Ollama 官方说明](https://docs.ollama.com/faq)检查配置并重启服务。这个开关会关闭 Ollama 云功能。首次下载模型和 Rust 依赖仍需联网。

## 2. 准备并核对模型

在仓库根目录打开 **PowerShell B**，从上表选定一个完整标签。联网完成模型下载和测试程序编译。若要比较其他模型，断网前替换标签并重复此步骤。

```powershell
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:SKYDIVE_TEST_MODEL = 'qwen3-vl:2b'
ollama --version
ollama pull $env:SKYDIVE_TEST_MODEL
if ($LASTEXITCODE -ne 0) { throw 'Model pull failed' }
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features --test local_vision --no-run
if ($LASTEXITCODE -ne 0) { throw 'Test build failed' }
```

确认监听端口的进程路径指向你安装的 Ollama。记录完整的[本地模型摘要](https://docs.ollama.com/api/tags)、量化格式和 Ollama 版本。标签对应的文件可能更新，复测时请与可信的既有摘要比对。[模型详情](https://docs.ollama.com/api-reference/show-model-details)应声明支持视觉，且没有远程模型或远程主机。

```powershell
$api = 'http://127.0.0.1:11434/api'
$tag = $env:SKYDIVE_TEST_MODEL
$listener = @(Get-NetTCPConnection -State Listen -LocalPort 11434)
if ($listener.Count -ne 1 -or $listener[0].LocalAddress -ne '127.0.0.1') {
    throw 'Expected a single loopback listener'
}
Get-Process -Id $listener[0].OwningProcess | Select-Object ProcessName, Path
$model = (Invoke-RestMethod "$api/tags").models | Where-Object { $_.name -eq $tag }
if (!$model) { throw 'Model missing from this server' }
$model | Select-Object name, digest, size, @{n='quant';e={$_.details.quantization_level}} | Format-List
$body = @{model=$tag} | ConvertTo-Json
$info = Invoke-RestMethod -Method Post -Uri "$api/show" -ContentType 'application/json' -Body $body
if ($null -ne $info.remote_host -or $null -ne $info.remote_model -or
    $info.capabilities -notcontains 'vision') { throw 'Expected a local vision model' }
$info.capabilities
```

如有检查未通过，请先停止测试。Rust 客户端只通过 `127.0.0.1:11434` 访问 Ollama，跳过代理、拒绝重定向，并在传图前检查模型元数据。仍需确认本机服务本身可信。

## 3. 断网运行合成图测试

断开外部网络，保留本机回环连接。若另有一台离线电脑，请在两端使用相同版本的 Ollama，停服后复制**完整模型目录**，包括 `manifests` 和 `blobs`。提前备好项目源码、Rust 工具链及匹配的 Cargo 依赖，再次按上文核对服务和摘要。PowerShell B 中保留已选模型变量。

```powershell
$env:CARGO_NET_OFFLINE = 'true'
cargo test --manifest-path src-tauri/Cargo.toml --release --no-default-features --test local_vision -- --ignored --exact local_vision_grounding --nocapture
$testExit = $LASTEXITCODE
ollama ps
if ($testExit -ne 0) { throw 'Inspect each trial before reporting results' }
```

确认测试框架显示实际运行了 **1 项**测试。第一次请求可能包含加载模型的时间。若测试结束后模型已卸载，可在推理期间运行 `ollama ps`，记录处理器分配和上下文长度。结束后在 PowerShell A 按 Ctrl+C 停止这个专用服务。

## 如何解读结果

- 两条英文指令要求定位红色，两条中文指令要求定位蓝色。每种颜色分别出现在左右两侧。建议坐标落进目标矩形就算命中，测试不计算与中心点的距离。
- `point` 是将模型返回的 0–1000 坐标转换为图像像素后的结果。返回非点击动作算未命中。`elapsed_ms` 包括本地模型检查、推理请求和解析响应，不含人工审核和真实键鼠输入。
- **4 次全部命中且服务错误为 0** 才通过。若尚未命中就累计遇到两次服务错误，测试可能提前中止。报告时应注明未完成。能描述图像的模型也可能无法给出可用坐标或合规动作。
- 即使 4/4，也只证明这四次定位建议通过。真实按钮是否响应、整个任务能否完成、用户能否中途打断，都需要另行验证。后续真机操作仍应由用户监督。
