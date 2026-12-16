# SkydiveKit 桌面语音预览版

适用于 Apple 芯片 Mac。已测试 DeepSeek Harness 0.2.2-rc.5。使用官方 DeepSeek API 需要有可用余额的密钥，不会更改 DSH 默认聊天模型。

## 从源码构建

已有完整 ZIP 的用户可直接跳到[安装](#安装)。从源码构建需要 Git、Node.js 22.13 或更高版本和 npm。运行以下命令后，脚本会在最后一行输出 ZIP 路径。

```sh
git clone https://github.com/weishuyue/SkydiveKit.git
cd SkydiveKit
bash scripts/dsh-preview/build.sh
```

## 安装

1. 把 DeepSeek Harness 安装到“应用程序”，至少打开一次。保存工作并按 ⌘Q 完全退出。
2. 准备 Node.js 22.13 或更高版本、npm，以及 Python 3.11 或 3.12。已有可用的 SkydiveKit X-ASR 时会复用它。
3. 完整解压 ZIP。可以先在解压目录运行 `zsh Install.command --check`。检查只核对文件及本机依赖。
4. 查看 `Install.command` 后双击运行，或在该目录的终端执行 `zsh Install.command`。首次安装会从 npm、GitHub 和 Python 包仓库下载运行时依赖及语音模型。按系统提示将官方密钥保存在 macOS 钥匙串。已保存的密钥会自动复用。
5. 重新打开 DSH，在左侧“新会话”下方选择 **SkydiveKit**（0.47.0 预览版入口在右侧栏）。确认显示“直连 DeepSeek 官方 API”，点 **启动**，按系统提示允许麦克风、屏幕录制和辅助功能。如系统要求重启，保存工作后按 ⌘Q 再打开。

## 试用

看到“正在聆听”后先说“打开计算器”。也可以打开不含隐私内容的页面，问“这个窗口里有什么”。等待操作时可以开口打断。说“停止”、按 Esc 或点 **停止** 可结束会话，已执行的操作无法撤销。

语音在本机转写。复杂请求可能向 DeepSeek 发送转写文字、会话上下文和选定显示器截图，API 可能计费。官方直连不经过 DSH 附件库。请先收起敏感信息。首次使用建议选择“每次确认”。在“无需确认”下，发送、删除和付款也可能直接执行。上一条指令失败时先检查实际结果，插件不会自动重放。

## 更新与移除

安装器把独立桌面运行时和语音模型放在 `~/.dsh/local-plugins/`，并保留旧运行时。更新请使用新版完整压缩包。单独的 tgz 只包含 DSH 插件。

先停止语音，在 DSH 的插件管理页移除 dsh-skydivekit 并重启。若不再使用，可在钥匙串访问中删除 SkydiveKit 的 DeepSeek 条目，并从上述目录移除对应的 skydivekit-desktop、skydivekit-desktop-*、skydivekit-asr-v1、skydivekit-use-keychain 和 dsh-skydivekit-*.tgz。请保留其他插件和 DSH 配置文件。

[源码与许可证](https://github.com/weishuyue/SkydiveKit/tree/main) · 桌面运行时基于 [OpenSky](https://github.com/saadkamal/opensky) 的 MIT 授权代码，见 desktop/LICENSE。
