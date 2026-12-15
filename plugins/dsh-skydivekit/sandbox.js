import { createRequire } from 'node:module';

export const viewport = { width: 800, height: 480 };

export async function openSandbox(signal, origin, documentFor, setup) {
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
    await context.setOffline(true);
    await context.route('**/*', route => {
      const req = route.request();
      const path = req.url().slice(origin.length);
      const body = documentFor(path);
      const forms = origin === 'https://library.skydive.test' ? "'self'" : "'none'";
      if (req.method() !== 'GET' || !req.url().startsWith(origin + '/') || !body ||
          req.resourceType() !== 'document') return route.abort();
      return route.fulfill({ body, contentType: 'text/html; charset=utf-8',
        headers: { 'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; form-action " + forms + "; base-uri 'none'; frame-src 'none'" } });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(3500);
    await page.goto(origin + '/');
    return await setup(page, context, close);
  } catch (error) {
    await close();
    throw error;
  }
}
