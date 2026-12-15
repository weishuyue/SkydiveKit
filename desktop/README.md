# SkydiveKit Desktop

本目录基于 [OpenSky 0.7.0](https://github.com/saadkamal/opensky/tree/a838a07d1c24d1f1a445f79e7a1f7fa44fb6ddb8) 的 Electron 应用，保留原应用、图标、运行时测试和 [MIT 许可](LICENSE)。应用使用独立的本机配置目录。这里不包含上游网站、宣传视频、基准数据和发布工作流。

请在本目录用 Node.js 22.13 以上版本运行。首次安装需获取 Electron 运行时。

```sh
npm ci --ignore-scripts
node node_modules/electron/install.js
npm test
npm run smoke
```

浮动栏会面向当前前台程序。启用语音会访问麦克风，复杂请求会把主屏幕图像和指令发送到所选模型。请先收起敏感内容。Esc 可中断，已提交的动作无法撤回。
