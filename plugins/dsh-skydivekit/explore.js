import { createReader } from './reader.js';
import { openSandbox } from './sandbox.js';

const origin = 'https://explore.skydive.test';
export const maxMoves = 6;

const page = (title, body) => `<!doctype html><html lang="zh"><meta charset="utf-8">
<style>*{box-sizing:border-box}body{background:#edf6f3;color:#12364b;margin:0;font:20px system-ui}
main{margin:30px 54px}header{padding:22px 54px;background:#12364b;color:#acf1da}
h1{font-size:32px;margin:22px 0}a,details,article{display:block;background:white;color:#164f59;text-decoration:none;
border-radius:12px;margin:14px 0;padding:20px 24px}summary{cursor:pointer}p{color:#244678}
small{font-size:16px;opacity:.8}</style>
<header>青屿自然中心　 /　 访客指南</header><main><h1>${title}</h1>${body}</main></html>`;
const sample = {
  '/': page('你想了解什么？', '<a href="/visit">参观与交通</a><a href="/events">活动与课程</a><a href="/help">失物招领</a>'),
  '/visit': page('参观与交通', '<article>园区每天 09:00 开放</article><a href="/">返回首页</a>'),
  '/help': page('失物招领', '<article>请联系一楼服务台</article><a href="/">返回首页</a>'),
  '/events': page('本月活动', '<details><summary>周六 · 海岸徒步</summary><p>集合地点为白塔广场。</p></details>' +
    '<details><summary>周日 · 星空摄影课</summary><p>星空摄影课在北岸天文台集合。</p></details>'),
};

export function readSite(raw) {
  if (typeof raw !== 'string' || raw.length > 100000) throw Error('missing or oversized site');
  const data = JSON.parse(raw);
  if (!data || Array.isArray(data) || !Object.hasOwn(data, '/') || Object.keys(data).length > 24) {
    throw Error('invalid site');
  }
  for (const [path, html] of Object.entries(data)) {
    if (!/^\/[a-zA-Z0-9_./-]{0,95}$/.test(path) || path.includes('//') ||
        new URL(path, origin).pathname !== path || typeof html !== 'string' || !html.trim()) throw Error('bad page');
  }
  return data;
}

// Executed in the offline tab. Keep destination paths and element identity
// on the host. A clipped/covered text node cannot be cited as evidence.
function observe(paths) {
  if (document.querySelector('base,iframe,object,embed,meta[http-equiv="refresh" i],input,select,textarea,[contenteditable]')) {
    throw Error('unsupported page');
  }
  const ids = window.skydiveNodes ??= { map: new WeakMap(), next: 0 };
  function identity(el) {
    if (!ids.map.has(el)) ids.map.set(el, ++ids.next);
    return ids.map.get(el);
  }
  const shown = el => !el.closest('[hidden],[inert],[aria-hidden=true],[aria-disabled=true]') &&
    el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
  const inside = r => r.width > 0 && r.height > 0 && r.left >= 0 && r.right <= innerWidth &&
    r.top >= 0 && r.bottom <= innerHeight;
  const box = (el, r) => {
    if (!inside(r)) return false;
    const y = (r.top + r.bottom) / 2;
    return [.05, .5, .95].every(f => el.contains(document.elementFromPoint(r.left + r.width * f, y)));
  };
  const clean = s => s.replace(/\s+/gu, ' ').trim();
  const lines = [], controls = [];
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const el = node.parentElement;
    const text = clean(node.nodeValue);
    if (!text || text.length > 240 || !shown(el)) continue;
    const style = getComputedStyle(el);
    if (parseFloat(style.fontSize) < 8 || style.webkitTextFillColor === 'rgba(0, 0, 0, 0)') continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    const rects = Array.from(range.getClientRects()).filter(r => r.width > 0);
    if (!rects.length || !rects.every(r => box(el, r))) continue;
    lines.push({ ref: 't' + (lines.length + 1), text, node });
    if (lines.length === 60) break;
  }
  for (const el of document.querySelectorAll('a[href],details:not([open]) > summary')) {
    if (!shown(el) || el.closest('form,button') || el.querySelector('a,button,input') || el.hasAttribute('onclick')) continue;
    const rect = el.getBoundingClientRect();
    if (!box(el, rect)) continue;
    const label = clean(lines.filter(line => el.contains(line.node)).map(line => line.text).join(' ')).slice(0, 90);
    if (!label) continue;
    const item = { id: identity(el), x: Math.floor(rect.left + rect.width / 2),
      y: Math.floor(rect.top + rect.height / 2), label };
    if (el.tagName === 'A') {
      if (el.target && el.target !== '_self' || el.hasAttribute('download') || el.hasAttribute('ping') ||
          !paths.includes(el.pathname) || el.href !== location.origin + el.pathname ||
          el.pathname === location.pathname) continue;
      controls.push({ ...item, kind: 'link', path: el.pathname });
    } else if (!el.parentElement.name && el === el.parentElement.querySelector('summary')) {
      controls.push({ ...item, kind: 'expand' });
    }
    if (controls.length === 36) break;
  }
  const expanded = [...document.querySelectorAll('details[open] > summary')].map(identity);
  const max = document.scrollingElement.scrollHeight - innerHeight;
  return { path: location.pathname, y: scrollY, max, controls, expanded,
    lines: lines.map(({ ref, text }) => ({ ref, text })) };
}

