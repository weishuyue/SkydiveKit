import { createRequire } from 'node:module';
import { isDeepStrictEqual } from 'node:util';

export const size = { width: 960, height: 600 };

// The page contributes data, never a selector or executable code. Keep element
// handles in this document so a lookalike replacement cannot inherit approval.
function inspect() {
  if (document.querySelector('input[type=password],input[autocomplete*="cc-"],input[autocomplete="one-time-code"]')) {
    throw Error('sensitive form');
  }
  const nodes = [], controls = [];
  const clean = value => (value || '').replace(/[\p{C}\s]+/gu, ' ').trim().slice(0, 90);
  const candidates = 'a[href],button,input,textarea,summary,[role=button],[role=tab],[role=switch]';
  for (const el of document.querySelectorAll(candidates)) {
    if (!(el instanceof HTMLElement) || !el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
        el.closest('[hidden],[inert],[aria-hidden=true],[aria-disabled=true]') || el.matches(':disabled') ||
        el.hasAttribute('download') || el.hasAttribute('ping')) continue;
    if (el.tagName === 'A' && (el.origin !== location.origin || (el.target && el.target !== '_self'))) continue;
    if (el.tagName === 'BUTTON' && el.form && el.type !== 'button') continue;
    if (el.tagName === 'INPUT' && !['text', 'search', 'button', 'checkbox', 'radio'].includes(el.type)) continue;
    const field = el.tagName === 'TEXTAREA' || (el.tagName === 'INPUT' && ['text', 'search'].includes(el.type));
    if (field && el.readOnly) continue;
    const rect = el.getBoundingClientRect();
    const x = Math.floor(rect.left + rect.width / 2), y = Math.floor(rect.top + rect.height / 2);
    if (rect.width < 5 || rect.height < 5 || x < 0 || y < 0 || x >= innerWidth || y >= innerHeight ||
        document.elementFromPoint(x, y)?.closest(candidates) !== el) continue;
    const label = clean(el.getAttribute('aria-label') || el.labels?.[0]?.innerText || el.placeholder ||
      el.innerText || el.title || (el.type === 'button' && el.value) || el.getAttribute('name'));
    if (!label) continue;
    const kind = field ? 'type' : 'click';
    const role = el.getAttribute('role') || (el.tagName === 'BUTTON' ? 'button' : el.type || el.tagName);
    controls.push({ ref: 'c' + (nodes.length + 1), kind, role, label, x, y,
      checked: el.checked ?? el.getAttribute('aria-checked'), filled: field ? !!el.value : undefined });
    nodes.push(el);
    if (nodes.length >= 48) break;
  }
  const max = document.scrollingElement.scrollHeight - innerHeight;
  // Keep mutable destinations and old field values in the browser only.
  const binding = el => [el.href, el.type, el.name, el.value, el.form?.action, el.target];
  return { nodes, binding, bindings: nodes.map(binding),
    view: { controls, up: scrollY > 0, down: scrollY < max - 1, y: scrollY } };
}

