// Private lab browser. Only the Windows host can apply input.
const { readFile } = require('node:fs/promises');
const path = require('node:path');
const readline = require('node:readline');
const { chromium } = require('playwright');

let browser, closing = false, failure = 'Lab source unavailable';
const send = message => process.stdout.write(JSON.stringify(message) + '\n');
async function close(status = 0) {
  if (closing) return;
  closing = true;
  const deadline = setTimeout(() => process.exit(1), 5000);
  try {
    if (browser) await browser.close();
  } finally {
    clearTimeout(deadline);
    process.exit(status);
  }
}
function fail(reason) {
  if (!closing) send({ error: reason });
  return close(1);
}
setTimeout(() => fail('Session expired'), 160000);
process.stdout.on('error', () => close(1));
process.stdin.on('end', () => close());
process.stdin.on('error', () => close(1));
process.on('SIGTERM', () => close());
process.on('SIGINT', () => close());

async function run() {
  const [x, y, seed, width = '900', height = '890'] = process.argv.slice(2);
  const coordinate = s => /^-?[0-9]{1,6}$/.test(s);
  if (!coordinate(x) || !coordinate(y) || !/^[0-9a-f]{8}$/i.test(seed) ||
      !/^\d{3}$/.test(width) || !/^\d{3}$/.test(height) || +width < 840 || +height < 790)
    return fail('Invalid arguments');
  const title = 'SkydiveKit Lab ' + seed;
  const url = 'https://skydivekit.invalid/' + seed;
  const address = url + '#seed=' + seed;
  const source = await readFile(path.join(__dirname, '../docs/lab/dispatch.html'), 'utf8');
  const body = source.replace(/<title>[^<]*<\/title>/, '<title>' + title + '</title>');
  failure = 'Browser launch failed';
  browser = await chromium.launch({
    headless: false,
    executablePath: process.env.CHROME_PATH || undefined,
    chromiumSandbox: true,
    args: ['--window-position=' + x + ',' + y, '--window-size=' + width + ',' + height, '--force-device-scale-factor=1'],
  });
  browser.on('disconnected', () => fail('Browser disconnected'));
  failure = 'Private context unavailable';
  const context = await browser.newContext({ viewport: null, offline: true, serviceWorkers: 'block' });
  context.setDefaultTimeout(5000);
  let served = false;
  await context.route('**/*', route => {
    const request = route.request();
    if (!served && request.isNavigationRequest() && request.method() === 'GET' &&
        [url, address].includes(request.url())) {
      served = true;
      return route.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body });
    }
    return route.abort();
  });
  const page = await context.newPage();
  context.on('page', () => fail('Unexpected page'));
  page.on('close', () => fail('Lab closed'));
  page.on('crash', () => fail('Lab unavailable'));
  const chrome = await browser.newBrowserCDPSession();
  const target = await context.newCDPSession(page);
  const { targetInfo } = await target.send('Target.getTargetInfo');
  const { browserContextIds } = await chrome.send('Target.getBrowserContexts');
  if (!targetInfo.browserContextId || !browserContextIds.includes(targetInfo.browserContextId)) {
    return fail('Private context unavailable');
  }
  failure = 'Offline lab unavailable';
  await page.goto(address);
  page.on('framenavigated', () => fail('Unexpected navigation'));
  await page.evaluate(() => {
    let pointer = null;
    document.addEventListener('mousemove', event => {
      if (event.isTrusted) pointer = [event.clientX, event.clientY];
    }, true);
    window.labPointer = () => pointer;
  });
  const clip = { x: 0, y: 0, width: 780, height: 620 };
  async function inspect() {
    failure = 'Lab identity changed';
    if (context.pages().length !== 1 || page.url() !== address || page.frames().length !== 1) {
      throw new Error();
    }
    failure = 'Lab layout or visibility changed';
    return page.evaluate(({ address, title, clip }) => {
      const root = document.getElementById('lab');
      const rect = root.getBoundingClientRect();
      if (location.href !== address || document.title !== title || document.visibilityState !== 'visible' ||
          !root.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) ||
          devicePixelRatio !== 1 || rect.x !== 0 || rect.y !== 0 || rect.width !== clip.width ||
          rect.height !== clip.height || innerWidth < rect.width || innerHeight < rect.height) {
        throw new Error();
      }
      return {
        state: window.labState(), pointer: window.labPointer(),
        geometry: { screenX, screenY, outerWidth, outerHeight, innerWidth, innerHeight },
      };
    }, { address, title, clip });
  }
  await inspect();
  const ids = await page.evaluate(() => window.labIds());
  send({ ready: true, ids, title, incognito: true });
  const lines = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
  for await (const line of lines) {
    let op;
    try { op = JSON.parse(line)?.op; } catch { /* Reject invalid commands below. */ }
    if (op === 'close') {
      send({ ok: true });
      return close();
    }
    if (!['focus', 'state', 'observe'].includes(op)) {
      send({ error: 'Unknown command' });
      continue;
    }
    const before = await inspect();
    if (op === 'focus') {
      failure = 'Lab focus failed';
      await page.bringToFront();
      await inspect();
      send({ ok: true });
    } else if (op === 'state') {
      send(before);
    } else {
      failure = 'Lab capture failed';
      const png = await page.screenshot({ clip, type: 'png' });
      const after = await inspect();
      if (before.state.revision !== after.state.revision ||
          JSON.stringify(before.geometry) !== JSON.stringify(after.geometry)) {
        return fail('Lab changed during capture');
      }
      send({ ...after, png: png.toString('base64') });
    }
  }
  return close();
}

run().catch(() => fail(failure));
