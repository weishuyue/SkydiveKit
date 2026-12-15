// Offline consistency check. Never invokes a native app, planner or API.
const assert = require('node:assert/strict');
const { pathToFileURL } = require('node:url');
const path = require('node:path');
const { chromium } = require('playwright');
const evidence = require('../docs/results/mission.json');

async function main() {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_PATH || undefined });
  try {
    const context = await browser.newContext({
      offline: true, serviceWorkers: 'block', viewport: { width: 780, height: 620 },
    });
    const successes = evidence.runs.filter(r => r.outcome === 'verified');
    assert.ok(successes.length >= 2);
    assert.ok(new Set(successes.map(r => r.seed)).size >= 2);
    for (const r of successes) {
      assert.match(r.seed, /^[a-f0-9]{8}$/);
      assert.equal(r.incognito, true);
      assert.ok(evidence.goals[r.parcel].includes(r.parcel));
      const page = await context.newPage();
      const file = pathToFileURL(path.resolve(__dirname, '../docs/lab/dispatch.html'));
      file.hash = 'seed=' + r.seed;
      await page.goto(file.href);
      const observe = () => page.evaluate(() => window.labState());
      const actions = r.attempts.filter(a => a.status === 'observed');
      assert.ok(actions.length >= 5);
      let target = 'browser';
      let wrote = false;
      for (const item of actions) {
        assert.equal(item.target, target);
        const state = await observe();
        assert.equal(state.revision, item.revision);
        if (item.kind === 'click') {
          assert.equal(target, 'browser');
          const [x, y] = item.point;
          assert.ok(state.buttons.some(b => x >= b.x && y >= b.y && x < b.x + b.w && y < b.y + b.h));
          await page.mouse.click(x, y);
          const after = await observe();
          assert.equal(after.revision, state.revision + 1);
          assert.equal(after.trusted, true);
        } else if (item.kind === 'switch') {
          assert.ok(['notepad', 'browser'].includes(item.destination));
          assert.notEqual(item.destination, target);
          target = item.destination;
        } else {
          assert.equal(item.kind, 'type');
          assert.equal(target, 'notepad');
          assert.equal(wrote, false);
          assert.equal(state.selected, r.parcel);
          assert.equal(state.code, r.readback);
          wrote = true;
        }
      }
      assert.ok(wrote);
      assert.equal(r.attempts.at(-1).kind, 'done');
      assert.equal(r.attempts.at(-1).status, 'verified');
      console.log('Seed replay matches recorded result:', r.parcel, r.readback);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
main().catch(e => { console.error(e); process.exitCode = 1; });
