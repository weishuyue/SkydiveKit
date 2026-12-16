// Capture the released task lab with the public complete1 result. No native IPC or network.
const { strict: assert } = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const version = '84c7d8b3fc74bc7b868364c9439364c3bc239997';
const files = ['desktop.html', 'desktop.css', 'desktop.js', 'desktop-mission.js',
  'voice-shared.js', 'mark.svg', 'sky.svg'];
const record = require('../docs/results/desktop-030.json').desktop.complete1;
const scene = `<!doctype html><style>
  body { margin: 0; height: 100vh; display: grid; place-items: center;
    background: radial-gradient(ellipse at 15% 85%, #bbcefc, transparent 58%),
      radial-gradient(ellipse at 85% 6%, #f6fbff, transparent 58%),
      linear-gradient(128deg, #b8e0fa, #e5edff 50%, #b4d8fa); }
  iframe { width: 1060px; height: 600px; background: white; border: 0; border-radius: 15px;
    box-shadow: 0 16px 35px -11px #12345d36, 0 2px 5px #132f5420, 0 0 0 1px #28426013; }
</style><iframe src="/desktop.html?mission=${record.parcel}&amp;display=6"></iframe>`;

async function capture(browser, assets, locale) {
  const page = await browser.newPage({ locale, viewport: { width: 1164, height: 704 },
    deviceScaleFactor: 2, offline: true, serviceWorkers: 'block' });
  const errors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const name = url.pathname.slice(1);
    if (url.origin === 'https://preview.invalid') {
      if (!name) return route.fulfill({ contentType: 'text/html', body: scene });
      if (assets.has(name)) {
        const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' };
        return route.fulfill({ contentType: mime[path.extname(name).slice(1)] + '; charset=utf-8',
          body: assets.get(name) });
      }
    }
    errors.push(url.pathname);
    return route.abort();
  });
  await page.addInitScript(result => {
    window.__TAURI__ = { core: { invoke: async name => {
      if (name === 'mission_info') return { ready: true, displays: [6] };
      if (name === 'mission_status') return result;
      if (name === 'desktop_ready' || name === 'stop') return;
      throw new Error('Unexpected command ' + name);
    } } };
  }, record);
  await page.goto('https://preview.invalid/');
  const lab = page.frameLocator('iframe');
  await lab.locator('#missionProgress[data-phase="verified"]').waitFor();
  assert.equal(await lab.locator('#missionReadback').innerText(), record.readback);
  assert.equal(await lab.locator('#missionRequests').innerText(), record.requests + ' / 8');
  assert.equal(await lab.locator('#missionParcel').inputValue(), record.parcel);
  assert.equal(await lab.locator('#missionStep').innerText(), String(record.step));
  assert.equal(await lab.locator('#missionEvents li').count(), record.events.length);
  assert.equal(await lab.locator('#missionPhase').innerText(),
    locale === 'en-US' ? 'Result verified' : '结果已核验');
  assert.equal(await lab.locator('#missionDisplay').inputValue(), '6');
  await lab.locator('body').evaluate(() => document.fonts.ready.then(() => true));
  for (const selector of ['.lab-scene', '#missionPanel']) {
    const fits = await lab.locator(selector).evaluate(el =>
      el.scrollWidth <= el.clientWidth && el.scrollHeight <= el.clientHeight);
    assert.ok(fits, 'Clipped screenshot in ' + selector);
  }
  assert.deepEqual(errors, []);
  const name = 'desktop-030-' + locale.slice(0, 2) + '.png';
  await page.screenshot({ path: path.join(root, 'docs/results', name), animations: 'disabled' });
  await page.close();
  console.log(name, record.parcel, record.readback);
}

async function main() {
  assert.equal(record.phase, 'verified');
  const assets = new Map(files.map(name => [name,
    execFileSync('git', ['show', version + ':playground/' + name], { cwd: root })]));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined,
    headless: true, args: ['--incognito'] });
  try {
    for (const locale of ['en-US', 'zh-CN']) await capture(browser, assets, locale);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
