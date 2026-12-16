# DSH 市场收录材料

[预览版下载](https://github.com/weishuyue/SkydiveKit/releases/tag/dsh-v0.47.0) · [安装与卸载](../../scripts/dsh-preview/README.md) · [实测记录](../desktop-acceptance.zh-CN.md)

## 展示信息

**SkydiveKit · DeepSeek 桌面语音**
在 DSH 侧栏点启动，用普通话打开应用、读屏、切换窗口和输入文字。语音在 Mac 上转写。说“停止”、点击停止或按 Esc 即可结束会话。

支持 Apple 芯片 Mac，已测试 DeepSeek Harness 0.2.2-rc.5。首次使用请下载 ZIP 安装桌面运行时、语音识别和插件。tgz 适用于已有匹配运行时的用户。直连模式使用保存在 macOS 钥匙串中的 DeepSeek 官方 API 密钥，复杂命令会发送文字和屏幕图像，可能计费。仅安装 tgz 时默认使用 DSH 转发，提交的截图会写入本机 DSH 附件库。

## 投稿前核对

- [目录条目](data/plugins/weishuyue__SkydiveKit--plugins-dsh-skydivekit.yml) 含中英文介绍、版本链接、[180 像素图标](icon-180.png)和插件安装包。类别为 voice。
- 对照[目录贡献指南](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md)，确认仓库创建满一天、已添加 dsh-plugin 主题，默认分支的 plugins/dsh-skydivekit/package.json 可读并且提供 dsh.bundle。当前仅在开发分支和预览标签提供该插件。标签可用于预览，不能代替目录对默认分支的检查。
- 确认预览版已公开，下载后核对 SHA256SUMS。需要更新版本时同时更新标签、图标和安装包地址。
- 准备正式投稿时，仅向目录的 data/plugins/ 增加上面的 YAML 文件。不要提交本机配置和测试日志。此目录仅备稿，尚未申请收录。
