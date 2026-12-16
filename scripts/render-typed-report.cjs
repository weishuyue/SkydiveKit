// Reconstruct the pre-approval client offline. No real credentials, status or desktop.
// Run with Node.js, Playwright and an optional CHROME_PATH for a local Chrome binary.
const { strict: assert } = require('node:assert');
const { execFileSync } = require('node:child_process');
const path = require('node:path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
const version = '0bb05c1088c36624121deb7040b68efc73105a8c';
const files = ['desktop.html', 'desktop.css', 'desktop.js', 'desktop-mission.js',
  'voice-shared.js', 'mark.svg', 'sky.svg'];
const mime = { html: 'text/html', css: 'text/css', js: 'text/javascript', svg: 'image/svg+xml' };
const scene = `<!doctype html><style>
  body { margin: 0; height: 100vh; display: grid; place-items: center;
    background: radial-gradient(ellipse at 15% 85%, #bbcefc, transparent 58%),
      radial-gradient(ellipse at 85% 6%, #f6fbff, transparent 58%),
      linear-gradient(128deg, #b8e0fa, #e5edff 50%, #b4d8fa); }
  iframe { width: 1060px; height: 750px; background: white; border: 0; border-radius: 15px;
    box-shadow: 0 16px 35px -11px #12345d36, 0 2px 5px #132f5420, 0 0 0 1px #28426013; }
</style><iframe src="/desktop.html?lab=1"></iframe>`;

async function capture(browser, assets, locale) {
  const page = await browser.newPage({ locale, viewport: { width: 1164, height: 854 },
    deviceScaleFactor: 2, offline: true, serviceWorkers: 'block' });
  const errors = [];
  page.setDefaultTimeout(6000);
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/*', route => {
    const url = new URL(route.request().url());
    const name = url.pathname.slice(1);
    if (url.origin === 'https://preview.invalid') {
      if (!name) return route.fulfill({ contentType: 'text/html', body: scene });
      if (assets.has(name)) return route.fulfill({
        contentType: mime[path.extname(name).slice(1)] + '; charset=utf-8', body: assets.get(name)
      });
    }
    errors.push(url.pathname);
    return route.abort();
  });
  await page.addInitScript(() => {
    window.commands = [];
    window.__TAURI__ = { core: { invoke: async name => {
      window.commands.push(name);
      if (name === 'desktop_ready') return;
      if (name === 'mission_info') return { ready: true, credential: true, displays: [6] };
      throw new Error('Unexpected command ' + name);
    } } };
  });
  await page.goto('https://preview.invalid/');
  const lab = page.frameLocator('iframe');
  const zh = locale === 'zh-CN';
  const text = zh ? '查 RK-374' : 'Look up RK-374';
  const input = lab.locator('#missionText');
  await lab.locator('#missionConsent:enabled').waitFor();
  assert.equal(await lab.locator('#missionDisplay').inputValue(), '6');
  await input.fill(text);
  assert.ok(await lab.locator('#missionConsent').isDisabled());
  await input.press('Enter');
  assert.equal(await input.inputValue(), text);
  assert.equal(await lab.locator('#missionParcel').inputValue(), 'RK-374');
  assert.equal(await lab.locator('#missionGoal').innerText(), zh
    ? '查询 RK-374，只将取件码写入记事本。'
    : 'Find the collection code for parcel RK-374 and write only that code in Notepad.');
  assert.ok(await lab.locator('#missionConsent').isEnabled());

  async function save(view) {
    const selectors = ['html', '.lab-scene', '#missionPanel', '.lab-card'];
    if (view === 'services') selectors.push('#servicesDialog');
    await lab.locator('body').evaluate(() => document.fonts.ready.then(() => true));
    for (const selector of selectors) {
      const clipped = await lab.locator(selector).evaluate(el => {
        const rect = el.getBoundingClientRect();
        return el.scrollWidth > el.clientWidth || el.scrollHeight > el.clientHeight ||
          rect.x < 0 || rect.y < 0 || rect.right > innerWidth || rect.bottom > innerHeight;
      });
      assert.ok(!clipped, 'Clipped ' + locale + ' ' + view + ' in ' + selector);
    }
    assert.ok(!await lab.locator('#missionConsent').isChecked());
    assert.ok(await lab.locator('#missionStart').isDisabled());
    assert.ok(await lab.locator('#missionProgress').isHidden());
    assert.deepEqual(await input.evaluate(() => window.commands), ['desktop_ready', 'mission_info']);
    assert.deepEqual(errors, []);
    const name = view + '-031-' + locale.slice(0, 2) + '.png';
    await page.screenshot({ path: path.join(root, 'docs/results', name), animations: 'disabled' });
    console.log(name, text);
  }
  await save('desktop');
  await lab.locator('#missionSettings').click();
  await lab.locator('#servicesDialog[open]').waitFor();
  assert.equal(await lab.locator('#serviceKeyState').innerText(), zh ? '已配置本地密钥' : 'Local key available');
  assert.equal(await lab.locator('#serviceVoice').innerText(), zh ? '语音已关闭 · 可打字' : 'Off · Typing available');
  await save('services');
  await page.close();
}

async function main() {
  const assets = new Map(files.map(name => [name,
    execFileSync('git', ['show', version + ':playground/' + name], { cwd: root })]));
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined,
    headless: true, args: ['--incognito', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND'] });
  try {
    for (const locale of ['en-US', 'zh-CN']) await capture(browser, assets, locale);
  } finally {
    await browser.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
