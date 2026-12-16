// Run from the repository root with Playwright. No native runtime or credentials required.
const { strict: assert } = require('node:assert');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { performance } = require('node:perf_hooks');
const { chromium } = require('playwright');

async function rehearse(browser, width, height, lang) {
  const page = await browser.newPage({
    locale: lang === 'zh' ? 'zh-CN' : 'en-US',
    viewport: { width, height }, offline: true, serviceWorkers: 'block', permissions: []
  });
  let network = 0;
  const errors = [];
  page.on('request', request => { if (/^https?:/.test(request.url())) network++; });
  page.on('pageerror', err => errors.push(err.message));
  await page.addInitScript(() => {
    window.calls = [];
    window.__TAURI__ = { core: { invoke: async name => {
      window.calls.push(name);
      if (name === 'desktop_ready') return;
      if (name === 'mission_info')
        return { ready: false, credential: false, displays: [], issue: 'runtime_missing' };
      throw Error('Unexpected native command ' + name);
    } } };
  });
  const start = performance.now();
  await page.goto(pathToFileURL(path.resolve('playground/desktop.html')).href + '?lab=1');
  await page.fill('#missionText', lang === 'zh' ? '查 RK-374' : 'Look up RK-374');
  await page.keyboard.press('Enter');
  await page.focus('#missionDemo');
  await page.keyboard.press('Enter');
  await page.waitForFunction(() => document.querySelector('#practiceStatus').textContent.includes('LAB317'));
  const result = await page.evaluate(() => ({
    calls: window.calls, code: document.querySelector('#practiceEditor').value
  }));
  const elapsed = Math.round(performance.now() - start);
  assert.equal(network, 0);
  assert.deepEqual(errors, []);
  assert.deepEqual(result.calls, ['desktop_ready', 'mission_info']);
  assert.equal(result.code, 'LAB317');
  await page.close();
  return { width, height, lang, network, elapsed, ...result };
}

(async () => {
  const browser = await chromium.launch({
    executablePath: process.env.CHROME_PATH, headless: true, args: ['--incognito']
  });
  try {
    const sizes = [[1120, 640], [780, 580], [1130, 790], [960, 660], [1120, 640]];
    for (const [index, [width, height]] of sizes.entries()) {
      console.log(JSON.stringify(await rehearse(browser, width, height, index % 2 ? 'en' : 'zh')));
    }
  } finally {
    await browser.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
