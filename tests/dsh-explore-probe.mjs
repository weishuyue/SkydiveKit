// Exercise the real offline Chrome driver with adversarial synthetic markup.
import assert from 'node:assert/strict';
import { openSandbox } from '../plugins/dsh-skydivekit/sandbox.js';
import { explorerDriver, available, verifyMove } from '../plugins/dsh-skydivekit/explore.js';

const pages = {
  '/': `<!doctype html><style>
    a,summary{display:block;padding:5px}body{font:20px system-ui}
    </style><body>
    <a href="https://example.org/">外站</a>
    <a href="/two" download>下载</a>
    <a href="/two" target="_blank">弹出窗口</a>
    <a href="/unknown">未提供的路径</a>
    <a href="/two"><span style="opacity:0">隐形字</span>站内链接</a>
    <p hidden>隐藏内容</p><p style="color:transparent">透明内容</p>
    <details><summary>查看</summary><div>第一个答案</div></details>
    <details><summary>查看</summary><div>第二个答案</div></details>
    <div style="height:600px"></div>屏幕外的文字`,
  '/two': '<p>第二页</p>',
};
const { signal } = new AbortController();
const { driver, page } = await openSandbox(signal, 'https://explore.skydive.test', p => pages[p],
  (page, context, close) => ({ page, driver: explorerDriver(page, context, close, signal, Object.keys(pages)) }));
try {
  const { view } = await driver.snapshot();
  assert.deepEqual(view.controls.map(c => c.label), ['站内链接', '查看', '查看']);
  assert.deepEqual(view.lines.map(l => l.text), ['外站', '下载', '弹出窗口', '未提供的路径', '站内链接', '查看', '查看']);
  const [link, first, second] = available(view, new Set(), 0);
  assert.ok(await driver.hit(second));
  await driver.perform(second);
  const after = (await driver.snapshot()).view;
  verifyMove(second, view, after);
  assert.throws(() => verifyMove(first, view, after));
  assert.ok(after.lines.some(l => l.text === '第二个答案'));
  assert.ok(!after.lines.some(l => l.text === '第一个答案'));
  assert.equal(available(after, new Set([second.key]), 1).find(c => c.kind === 'expand').id, first.id);
  assert.ok(await driver.hit(link));
  const beforeSwap = await driver.snapshot();
  await page.evaluate(() => {
    const el = document.querySelector('a:last-of-type');
    el.replaceWith(el.cloneNode(true));
  });
  const swapped = await driver.snapshot();
  assert.equal(swapped.png === beforeSwap.png, true);
  assert.ok(!await driver.hit(link));
  assert.notEqual(swapped.view.controls[0].id, link.id);
  console.log('Offline Chrome passed link filtering, visibility, duplicate labels and identical-pixel replacement.');
} finally {
  await driver.close();
}
