# Test a local vision model on Windows

[简体中文](local-models.zh-CN.md) · [Test source](../src-tauri/tests/local_vision.rs) · [Vision client](../src-tauri/src/vision.rs)

**Can the model point to a colored rectangle when the two colors swap sides?** This experiment sends only synthetic 640 × 360 images and short instructions to a local Ollama server. It never captures the desktop, moves the cursor or submits a click. No API key is needed. These are candidate models. This guide makes no claim that a particular model passes or fits entirely in GPU memory.

## Pick one model

On a Windows machine with **8 GB of VRAM**, start with `qwen3-vl:2b`. Try 4B separately for comparison, or the much smaller community package to check compatibility. The sizes below come from the registry on 2026-12-15. Runtime memory also depends on image processing, context length and other GPU users. [Ollama explains how to check GPU offloading](https://docs.ollama.com/context-length).

| Ollama tag | Upstream model card | Distribution and quantization | Download |
| --- | --- | --- | ---: |
| [`qwen3-vl:2b`](https://ollama.com/library/qwen3-vl:2b) | [Qwen3-VL-2B-Instruct](https://huggingface.co/Qwen/Qwen3-VL-2B-Instruct) | Ollama Library · Q4_K_M | 1.9 GB |
| [`qwen3-vl:4b`](https://ollama.com/library/qwen3-vl:4b) | [Qwen3-VL-4B-Instruct](https://huggingface.co/Qwen/Qwen3-VL-4B-Instruct) | Ollama Library · Q4_K_M | 3.3 GB |
| [`ahmadwaqar/smolvlm2-256m-video:q8_0`](https://ollama.com/ahmadwaqar/smolvlm2-256m-video:q8_0) | [HuggingFaceTB SmolVLM2-256M-Video-Instruct](https://huggingface.co/HuggingFaceTB/SmolVLM2-256M-Video-Instruct) | ahmadwaqar · Q8_0 | 279 MB |

All three upstream cards list [Apache 2.0](https://www.apache.org/licenses/LICENSE-2.0). The [Qwen project](https://github.com/QwenLM/Qwen3-VL) publishes the original Qwen checkpoints. The two Ollama Library entries are quantized packages and include Apache 2.0 license text. The SmolVLM2 tag was published by **ahmadwaqar**, a community account. Its description cites the upstream model and a [GGUF conversion](https://huggingface.co/ggml-org/SmolVLM2-256M-Video-Instruct-GGUF) and declares Apache 2.0. Those links alone cannot authenticate the packaged bytes. SkydiveKit distributes no weights. Check the exact revision and its notices before redistribution.

## 1. Start the local server

Use [Ollama for Windows](https://docs.ollama.com/windows) and a Rust toolchain with the Windows C++ build tools. The Qwen registry lists Ollama 0.12.7 as its minimum. Use a current build supporting the cloud switch below. Quit the Ollama tray app first if it already owns port 11434.

In **PowerShell A**, point the server at a dedicated directory on D. These settings apply to this process and its children. They leave existing caches in place. Keep this terminal open.

```powershell
$env:OLLAMA_MODELS = 'D:\SkydiveKit\models'
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:OLLAMA_NO_CLOUD = '1'
$env:OLLAMA_CONTEXT_LENGTH = '4096'
New-Item -ItemType Directory -Force -Path $env:OLLAMA_MODELS | Out-Null
ollama serve
```

Check for `Ollama cloud disabled: true` in the server log. If it is missing, resolve the [cloud setting](https://docs.ollama.com/faq) and restart before testing. This switch disables Ollama cloud features. The initial model and Rust dependency downloads still need internet access.

## 2. Prepare and check the model

In **PowerShell B** at the repository root, choose one exact tag from the table. Pull and build while online. To compare another model, change the tag and repeat this step before disconnecting.

```powershell
$env:OLLAMA_HOST = '127.0.0.1:11434'
$env:SKYDIVE_TEST_MODEL = 'qwen3-vl:2b'
ollama --version
ollama pull $env:SKYDIVE_TEST_MODEL
if ($LASTEXITCODE -ne 0) { throw 'Model pull failed' }
cargo test --manifest-path src-tauri/Cargo.toml --locked --release --no-default-features --test local_vision --no-run
if ($LASTEXITCODE -ne 0) { throw 'Test build failed' }
```

Verify the listening process is your Ollama executable. Record the full [local model digest](https://docs.ollama.com/api/tags), quantization and Ollama version. Tags can change. Compare the digest with a trusted prior record when repeating a run. The [model details](https://docs.ollama.com/api-reference/show-model-details) must advertise vision and contain no remote model or host.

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

If either check fails, stop here. The Rust client uses only `127.0.0.1:11434` for Ollama, bypasses proxies, refuses redirects and checks the model metadata before sending image bytes. A local server still needs to be trustworthy.

## 3. Run the synthetic test offline

Disconnect external networking while keeping loopback available. For a separate offline machine, prepare the same Ollama version, copy the **whole** model directory including `manifests` and `blobs` while the server is stopped, and stage the project, Rust toolchain and matching Cargo dependencies. Repeat the checks above and compare digests. Use the same model variable in PowerShell B.

```powershell
$env:CARGO_NET_OFFLINE = 'true'
cargo test --manifest-path src-tauri/Cargo.toml --release --no-default-features --test local_vision -- --ignored --exact local_vision_grounding --nocapture
$testExit = $LASTEXITCODE
ollama ps
if ($testExit -ne 0) { throw 'Inspect each trial before reporting results' }
```

Check that the harness says it ran **one** test. The first call may load the model. Run `ollama ps` during inference if it is no longer resident when the test finishes. Record its processor split and context length with the results. To stop the dedicated server, press Ctrl+C in PowerShell A.

## How to interpret the output

- Two English prompts target red. Two Chinese prompts target blue. Each color appears on both sides. A hit is any proposed point **inside** the intended rectangle. The test does not measure distance from its center.
- `point` is in image pixels after conversion from the model’s 0–1000 grid. A non-click counts as a miss. `elapsed_ms` includes local model checks, the inference request and response parsing. It excludes human review and desktop input.
- Passing requires **4/4 hits and zero provider errors**. Two provider errors before any hit can stop the test early. Report incomplete runs as incomplete. A vision-capable model may describe the image yet fail to return usable coordinates or a valid action.
- Even 4/4 establishes only these four proposals. The test never checks whether a real control changed, whether a workflow completed or how an agent handles interruptions. Keep any later desktop experiment supervised.