export function openExplorer(signal, mode, address) {
  if (mode === 'public') {
    const reader = createReader(address);
    return openSandbox(signal, origin, reader.documentFor, async (tab, context, close) => {
      await reader.prepare(tab, '/', signal);
      await tab.reload({ waitUntil: 'domcontentloaded' });
      return explorerDriver(tab, context, close, signal, reader.paths, reader);
    });
  }
  const pages = mode === 'provided' ? readSite(process.env.SKYDIVEKIT_SITE) : sample;
  return openSandbox(signal, origin, path => Object.hasOwn(pages, path) ? pages[path] : undefined,
    (tab, context, close) => explorerDriver(tab, context, close, signal, Object.keys(pages)));
}

export function explorerDriver(tab, context, close, signal, paths, reader) {
  const stack = [];
  return {
    async snapshot() {
      if (context.pages().length !== 1 || tab.frames().length !== 1) throw Error('unexpected tab');
      const view = await tab.evaluate(observe, paths);
      if (!paths.includes(view.path) || tab.url() !== origin + view.path) throw Error('unexpected URL');
      if (reader) view.source = reader.source(view.path);
      view.back = stack.at(-1) ?? null;
      const png = (await tab.screenshot({ caret: 'hide' })).toString('base64');
      return { view, png };
    },
    async hit(choice) {
      if (!['link', 'expand'].includes(choice.kind)) return true;
      return tab.evaluate(({ x, y, id }) => {
        const el = document.elementFromPoint(x, y)?.closest('a,summary');
        return el && window.skydiveNodes.map.get(el) === id;
      }, choice);
    },
    async perform(choice) {
      signal.throwIfAborted();
      if (choice.kind === 'back') {
        if (!stack.length || stack.at(-1) !== choice.path) throw Error('invalid history');
        await tab.goBack({ waitUntil: 'domcontentloaded' });
        stack.pop();
      } else if (choice.kind === 'scroll') {
        await tab.evaluate(y => window.scrollTo({ top: y, behavior: 'instant' }), choice.target);
      } else if (choice.kind === 'link' || choice.kind === 'expand') {
        const from = new URL(tab.url()).pathname;
        if (reader && choice.kind === 'link') {
          await reader.prepare(tab, choice.path, signal);
          signal.throwIfAborted();
          if (!await this.hit(choice)) throw Error('stale target');
        }
        await tab.mouse.click(choice.x, choice.y);
        if (choice.kind === 'link') {
          await tab.waitForURL(origin + choice.path, { waitUntil: 'domcontentloaded' });
          stack.push(from);
        }
        await tab.mouse.move(0, 0);
      } else throw Error('unsupported move');
    },
    close,
  };
}

export function available(view, used, step) {
  if (step >= maxMoves) return [];
  const items = [...view.controls];
  for (const sign of [1, -1]) {
    const target = Math.min(view.max, Math.max(0, view.y + sign * 360));
    if (target !== view.y) items.push({ kind: 'scroll', target, label: sign > 0 ? '向下滚动' : '向上滚动' });
  }
  if (view.back) items.push({ kind: 'back', path: view.back, label: '返回上一页' });
  return items.map(c => ({ ...c, key: JSON.stringify([view.path, c.kind, c.path ?? c.target ?? c.id,
    c.kind === 'scroll' ? view.y : null]) })).filter(c => !used.has(c.key))
    .map((c, i) => ({ ...c, ref: 'a' + (i + 1) }));
}

export function publicActions(choices) {
  return choices.map(({ ref, kind, label, x, y }) => ({ ref, kind, label, x, y }));
}

export function verifyMove(choice, before, after) {
  if (choice.kind === 'link' || choice.kind === 'back') {
    if (before.path !== after.path && choice.path === after.path &&
        (choice.kind !== 'link' || after.back === before.path)) return;
  } else if (before.path === after.path) {
    if (choice.kind === 'scroll' && before.y !== after.y && after.y === choice.target) return;
    if (choice.kind === 'expand' && after.expanded.includes(choice.id) &&
        after.expanded.length === before.expanded.length + 1 &&
        before.expanded.every(id => after.expanded.includes(id))) return;
  }
  throw Error('unexpected transition');
}

export function resolveStep(reply, view, choices) {
  if (!reply) return { done: true, stopped: true };
  if (reply.kind === 'answer') {
    const evidence = view.lines.find(line => line.ref === reply.ref);
    if (!evidence || !evidence.text.includes(reply.text)) throw Error('unverified answer');
    return { done: true, answer: reply.text, evidence: evidence.text };
  }
  const choice = choices.find(c => c.ref === reply.ref);
  if (reply.kind !== 'use' || !choice) throw Error('invalid selection');
  return { choice, action: { kind: choice.kind, ref: choice.ref, x: choice.x, y: choice.y } };
}
