# SkydiveKit · DSH 插件市场

[市场条目](data/plugins/weishuyue__SkydiveKit--plugins-dsh-skydivekit.yml) · [展示截图](../../plugins/dsh-skydivekit/screenshots.json) · [运行时安装与移除](../../scripts/dsh-preview/README.md)

在 Apple 芯片 Mac 上从 DSH 侧栏启动语音控制。普通话在本机转写，DeepSeek 根据指令和截图读屏、切换窗口、点击或输入。按 Esc 可结束会话。

市场条目指向主分支的 `plugins/dsh-skydivekit` 子包。从 0.50.0 起，GitHub 子包和 npm 包均包含桌面程序。第一次点启动时，插件通过 DSH 内置 Python 自动准备 Electron 和语音识别，需能访问 GitHub 和 PyPI。使用 DSH 转发时，截图会保存到本机 DSH 附件库。多步操作可能多次计费。

发布时先提交桌面源码，再运行 `bash scripts/dsh-preview/pack-npm.sh`。脚本从 HEAD 读取桌面源码，按锁文件安装生产依赖并更新插件目录的 `desktop.tar.gz`。每次更新桌面程序都要提升插件版本号并提交归档，运行时按桌面归档内容隔离，相同桌面内容的界面更新会复用安装。验证后只发布 `.local/npm/` 中对应版本的 tgz。

## 维护市场条目

按[目录贡献指南](https://github.com/awesome-dsh-plugin/awesome-dsh-plugin/blob/main/contributing.md)只提交 `data/plugins/` 下的 YAML 文件。图标和截图由本仓库提供。更新时检查插件清单、安装文档与截图地址，并用隔离的 DSH 配置验证打包结果。
