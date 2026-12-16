# SkydiveKit · DSH 插件市场

[市场条目](data/plugins/weishuyue__SkydiveKit--plugins-dsh-skydivekit.yml) · [展示截图](../../plugins/dsh-skydivekit/screenshots.json) · [运行时安装与移除](../../scripts/dsh-preview/README.md)

在 Apple 芯片 Mac 上从 DSH 侧栏启动语音控制。普通话在本机转写，DeepSeek 根据指令和截图读屏、切换窗口、点击或输入。按 Esc 可结束会话。

市场条目指向主分支的 `plugins/dsh-skydivekit` 子包。市场安装只提供 DSH 插件。首次使用请按安装指南构建完整 ZIP，安装配套桌面运行时和语音识别。完整安装器使用 macOS 钥匙串中的 DeepSeek 官方 API 密钥，多步任务可能多次计费。若选择 DSH 转发，提交的截图还会保存在本机 DSH 附件库。

## 维护市场条目

按[目录贡献指南](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md)只提交 `data/plugins/` 下的 YAML 文件。图标和截图由本仓库提供。更新时检查插件清单、安装文档与截图地址，并用隔离的 DSH 配置验证打包结果。
