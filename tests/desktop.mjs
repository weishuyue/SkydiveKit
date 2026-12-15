import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile } from 'node:fs/promises';

const { chromium } = createRequire(import.meta.url)('playwright');
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
const url = new URL('../playground/desktop.html', import.meta.url);
const image = async path => (await readFile(new URL(path, import.meta.url))).toString('base64');
const before = await image('../src-tauri/icons/icon.png');
const after = await image('../src-tauri/tests/fixtures/ocr.png');

try {
  const page = await browser.newPage({ viewport: { width: 1130, height: 790 }, locale: 'en-US',
    offline: true, serviceWorkers: 'block' });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.route(/^https?:/, route => { errors.push('Unexpected network request'); return route.abort(); });
  page.setDefaultTimeout(8000);
  const calls = name => page.evaluate(key => window.calls.filter(([n]) => n === key).map(([, args]) => args), name);
  const select = mode => page.selectOption('#provider', mode);
  const capture = async () => {
    await page.click('#capture');
    await page.waitForSelector('#preview');
    await page.waitForSelector('#provider:enabled');
  };
  await page.goto(url.href);
  assert.ok(await page.isDisabled('#capture'));
  assert.match(await page.innerText('#status'), /Windows app/);

  // Only the renderer runs. All IPC replies use synthetic test data.
  await page.addInitScript(({ before, after }) => {
    window.calls = [];
    let id = 6;
    window.__TAURI__ = { core: { invoke: async (name, args) => {
      window.calls.push([name, args]);
      if (name === 'capture_window') {
        return { id: ++id, title: 'Mock editor <tag>', width: 256, height: 256, png: before };
      }
      if (name === 'suggest') {
        if (args.provider === 'openai') return new Promise(resolve => { window.finishCloud = resolve; });
        if (args.provider === 'deepseek') return { kind: 'type', text: 'Approved text' };
        const [, x, y] = args.task.split(' ');
        return { kind: 'click', x: Number(x), y: Number(y) };
      }
      if (name === 'approve') {
        if (window.failNext) throw new Error(window.failNext).message;
        if (window.reuseId) return { id, title: 'Duplicate', width: 256, height: 256, png: before };
        return { id: ++id, title: 'Mock editor · after', width: 800, height: 200, png: after };
      }
    } } };
  }, { before, after });
  await page.reload();
  if (process.env.SKYDIVE_DESKTOP_SHOT) await page.screenshot({ path: process.env.SKYDIVE_DESKTOP_SHOT });
  assert.equal(await page.inputValue('#provider'), 'manual');
  assert.equal(await page.locator('#provider option').nth(1).getAttribute('value'), 'deepseek');
  assert.equal(await page.locator('input[type=password]').count(), 0);
  await capture();
  await page.locator('#preview').click({ position: { x: 43, y: 52 } });
  assert.equal(await page.inputValue('#task'), 'click 43 52');
  await page.click('#plan');
  assert.ok(await page.isVisible('#pin'));
  assert.ok(await page.isDisabled('#task'));
  assert.equal(await page.locator('#title tag').count(), 0);
  assert.equal((await calls('suggest'))[0].consent, false);
  await page.evaluate(() => {
    document.getElementById('approve').click();
    document.getElementById('approve').click();
  });
  await page.waitForSelector('#result');
  assert.deepEqual(await calls('approve'), [{ id: 7 }]);
  assert.equal(await page.getAttribute('#preview', 'src'), 'data:image/png;base64,' + after);
  assert.match(await page.innerText('#title'), /after.*800 × 200/);
  assert.ok(await page.isHidden('#pin'));
  assert.ok(await page.isHidden('#review'));
  assert.ok(await page.isDisabled('#plan'));
  assert.ok(await page.isDisabled('#provider'));
  // Even a direct listener invocation cannot skip the result checkpoint.
  await page.evaluate(() => document.getElementById('plan').onclick());
  assert.equal((await calls('suggest')).length, 1);
  await page.click('#next');
  assert.equal(await page.inputValue('#task'), '');
  assert.ok(await page.isDisabled('#plan'));
  await select('ocr');
  assert.ok(await page.isHidden('#modelBox'));
  assert.ok(await page.isHidden('#cloud'));
  assert.match(await page.innerText('#hint'), /visible label/);

  await select('deepseek');
  assert.equal(await page.inputValue('#model'), 'deepseek-flash');
  assert.match(await page.innerText('#hint'), /DEEPSEEK_API_KEY/);
  assert.match(await page.innerText('#cloud'), /once to DeepSeek.*charges/);
  await page.fill('#task', 'Type a greeting');
  assert.ok(await page.isDisabled('#plan'));
  await page.check('#consent');
  await page.fill('#task', 'Type a second greeting');
  assert.ok(await page.isDisabled('#plan'));
  await page.check('#consent');
  await select('openai');
  assert.ok(!await page.isChecked('#consent'));
  assert.match(await page.innerText('#cloud'), /OpenAI/);
  assert.match(await page.innerText('#hint'), /OPENAI_API_KEY/);
  await select('deepseek');
  await page.check('#consent');
  await page.click('#plan');
  assert.deepEqual((await calls('suggest')).at(-1), {
    id: 8, provider: 'deepseek', model: 'deepseek-flash', task: 'Type a second greeting', consent: true
  });
  assert.ok(!await page.isChecked('#consent'));
  await page.click('#approve');
  await page.waitForSelector('#result');
  assert.deepEqual(await calls('approve'), [{ id: 7 }, { id: 8 }]);
  await page.click('#lang');
  assert.match(await page.innerText('#result'), /核对新截图/);
  assert.match(await page.innerText('#status'), /再次同意/);
  await page.click('#next');
  await page.fill('#task', '继续');
  assert.ok(!await page.isChecked('#consent'));
  assert.ok(await page.isDisabled('#plan'));
  await page.check('#consent');
  await page.click('#plan');
  assert.equal((await calls('suggest')).at(-1).id, 9);
  await select('manual');
  await page.waitForSelector('#capture:enabled');
  assert.ok(await page.isHidden('#review'));
  assert.ok(await page.isHidden('#preview'));
  assert.match(await page.innerText('#status'), /原建议已丢弃/);
  await page.evaluate(() => document.getElementById('approve').onclick());
  assert.equal((await calls('approve')).length, 2);
  assert.ok((await calls('stop')).length >= 1);

  await select('openai');
  await capture();
  await page.check('#consent');
  await page.click('#plan');
  await page.keyboard.press('Escape');
  await page.evaluate(async () => {
    window.finishCloud({ kind: 'key', key: 'enter' });
    await new Promise(resolve => setTimeout(resolve, 50));
  });
  assert.ok(await page.isHidden('#review'));
  assert.ok(await page.isHidden('#preview'));
  assert.ok(!await page.isChecked('#consent'));
  assert.equal(await page.innerText('#capture'), '3 秒后截取窗口');

  await select('manual');
  for (const [failure, message] of [
    ['Input sent, unable to recapture', /输入已发送.*避免重复/],
    ['Window contents changed', /审批未完成.*contents changed/],
    [null, /输入已发送.*避免重复/],
  ]) {
    await page.evaluate(value => { window.failNext = value; window.reuseId = !value; }, failure);
    await capture();
    await page.fill('#task', 'click 35 41');
    await page.click('#plan');
    await page.click('#approve');
    await page.waitForSelector('#capture:enabled');
    assert.ok(await page.isHidden('#preview'));
    assert.ok(await page.isHidden('#review'));
    assert.match(await page.innerText('#status'), message);
  }
  assert.deepEqual(errors, []);
  console.log('Passed offline desktop renderer checks for approval, readback, mode changes, consent and cancellation');
} finally {
  await browser.close();
}
