// No public connection. Use a real Chrome tab and an in-memory HTTP substitute.
import assert from 'node:assert/strict';
import { createReader } from '../plugins/dsh-skydivekit/reader.js';
import { openSandbox } from '../plugins/dsh-skydivekit/sandbox.js';
import { explorerDriver, available, verifyMove } from '../plugins/dsh-skydivekit/explore.js';

const base = 'https://docs.example.org/guide/';
const fetched = [];
const reader = createReader(base, async href => {
  fetched.push(href);
  return href === base ? `<!doctype html><meta http-equiv="refresh" content="0;url=https://elsewhere.example/">
    <script>document.write('脚本内容')</script><style>p{display:none}</style>
    <main><h1>文档索引</h1><form><input value="不应保留">表单</form>
    <div hidden>不可见</div><p>可读内容与 &lt;em&gt; 标记</p>
    <a href="../outside.html">越界</a>
    <a href="https://elsewhere.example/">站外</a>
    <a download href="data.html">下载</a><a href="info.html?key=1">查询</a>
    <p><a href="info.html#section">阅读 <b>详情</b></a></p>
    <p><a href="./info.html">重复来源</a></p>
    <a href="other.html"><h2>另一章<span style="opacity:0">不可见</span></h2></a>
    <img src="https://elsewhere.example/file.png"><iframe src="https://elsewhere.example/"></iframe></main>` :
    '<main><p>下一班车于 <strong>17:13</strong> 发车。</p></main>';
}, base);
const signal = new AbortController().signal;
const app = await openSandbox(signal, 'https://explore.skydive.test', reader.documentFor, async (tab, context, close) => {
  await reader.prepare(tab, '/', signal);
  await tab.reload();
  const rendered = await tab.content();
  assert.doesNotMatch(rendered, /<script|<iframe|<input|<img|<em>|elsewhere|脚本内容|不可见|表单|http-equiv/);
  return explorerDriver(tab, context, close, signal, reader.paths, reader);
});
try {
  const first = (await app.snapshot()).view;
  assert.equal(first.source, base);
  assert.deepEqual(fetched, [base]);
  assert.deepEqual(first.controls.map(c => c.label), ['阅读 详情', '另一章']);
  const [link] = available(first, new Set(), 0);
  await app.perform(link);
  const second = (await app.snapshot()).view;
  verifyMove(link, first, second);
  assert.equal(second.source, base + 'info.html');
  assert.deepEqual(second.lines, [{ ref: 't1', text: '下一班车于 17:13 发车。' }]);
  const back = available(second, new Set(), 1).find(a => a.kind === 'back');
  await app.perform(back);
  const returned = (await app.snapshot()).view;
  verifyMove(back, second, returned);
  assert.equal(returned.source, base);
  assert.deepEqual(fetched, [base, base + 'info.html']);
  console.log('Reader verified inert extraction, link scope, source, inline text, navigation and cached back.');
} finally {
  await app.close();
}
