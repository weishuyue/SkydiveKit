import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { controlDriver, openControl, size } from '../plugins/dsh-skydivekit/control.js';

const signal = new AbortController().signal;
if (process.argv.includes('--public')) {
  // A separate, explicit check of real DOM navigation, with no model requests.
  const app = await openControl(signal, { CHROME_PATH: process.env.CHROME_PATH,
    SKYDIVEKIT_CONTROL_URL: 'https://docs.python.org/zh-cn/3/tutorial/' });
  try {
    await new Promise(resolve => setTimeout(resolve, 850));
    let found = false;
    for (let i = 0; i < 5; i++) {
      const page = await app.snapshot();
      const link = page.view.controls.find(c => /^2\. 使用 Python 的解释器$/.test(c.label) && c.kind === 'click');
      await app.verify();
      if (link) {
        await app.perform({ kind: 'click', ref: link.ref }, signal);
        await new Promise(resolve => setTimeout(resolve, 1700));
        const next = await app.snapshot();
        assert.equal(next.path, '/zh-cn/3/tutorial/interpreter.html');
        assert.ok(next.png !== page.png);
        console.log('Original public page: verified chapter URL after', i, 'scrolls and one click.');
        found = true;
        break;
      }
      assert.ok(page.view.down);
      await app.perform({ kind: 'scroll', direction: 'down' }, signal);
    }
    assert.ok(found);
  } finally {
    await app.close();
  }
} else {
  const { chromium } = createRequire(import.meta.url)('playwright');
  const env = Object.fromEntries(['HOME', 'PATH', 'TMPDIR', 'LANG'].filter(k => process.env[k]).map(k => [k, process.env[k]]));
  const browser = await chromium.launch({ env, executablePath: process.env.CHROME_PATH, chromiumSandbox: true });
  try {
    const context = await browser.newContext({ viewport: size, serviceWorkers: 'block' });
    await context.setOffline(true);
    const page = await context.newPage();
    const origin = 'https://fixture.skydive.test';
    await context.route('**/*', route => route.fulfill({ contentType: 'text/html; charset=utf-8',
      body: '<a href="/one">链接</a><button disabled>不可用</button><a href="https://example.org">外部</a>' +
        '<form><button>提交</button></form><label>标题<input></label><button id="go">确认</button>' }));
    await page.goto(origin);
    const driver = controlDriver(page, context, () => browser.close(), origin);
    const original = await driver.snapshot();
    assert.deepEqual(original.view.controls.map(c => c.label), ['链接', '标题', '确认']);
    await page.evaluate(() => { document.querySelector('a').href = '/other'; });
    await assert.rejects(driver.verify(), /stale/);
    await assert.rejects(driver.perform({ kind: 'click', ref: 'c1' }, signal), /moved/);
    await driver.snapshot();
    await page.evaluate(() => {
      const el = document.querySelector('#go');
      el.replaceWith(el.cloneNode(true));
    });
    await assert.rejects(driver.verify(), /stale/);
    assert.equal((await driver.snapshot()).png === original.png, true);
    await driver.perform({ kind: 'type', ref: 'c2', text: '新标题' }, signal);
    assert.equal(await page.locator('input').inputValue(), '新标题');
    await page.evaluate(() => { document.querySelector('input').type = 'password'; });
    await assert.rejects(driver.snapshot(), /sensitive/);
    console.log('Verified real DOM readback, filtered controls, replaced node, changed destination and password stop.');
  } finally {
    await browser.close();
  }
}
