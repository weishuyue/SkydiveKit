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

## DeepSeek

用 `npm start` 启动。首次连接选择 DeepSeek Flash，使用环境变量 `DEEPSEEK_API_KEY` 或在连接设置中输入密钥并保存到系统密钥库。默认关闭自动监听。模型按需接收屏幕图像与指令，使用 `desktop` 工具执行动作。上一个动作的截图在下一次请求前移除。运行 `node scripts/check-deepseek.js` 用两张合成图测试真实 DeepSeek API，最多两次请求，可能计费。