export async function openControl(signal, env = process.env) {
  const html = env.SKYDIVEKIT_CONTROL_HTML;
  const address = env.SKYDIVEKIT_CONTROL_URL;
  if (!!html === !!address) throw Error('choose one source');
  const start = new URL(html ? 'https://control.skydive.test/' : address);
  if (start.protocol !== 'https:' || start.username || start.password || start.search ||
      start.hash || html?.length > 100000) throw Error('invalid source');
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ chromiumSandbox: true, timeout: 12000,
    headless: env.SKYDIVEKIT_CONTROL_VISIBLE !== '1',
    executablePath: env.CHROME_PATH || undefined,
    env: Object.fromEntries(['PATH','HOME','TMPDIR','TEMP','LANG','SystemRoot']
      .filter(k => process.env[k]).map(k => [k, process.env[k]])) });
  const close = () => browser.close().catch(() => {});
  const onStop = () => { void close(); };
  signal.addEventListener('abort', onStop, { once: true });
  try {
    signal.throwIfAborted();
    const context = await browser.newContext({ viewport: size, acceptDownloads: false,
      locale: 'zh-CN', serviceWorkers: 'block', permissions: [] });
    const tab = await context.newPage();
    tab.setDefaultTimeout(3000);
    context.on('page', other => { if (other !== tab) void other.close().catch(() => {}); });
    await context.routeWebSocket('**/*', ws => ws.close());
    if (html) await context.setOffline(true);
    await context.route('**/*', async route => {
      const r = route.request();
      if (r.method() !== 'GET' || new URL(r.url()).origin !== start.origin ||
          r.frame() !== tab.mainFrame() || r.redirectedFrom()) return route.abort();
      if (!html) {
        // A redirect would otherwise continue outside this route handler.
        try {
          const response = await route.fetch({ maxRedirects: 0, timeout: 10000 });
          if (response.status() >= 300 && response.status() < 400 ||
              response.headers()['content-disposition']?.includes('attachment')) return route.abort();
          return route.fulfill({ response });
        } catch { return route.abort(); }
      }
      if (r.url() !== start.href || r.resourceType() !== 'document') return route.abort();
      return route.fulfill({ body: html, contentType: 'text/html; charset=utf-8',
        headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; form-action 'none'; base-uri 'none'" } });
    });
    await tab.goto(start.href, { waitUntil: 'domcontentloaded', timeout: 12000 });
    return controlDriver(tab, context, close, start.origin);
  } catch (error) {
    await close();
    throw error;
  }
}

export function controlDriver(tab, context, close, origin) {
  let prior;
  async function read() {
    if (context.pages().length !== 1 || tab.frames().length !== 1 || new URL(tab.url()).origin !== origin) {
      throw Error('unexpected page');
    }
    const url = tab.url();
    const handle = await tab.evaluateHandle(inspect);
    try {
      const view = await handle.evaluate(data => data.view);
      const png = (await tab.screenshot({ caret: 'hide' })).toString('base64');
      if (png.length > 8 * 1024 * 1024 || tab.url() !== url) throw Error('unstable frame');
      return { handle, view, url, png };
    } catch (error) {
      await handle.dispose();
      throw error;
    }
  }
  async function verify() {
    const next = await read();
    try {
      if (next.url !== prior.url || next.png !== prior.png || !isDeepStrictEqual(next.view, prior.view) ||
          !await prior.handle.evaluate((a, b) => a.nodes.every((el, i) => el === b.nodes[i] && el.isConnected &&
            a.bindings[i].every((v, k) => v === b.bindings[i][k])), next.handle)) {
        throw Error('stale frame');
      }
    } finally {
      await next.handle.dispose();
    }
  }
  return {
    close, verify,
    async snapshot() {
      const next = await read();
      await prior?.handle.dispose().catch(() => {});
      prior = next;
      return { png: next.png, view: next.view, origin, path: new URL(next.url).pathname };
    },
    async perform(action, signal) {
      signal.throwIfAborted();
      const index = prior.view.controls.findIndex(c => c.ref === action.ref);
      // Bind the action to the retained node, never a global screen position.
      // Hit-test and dispatch in one page task without retries or auto-wait.
      await prior.handle.evaluate(({ nodes, view, bindings, binding }, { index, action }) => {
        if (action.kind === 'scroll') {
          window.scrollBy({ top: action.direction === 'down' ? 440 : -440, behavior: 'instant' });
          return;
        }
        const el = nodes[index], target = view.controls[index];
        if (!el?.isConnected || target.kind !== action.kind || el.matches(':disabled') ||
            !binding(el).every((v, k) => v === bindings[index][k]) ||
            !el.contains(document.elementFromPoint(target.x, target.y))) throw Error('moved');
        if (action.kind === 'click') {
          el.click();
        } else {
          if (el.readOnly || !['text', 'search', 'textarea'].includes(el.type) ||
              (el.maxLength >= 0 && action.text.length > el.maxLength)) throw Error('invalid field');
          const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
          Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, action.text);
          el.dispatchEvent(new Event('input', { bubbles: true }));
          el.dispatchEvent(new Event('change', { bubbles: true }));
          if (el.value !== action.text) throw Error('readback mismatch');
        }
      }, { index, action });
      await tab.waitForTimeout(260);
      await tab.waitForLoadState('domcontentloaded', { timeout: 7000 });
    },
  };
}
