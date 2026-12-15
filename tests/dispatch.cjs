// Run with node tests/dispatch.cjs. Requires Playwright and Chromium or CHROME_PATH.
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

async function run() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
  try {
    const errors = [];
    const context = await browser.newContext({
      viewport: { width: 780, height: 620 }, deviceScaleFactor: 1, offline: true, serviceWorkers: 'block',
    });
    await context.route(/^https?:/, route => {
      errors.push('Unexpected network request');
      return route.abort();
    });
    const page = await context.newPage();
    page.on('pageerror', error => errors.push(error.message));
    page.setDefaultTimeout(3000);
    const file = pathToFileURL(path.resolve(__dirname, '../docs/lab/dispatch.html')).href;
    const read = () => page.evaluate(() => window.labState());
    const labels = () => page.locator('button:visible').allTextContents();
    const open = async seed => {
      await page.goto('about:blank');
      await page.goto(file + '#seed=' + seed);
      assert.deepEqual(await page.locator('#lab').boundingBox(), { x: 0, y: 0, width: 780, height: 620 });
      const state = await read();
      assert.equal(state.revision, 0);
      assert.equal(state.trusted, false);
      assert.equal(state.selected, null);
      assert.equal(state.code, null);
      assert.equal(state.buttons.length, 3);
      const ids = await page.evaluate(() => window.labIds());
      assert.equal(new Set(ids).size, 9);
      for (const id of ids) assert.match(id, /^[A-Z]{2}-\d{3}$/);
      return ids;
    };

    // Check every permitted rectangle against the actual rendered hit targets.
    const verify = async () => {
      const valid = await page.evaluate(() => {
        const { buttons } = window.labState();
        const targets = [...document.querySelectorAll('#lab button:not([hidden])')];
        return document.documentElement.scrollHeight === 620 && document.documentElement.scrollWidth === 780 &&
          targets.length === buttons.length && buttons.every(({ x, y, w, h }, i) =>
            x >= 0 && y >= 0 && w > 0 && h > 0 && x + w <= 780 && y + h <= 620 &&
            targets[i].scrollWidth <= targets[i].clientWidth && targets[i].scrollHeight <= targets[i].clientHeight &&
            [x, x + w / 2, x + w].every(cx => [y, y + h / 2, y + h].every(cy =>
              document.elementFromPoint(cx, cy) === targets[i])));
      });
      assert.ok(valid, 'Unsafe click area, clipped control or layout overflow');
    };
    const click = async label => {
      const before = await read();
      const target = page.getByRole('button', { name: label, exact: true });
      const rect = await target.boundingBox();
      await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2);
      const after = await read();
      assert.equal(after.revision, before.revision + 1);
      assert.equal(after.trusted, true);
      await verify();
      return after;
    };

    async function lookup(seed) {
      const ids = await open(seed);
      const layout = [await labels()];
      const results = [];
      await verify();
      await page.mouse.click(1, 1);
      assert.equal((await read()).revision, 0);
      for (const id of ids) {
        const group = await click(id.slice(0, 2));
        assert.equal(group.selected, null);
        assert.equal(group.code, null);
        assert.equal(group.buttons.length, 4);
        layout.push(await labels());
        const parcel = await click(id);
        assert.equal(parcel.selected, id);
        assert.equal(parcel.code, null);
        assert.equal(parcel.buttons.length, 2);
        const revealed = await click('Reveal collection code');
        assert.equal(revealed.selected, id);
        assert.match(revealed.code, /^[ACDEHJKMNRWXY3479]{6}$/);
        assert.equal(revealed.buttons.length, 1);
        assert.equal(await page.locator('output').innerText(), revealed.code);
        results.push(revealed.code);
        const hidden = await click('Back');
        assert.equal(hidden.selected, id);
        assert.equal(hidden.code, null);
        assert.ok(!(await page.locator('#lab').innerText()).includes(revealed.code));
        assert.equal((await click('Back')).selected, null);
        assert.equal((await click('Back')).buttons.length, 3);
      }
      assert.equal(new Set(results).size, 9);
      assert.equal((await read()).revision, 54);
      return { layout, results };
    }

    const original = await lookup('00000000');
    assert.deepEqual(await lookup('00000000'), original);
    const other = await lookup('a4dc881e');
    assert.notDeepEqual(other.layout, original.layout);
    assert.notDeepEqual(other.results, original.results);
    await page.evaluate(() => document.querySelector('#choices button').click());
    const scripted = await read();
    assert.equal(scripted.revision, 55);
    assert.equal(scripted.trusted, false);
    assert.deepEqual(errors, []);
    console.log('PASS Dispatch, 27 lookups, seed replay, shuffled layout and codes, hit areas and event trust');
  } finally {
    await browser.close();
  }
}

run().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
