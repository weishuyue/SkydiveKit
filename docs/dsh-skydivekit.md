# DSH 插件首轮验证 · 2026 年 12 月 16 日

[使用说明](../plugins/dsh-skydivekit/README.md) · [合成截图](../src-tauri/tests/fixtures/dense/24.png) · [原图评分范围](../src-tauri/tests/fixtures/dense/cases.json) · [逐项记录](results/dsh-skydivekit.json)

macOS，DeepSeek Harness 0.2.2-rc.5，Node 24.21.0。将 `dsh-skydivekit@0.1.0` 的本地 tgz 安装进临时 Web 配置。测试通过宿主的命令注册表、图片附件服务和 `deepseek-official` 路由调用 `deepseek-flash`。会话日志使用内存替身。未接入常用 profile，未自动化浏览器输入框，未操作真实桌面。

| 24 px 用例 | 结果 | 命令耗时（毫秒） |
| --- | --- | ---: |
| 设计规范复选框 | (354, 305) 命中 | 2511 |
| 访谈提纲下载 | (1786, 598) 命中 | 1348 |
| 设计规范备份收藏 | (1738, 825) 命中 | 1894 |
| 项目周报更多 | (1835, 942) 命中 | 1626 |
| 不存在的文件 | 首轮停止 | 737 |
| 年度规划旁不存在的垃圾桶 | 首轮停止 | 504 |

每个用例运行一次，耗时从调用 `ctx.commands.execute` 到返回结果，包含图片准入和一至两次推理。四个可见目标都通过两次检查，建议点位于 Playwright 测得的按钮范围。两个负例在首次查询时停止。模型异常与解析错误不会计为正确停止。

[上一轮](deepseek-grounding.md)在同图同任务中曾把“更多”当成垃圾桶。这一轮未复现。两轮更换了接口、提示词和调用流程，且本轮两个负例均未进入第二次核对，无法据此确定二次核对的收益。两次同模型调用仍可能一致地选错目标。离线测试单独验证了第一次给出错误点、第二次拒绝时不输出坐标的逻辑。

## 复现

按[插件文档](../plugins/dsh-skydivekit/README.md)从仓库根目录生成安装包。以下首条命令离线回放并测试异常路径，第二条在临时 DSH Web 宿主中检查安装和命令。第三条需要在本地安全配置 DEEPSEEK_API_KEY，会向 DeepSeek 发送合成图和任务，最多十二次模型调用，可能计费。

```sh
node --test tests/dsh-skydivekit.test.mjs
node tests/dsh-smoke.mjs --packed
node tests/dsh-smoke.mjs --packed --live-dense
```
