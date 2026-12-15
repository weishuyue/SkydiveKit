// Only these in-memory documents can load. No listener, user profile or site scripts.
import { createRequire } from 'node:module';

const origin = 'https://library.skydive.test';
const search = '/search?q=' + encodeURIComponent('潮汐');
const layout = (title, html) => `<!doctype html><html lang="zh-CN">
<meta charset="utf-8"><title>${title} · 云帆</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f2f5f9;color:#102951;
font:18px/1.55 system-ui,sans-serif}header{background:#102951;color:white;
display:flex;justify-content:space-between;align-items:center;height:72px;
padding:0 42px;font-weight:600;font-size:22px}small{font-weight:500;color:#9fe9df;font-size:16px}
main{margin:32px 44px}h1{font-size:29px;margin:0 0 20px}p{color:#45617e;margin:6px 0}
article,form{background:white;border:1px solid #dae5ef;border-radius:16px;padding:26px;
display:flex;justify-content:space-between;align-items:center;gap:16px;margin-bottom:16px}
article b{font-size:22px}button,a,input{font:600 20px system-ui;border-radius:10px;
height:58px;width:154px;display:grid;place-items:center;background:#205cbb;color:white;
border:0;text-decoration:none}input{width:332px;border:2px solid #7594b8;background:white;
color:#102951;padding:0 16px;outline:none;caret-color:transparent}
form{justify-content:center;padding:46px}section{height:610px;border-radius:16px;
padding:32px;background:#d0f2ee}
section p{margin:8px 0 16px}footer{color:#087761;font-size:21px}
</style>
<header>云帆资料库 <small>本地演练 · ${title}</small></header><main>${html}</main></html>`;

const pages = new Map([
  ['/', layout('首页', `<h1>在馆藏中查找</h1>
    <form action="/search"><input id="query" name="q" aria-label="关键词" placeholder="输入关键词" autocomplete="off" maxlength="2">
    <button id="search">搜索</button></form><p>热门主题　海洋科学　·　天文学　·　自然观察</p>`)],
  [search, layout('检索结果', `<h1>“潮汐” 的搜索结果</h1>
    <article><div><b>潮汐观测手册</b><p>野外记录与测量方法</p></div><a href="/manual">查看详情</a></article>
    <article><div><b>潮汐图谱</b><p>近岸水位与月相变化</p></div><a id="detail" href="/atlas">查看详情</a></article>`)],
  ['/atlas', layout('图书详情', `<h1>潮汐图谱</h1>
    <section><b>内容简介</b><p>从一天中的水位变化出发，了解月相和潮差之间的关系。</p>
    <b>目录</b><p>01　海岸的节奏<br>02　从月相看大潮与小潮<br>03　绘制潮位曲线</p>
    <p>向下滚动，在页面底部加入书架 ↓</p></section>
    <article><div><b>潮汐图谱</b><p>海洋科学 · 图解读本</p></div><a id="save" href="/shelf">加入书架</a></article>`)],
  ['/shelf', layout('我的书架', `<h1>我的书架</h1><article><div><b id="book">潮汐图谱</b>
    <p>近岸水位与月相变化</p></div><footer>✓ 已加入书架</footer></article><p>本次演练结束后清空。</p>`)],
]);

const paths = ['/', '/', search, '/atlas', '/atlas', '/shelf'];
const ids = ['query', 'search', 'detail', null, 'save'];
export const actions = ['输入「潮汐」', '点击「搜索」', '点击《潮汐图谱》的「查看详情」', '向下滚动一屏', '点击「加入书架」'];
export const viewport = { width: 800, height: 480 };

export async function openLibrary(signal) {
  const { chromium } = createRequire(import.meta.url)('playwright');
  // Do not pass the DSH credential or project environment to Chrome.
  const env = Object.fromEntries(['PATH','HOME','TMPDIR','TEMP','SystemRoot','LANG'].filter(k => process.env[k])
    .map(k => [k, process.env[k]]));
  const browser = await chromium.launch({ env, executablePath: process.env.CHROME_PATH || undefined,
    timeout: 12000, chromiumSandbox: true });
  const close = () => browser.close().catch(() => {});
  const abort = () => { void close(); };
  signal.addEventListener('abort', abort, { once: true });
  try {
    signal.throwIfAborted();
    const context = await browser.newContext({ viewport, locale: 'zh-CN', serviceWorkers: 'block',
      acceptDownloads: false, javaScriptEnabled: false });
    await context.route('**/*', route => {
      const req = route.request();
      const body = pages.get(req.url().slice(origin.length));
      if (req.method() !== 'GET' || !req.url().startsWith(origin + '/') || !body ||
          req.resourceType() !== 'document') return route.abort();
      return route.fulfill({ body, contentType: 'text/html; charset=utf-8',
        headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'" } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(3500);
    await page.goto(origin + '/');
    return {
      async snapshot(step) {
        if (page.url() !== origin + paths[step] || context.pages().length !== 1) throw Error('unexpected page');
        const valid = await page.evaluate(i => {
          if (i < 2) return document.querySelector('#query')?.value === (i === 1 ? '潮汐' : '');
          if (i === 2) return document.querySelector('#detail')?.closest('article').querySelector('b').textContent === '潮汐图谱';
          if (i === 5) return document.querySelector('#book')?.textContent === '潮汐图谱' &&
            document.querySelector('footer')?.textContent === '✓ 已加入书架';
          const rect = document.querySelector('#save').getBoundingClientRect();
          return i === 3 ? scrollY === 0 && rect.top >= innerHeight :
            scrollY > 0 && rect.top >= 0 && rect.bottom <= innerHeight;
        }, step);
        if (!valid) throw Error('unexpected state');
        return (await page.screenshot({ caret: 'hide' })).toString('base64');
      },
      async local(step) {
        if (step === 3) return { kind: 'scroll' };
        const box = await page.locator('#' + ids[step]).boundingBox();
        return { kind: step === 0 ? 'type' : 'click',
          x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
      },
      hit(step, action) {
        if (step === 3) return action.kind === 'scroll';
        return page.evaluate(({ x, y, id }) => document.elementFromPoint(x, y)?.id === id,
          { x: action.x, y: action.y, id: ids[step] });
      },
      async perform(step, { x, y }) {
        if (step === 3) {
          await page.mouse.move(400, 240);
          await page.mouse.wheel(0, viewport.height);
          // Wheel dispatch returns before Chromium has finished scrolling.
          const until = performance.now() + 3000;
          while (!await page.evaluate(() => document.querySelector('#save').getBoundingClientRect().bottom <= innerHeight)) {
            if (performance.now() > until) throw Error('scroll failed');
            await new Promise(resolve => setTimeout(resolve, 30));
          }
        } else if (step === 0) {
          await page.mouse.click(x, y);
          if (!await page.evaluate(() => document.activeElement?.id === 'query')) throw Error('lost focus');
          signal.throwIfAborted();
          await page.keyboard.insertText('潮汐');
        } else {
          await Promise.all([page.waitForURL(origin + paths[step + 1]), page.mouse.click(x, y)]);
        }
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
