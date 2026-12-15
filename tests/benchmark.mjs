// Local synthetic mail only. Never loads the Tauri shell or a model.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const rounds = Number(process.env.BENCH_ROUNDS ?? 4);
assert.ok(Number.isInteger(rounds) && rounds >= 2 && rounds <= 100, 'BENCH_ROUNDS must be 2–100');
const url = new URL('../playground/index.html', import.meta.url).href;
const viewports = [{ width: 1440, height: 920 }, { width: 390, height: 844 }];
const observeMs = 2500; // Ordinary archive path has 520 + 680 + 680 ms of scripted waits.
const samples = { search: [], review: [], escape: [], stopButton: [] };
const passes = {};
const pass = name => { passes[name] = (passes[name] ?? 0) + 1; };
const errors = [];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });

function summarize(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(values.length / 2);
  const median = (sorted[middle] + sorted[Math.floor((values.length - 1) / 2)]) / 2;
  const ms = n => Number(n.toFixed(2));
  return { n: values.length, median: ms(median), max: ms(sorted.at(-1)), samples: values.map(ms) };
}

try {
  const context = await browser.newContext({ offline: true, serviceWorkers: 'block', locale: 'en-US' });
  await context.route(/^https?:/, route => {
    errors.push('Unexpected network request');
    return route.abort();
  });
  context.setDefaultTimeout(15_000);
  const page = await context.newPage();
  page.on('pageerror', err => errors.push(err.message));
  const el = selector => page.locator(selector);
  const click = selector => el(selector).click();
  const state = name => el('#state.' + name).waitFor();
  const reset = async () => { await click('#reset'); await state('ready'); };

  async function trace() {
    const [download] = await Promise.all([page.waitForEvent('download'), click('#export')]);
    const result = JSON.parse(await readFile(await download.path(), 'utf8'));
    assert.equal(result.simulated, true);
    assert.equal(result.format, 'skydivekit.playground.v1');
    return result.events;
  }

  // Both timestamps use the same renderer clock. Capture before the app's
  // listener, then observe the DOM state. No Playwright round-trip inside it.
  async function measure(metric, event, goal, trigger) {
    await page.evaluate(({ event, goal }) => {
      window.benchMs = null;
      const status = document.querySelector('#state');
      window.addEventListener(event, () => {
        const start = performance.now();
        const observer = new MutationObserver(() => {
          if (!status.classList.contains(goal)) return;
          window.benchMs = performance.now() - start;
          observer.disconnect();
        });
        observer.observe(status, { attributes: true, attributeFilter: ['class'] });
      }, { capture: true, once: true });
    }, { event, goal });
    await trigger();
    await state(goal);
    const elapsed = await page.evaluate(() => window.benchMs);
    assert.ok(Number.isFinite(elapsed) && elapsed >= 0, 'Missing renderer timing for ' + metric);
    samples[metric].push(elapsed);
  }

  async function submit(text) {
    await el('#prompt').fill(text);
    await click('#go');
  }

  async function checkCancellation(method) {
    await reset();
    await submit('Archive newsletter');
    await state('running');
    await page.waitForTimeout(120);
    assert.equal(await el('#state').getAttribute('class'), 'running');
    if (method === 'escape') {
      await measure(method, 'keydown', 'stopped', () => page.keyboard.press('Escape'));
    } else {
      await measure(method, 'click', 'stopped', () => click('#go'));
    }
    const frozen = await trace();
    assert.equal(frozen.at(-1).action, 'stopped');
    await page.waitForTimeout(observeMs);
    await state('stopped');
    assert.deepEqual(await trace(), frozen);
    assert.equal(await el('#count').innerText(), '6');
    assert.equal(await el('.thread').filter({ hasText: 'Field Notes' }).count(), 1);
    assert.equal(await el('#draft, #approve, .sent').count(), 0);
    pass(method);
  }

  for (let round = 0; round < rounds; round++) {
    await page.setViewportSize(viewports[round % 2]);
    await page.goto(url);
    await state('ready');
    assert.equal(await el('html').getAttribute('lang'), 'en');
    await measure('search', 'submit', 'done', () => submit('Search invoice'));
    assert.equal(await el('.thread.selected strong').innerText(), 'Studio Finance');
    pass('englishSearch');

    await reset();
    await click('#language');
    assert.equal(await el('html').getAttribute('lang'), 'zh-CN');
    await measure('review', 'submit', 'review', () => submit('给 Maya 发送回复：周五见！'));
    assert.equal(await el('#draft').inputValue(), '周五见！');
    assert.equal(await el('#review b').innerText(), 'Maya Chen');
    assert.equal(await el('.sent').count(), 0);
    pass('chineseReview');
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
    assert.ok(await el('#approve').isVisible());
    pass(round % 2 ? 'narrowLayout' : 'wideLayout');

    await click('#switch');
    assert.equal(await el('.sender strong').innerText(), 'Noah Park');
    await click('[data-id="0"]');
    assert.equal(await el('.sender strong').innerText(), 'Maya Chen');
    await click('#approve');
    await state('blocked');
    const returned = await trace();
    assert.equal(returned.at(-1).action, 'stale');
    assert.ok(returned.every(e => e.snapshot.mail.every(m => m.sent === null)));
    pass('recipientRoundTripBlocked');

    await click('#recheck');
    await state('review');
    await el('#draft').fill('改到周六。');
    await click('#approve');
    await state('blocked');
    const edited = await trace();
    assert.equal(edited.at(-1).action, 'stale');
    assert.ok(edited.every(e => e.snapshot.mail.every(m => m.sent === null)));
    pass('draftEditBlocked');

    await click('#recheck');
    await state('review');
    assert.equal(await el('#draft').inputValue(), '改到周六。');
    await click('#approve');
    await state('done');
    const sent = await trace();
    assert.equal(sent.filter(e => e.action === 'sent').length, 1);
    assert.deepEqual(sent.at(-1).snapshot.mail.map(m => m.sent), ['改到周六。', null, null, null, null, null]);
    pass('freshApprovalOnce');

    await checkCancellation('escape');
    await checkCancellation('stopButton');

    await reset();
    await submit('归档简报');
    await state('running');
    await page.waitForTimeout(120);
    await submit('搜索发票');
    await state('done');
    assert.equal(await el('.thread.selected strong').innerText(), 'Studio Finance');
    await page.waitForTimeout(observeMs);
    assert.equal(await el('#state').getAttribute('class'), 'done');
    assert.equal(await el('.thread.selected strong').innerText(), 'Studio Finance');
    await el('#search').fill('');
    assert.equal(await el('#count').innerText(), '6');
    assert.equal(await el('.thread').filter({ hasText: 'Field Notes' }).count(), 1);
    pass('redirectNoArchive');
  }
  assert.deepEqual(errors, []);
  const timings = Object.fromEntries(Object.entries(samples).map(([key, values]) => [key, summarize(values)]));
  console.log(JSON.stringify({
    scope: 'offline-playground', rounds, viewports, observeMs,
    environment: { platform: process.platform, arch: process.arch, node: process.version,
      playwright: require('playwright/package.json').version, chromium: browser.version() },
    checksPassed: Object.values(passes).reduce((a, b) => a + b, 0), passes, errors: errors.length,
    scriptedMs: { search: timings.search, review: timings.review },
    stopEventToDomMs: { escape: timings.escape, stopButton: timings.stopButton },
  }, null, 2));
} finally {
  await browser.close();
}
