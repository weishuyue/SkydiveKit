// Run with node tests/playground.mjs after installing Playwright and Chromium.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const url = new URL('../playground/index.html', import.meta.url).href;
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });

try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
    locale: 'en-US',
    serviceWorkers: 'block',
  });
  const failures = [];
  context.on('page', p => p.on('pageerror', error => failures.push(error.message)));
  await context.route(/^https?:/, route => {
    failures.push('Unexpected network request to ' + route.request().url());
    return route.abort();
  });
  context.setDefaultTimeout(15_000);

  const page = await context.newPage();
  const el = selector => page.locator(selector);
  const state = name => el('#state.' + name).waitFor();
  const click = selector => el(selector).click();
  const run = async command => {
    await el('#prompt').fill(command);
    await click('#go');
    await state('done');
  };
  const exportTrace = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), click('#export')]);
    const trace = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(trace.format, 'skydivekit.playground.v1');
    assert.equal(trace.simulated, true);
    assert.ok(trace.events.length);
    return trace.events;
  };
  const checkWidth = async () => {
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    assert.ok(overflow <= 1, 'Page overflows horizontally by ' + overflow + ' pixels');
  };

  await page.goto(url);
  await state('ready');
  assert.equal(await el('html').getAttribute('lang'), 'en');
  assert.equal(await el('#count').innerText(), '6');
  await click('#example');
  await state('review');
  const draft = 'Looks great, Maya! Let’s use this version for Friday.';
  assert.equal(await el('#draft').inputValue(), draft);
  assert.equal(await el('#review b').innerText(), 'Maya Chen');
  assert.equal(await el('#message .sent').count(), 0);
  await checkWidth();
  if (process.env.SKYDIVE_SHOT) {
    await page.mouse.move(0, 0);
    await page.evaluate(() => document.fonts.ready);
    const button = await el('#approve').boundingBox();
    assert.ok(button && button.y >= 0 && button.y + button.height <= 900,
      'Approval must be visible in the README screenshot');
    await page.screenshot({ path: process.env.SKYDIVE_SHOT, animations: 'disabled', caret: 'hide' });
  }

  // The old approval must fail even though the original draft still exists.
  await click('#switch');
  assert.equal(await el('.sender strong').innerText(), 'Noah Park');
  assert.equal(await el('#review b').innerText(), 'Maya Chen');
  await click('#approve');
  await state('blocked');
  const blocked = await exportTrace();
  assert.equal(blocked.at(-1).action, 'stale');
  assert.ok(blocked.every(event => event.snapshot.mail.every(mail => mail.sent === null)));
  await click('#recheck');
  await state('review');
  assert.equal(await el('.sender strong').innerText(), 'Maya Chen');
  assert.equal(await el('#draft').inputValue(), draft);
  await click('#approve');
  await state('done');
  assert.ok((await el('#message .sent').innerText()).includes(draft));
  const sent = await exportTrace();
  assert.equal(sent.filter(event => event.action === 'sent').length, 1);
  assert.deepEqual(sent.at(-1).snapshot.mail.map(m => m.sent), [draft, null, null, null, null, null]);
  console.log('Passed English example, stale approval, fresh approval and JSON export');

  await click('#replay');
  await state('replay');
  assert.equal(await el('#export').isDisabled(), true);
  assert.equal(await el('#search').isDisabled(), true);
  await state('done');
  assert.deepEqual(await exportTrace(), sent, 'Replay changed the live trace');
  assert.ok((await el('#message .sent').innerText()).includes(draft));
  console.log('Passed read-only replay');

  // Leave this stopped tab alive while other scenarios run. A late callback
  // would change its trace or show a draft before the final check.
  const stopped = await context.newPage();
  await stopped.goto(url);
  await stopped.locator('#example').click();
  await stopped.locator('#state.running').waitFor();
  await stopped.keyboard.press('Escape');
  await stopped.locator('#state.stopped').waitFor();
  const frozen = await stopped.locator('#events').innerText();

  await click('#reset');
  await state('ready');
  await click('#language');
  assert.equal(await el('html').getAttribute('lang'), 'zh-CN');
  await run('搜索发票');
  assert.equal(await el('.thread.selected strong').innerText(), 'Studio Finance');
  await run('归档简报');
  assert.equal(await el('#count').innerText(), '5');
  assert.equal(await el('.thread').filter({ hasText: 'Field Notes' }).count(), 0);

  await page.setViewportSize({ width: 390, height: 844 });
  await checkWidth();
  await run('回复 Maya：很好！');
  assert.equal(await el('#draft').inputValue(), '很好！');
  await click('#send');
  await state('review');
  await checkWidth();
  await click('#approve');
  await state('done');
  assert.match(await el('#message .sent').innerText(), /很好！/);
  await checkWidth();
  console.log('Passed Chinese search, archive and narrow-screen reply');

  assert.ok(await stopped.locator('#state.stopped').isVisible());
  assert.equal(await stopped.locator('#events').innerText(), frozen);
  assert.equal(await stopped.locator('#draft, #approve, .sent').count(), 0);
  assert.deepEqual(failures, []);
  console.log('Passed Escape cancellation and offline checks');
} finally {
  await browser.close();
}
