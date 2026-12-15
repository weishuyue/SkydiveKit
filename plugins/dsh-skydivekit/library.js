// Only these in-memory documents can load. No listener, user profile or site scripts.
import { books } from './goals.js';
import { createRequire } from 'node:module';

const origin = 'https://library.skydive.test';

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
a.link{background:#dce9ff;color:#174c99;width:196px;height:46px;font-size:18px}#back{float:right}
section p{margin:8px 0 16px}footer{color:#087761;font-size:21px}
</style>
<header>云帆资料库 <small>本地演练 · ${title}</small></header><main>${html}</main></html>`;

const queryPath = topic => '/search?q=' + encodeURIComponent(topic);
const detailPath = id => '/book/' + id;
const shelfPath = id => '/shelf/' + id;
const pages = new Map([['/', layout('首页', `<h1>在馆藏中查找</h1>
  <form action="/search"><input id="query" name="q" aria-label="关键词" placeholder="输入关键词" autocomplete="off" maxlength="2">
  <button id="search">搜索</button></form>
  <a class="link" id="hot" href="${queryPath('星空')}">热门检索 · 星空</a>`)]]);
for (const topic of new Set(books.map(book => book.topic))) {
  const rows = books.filter(b => b.topic === topic).map(b =>
    `<article><div><b>${b.title}</b><p>${b.about}</p></div>
      <a id="${b.id}" href="${detailPath(b.id)}">查看详情</a></article>`);
  pages.set(queryPath(topic), layout('检索结果', `<h1>“${topic}” 的搜索结果</h1>${rows.join('')}`));
}
for (const b of books) {
  pages.set(detailPath(b.id), layout('图书详情', `<a class="link" id="back" href="${queryPath(b.topic)}">返回结果</a>
    <h1>${b.title}</h1><section><b>内容简介</b><p>${b.about}</p>
    <b>主题</b><p>${b.topic} · 自然观察</p><p>向下滚动，在页面底部加入书架 ↓</p></section>
    <article><div><b>${b.title}</b><p>${b.about}</p></div><a id="save" href="${shelfPath(b.id)}">加入书架</a></article>`));
  pages.set(shelfPath(b.id), layout('我的书架', `<h1>我的书架</h1><article><div><b id="book">${b.title}</b>
    <p>${b.about}</p></div><footer>✓ 已加入书架</footer></article><p>本次演练结束后清空。</p>`));
}

async function observe(page) {
  const path = page.url().slice(origin.length);
  if (!page.url().startsWith(origin + '/') || !pages.has(path)) throw Error('unknown page');
  if (path === '/') {
    const query = await page.locator('#query').inputValue();
    const shortcut = await page.locator('#hot').innerText() === '热门检索 · 星空' ? '星空' : null;
    return { page: 'home', query, shortcut };
  }
  if (path.startsWith('/search?')) {
    const query = new URL(page.url()).searchParams.get('q');
    const rows = await page.locator('article').evaluateAll(nodes => nodes.map(row => ({
      id: row.querySelector('a').id, title: row.querySelector('b').textContent,
    })));
    const expected = books.filter(b => b.topic === query);
    if (rows.length !== expected.length || !expected.every(b =>
      rows.some(row => row.title === b.title && row.id === b.id))) throw Error('wrong results');
    return { page: 'results', query, results: rows.map(r => r.id) };
  }
  if (path.startsWith('/book/')) {
    const state = await page.evaluate(() => {
      const save = document.querySelector('#save').getBoundingClientRect();
      const back = document.querySelector('#back').getBoundingClientRect();
      return { title: document.querySelector('h1').textContent, canReturn: back.top >= 0 && back.bottom <= innerHeight,
        canSave: save.top >= 0 && save.bottom <= innerHeight, below: save.top >= innerHeight };
    });
    const book = books.find(b => b.title === state.title);
    if (!book || await page.locator('article b').innerText() !== book.title ||
        await page.locator('#save').getAttribute('href') !== shelfPath(book.id)) throw Error('wrong detail');
    return { page: 'detail', book: book.id, ...state };
  }
  const book = books.find(b => path === shelfPath(b.id));
  if (!book || await page.locator('#book').innerText() !== book.title ||
      await page.locator('footer').innerText() !== '✓ 已加入书架') throw Error('unexpected shelf');
  return { page: 'shelf', book: book.id };
}

export const viewport = { width: 800, height: 480 };

export async function openLibrary(signal, { divert = false } = {}) {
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
      const path = req.url().slice(origin.length);
      let body = pages.get(path);
      if (req.method() !== 'GET' || !req.url().startsWith(origin + '/') || !body ||
          req.resourceType() !== 'document') return route.abort();
      // Optional exercise: serve the wrong same-topic document once.
      if (divert && path.startsWith('/book/')) {
        divert = false;
        const requested = books.find(b => path === detailPath(b.id));
        const other = books.find(b => b.topic === requested.topic && b.id !== requested.id);
        body = pages.get(detailPath(other.id));
      }
      return route.fulfill({ body, contentType: 'text/html; charset=utf-8',
        headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'" } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(3500);
    await page.goto(origin + '/');
    return {
      async snapshot() {
        if (context.pages().length !== 1) throw Error('extra page');
        const view = await observe(page);
        const png = (await page.screenshot({ caret: 'hide' })).toString('base64');
        return { view, png };
      },
      async local(choice) {
        if (choice.kind === 'scroll') return { kind: 'scroll' };
        const box = await page.locator('#' + choice.id).boundingBox();
        return { kind: choice.kind,
          x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
      },
      hit(choice, action) {
        if (choice.kind !== action.kind) return false;
        if (choice.kind === 'scroll') return true;
        return page.evaluate(({ x, y, id }) => document.elementFromPoint(x, y)?.id === id,
          { x: action.x, y: action.y, id: choice.id });
      },
      async perform(choice, { x, y }, goal) {
        if (choice.kind === 'scroll') {
          await page.mouse.move(400, 240);
          await page.mouse.wheel(0, viewport.height);
          // Wheel dispatch returns before Chromium has finished scrolling.
          const until = performance.now() + 3000;
          while (!await page.evaluate(() => document.querySelector('#save').getBoundingClientRect().bottom <= innerHeight)) {
            if (performance.now() > until) throw Error('scroll failed');
            await new Promise(resolve => setTimeout(resolve, 30));
          }
        } else if (choice.kind === 'type') {
          await page.mouse.click(x, y);
          if (!await page.evaluate(() => document.activeElement?.id === 'query')) throw Error('lost focus');
          signal.throwIfAborted();
          await page.keyboard.insertText(goal.topic);
        } else {
          const path = choice.id === 'save' ? shelfPath(goal.book.id) :
            choice.id === goal.book?.id ? detailPath(choice.id) : queryPath(goal.topic);
          await Promise.all([page.waitForURL(origin + path), page.mouse.click(x, y)]);
        }
      },
      close,
    };
  } catch (error) {
    await close();
    throw error;
  }
}
