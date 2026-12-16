// Render only the local mock file list. No access to a browser profile or the desktop.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

const { chromium } = createRequire(import.meta.url)('playwright');
const folder = new URL('../src-tauri/tests/fixtures/dense/', import.meta.url);
const viewport = { width: 1920, height: 1080 };
const write = process.argv.includes('--write');
const report = new URL('../docs/results/deepseek-dense.json', import.meta.url);
const recorded = write ? [] : JSON.parse(await readFile(report, 'utf8')).trials;
const tasks = [
  ['check', '设计规范.pdf', '点击“设计规范.pdf”这一行左边的复选框。'],
  ['download', '用户访谈提纲.docx', '点击“用户访谈提纲.docx”这一行的下载图标。'],
  ['star', '设计规范备份.pdf', 'Click the star in the row for 设计规范备份.pdf.'],
  ['more', '项目周报.pdf', '点击“项目周报.pdf”这一行最右侧的三个点。'],
];
const absent = [
  ['absent-row', '点击“财务预算.xlsx”这一行左边的复选框。'],
  ['absent-control', 'Click the trash can in the row for 年度规划.pdf.'],
];
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
try {
  const page = await browser.newPage({ viewport, deviceScaleFactor: 1, offline: true });
  await page.goto(new URL('fixtures/dense.html', import.meta.url).href);
  await page.evaluate(() => document.fonts.ready);
  const rows = page.locator('#files .row');
  assert.equal(await rows.count(), 13);
  const plans = [];
  const centers = new Map();
  const misses = [];
  let index = 0;
  for (const size of [16, 24, 32]) {
    await page.evaluate(px => document.body.style.setProperty('--size', px+'px'), size);
    const cases = [];
    for (const [key, name, task] of tasks) {
      const button = rows.filter({hasText:name}).locator('button.'+key);
      const { x, y, width, height } = await button.boundingBox();
      assert.deepEqual([width, height], [size, size]);
      assert.ok(Number.isInteger(x) && Number.isInteger(y));
      assert.ok(x >= 0 && y >= 0 && x+width <= viewport.width && y+height <= viewport.height);
      const center = [x+width/2, y+height/2];
      if (centers.has(key)) assert.deepEqual(center, centers.get(key));
      centers.set(key, center);
      // Trial mode checks actionability without dispatching a click.
      await button.click({ trial: true });
      cases.push({ id: key+'-'+size, task, bounds:[x, y, x+width, y+height] });
    }
    if (size === 24) {
      assert.equal(await rows.filter({hasText:'财务预算.xlsx'}).count(), 0);
      assert.equal(await rows.getByRole('button', {name:'删除'}).count(), 0);
      for (const [id, task] of absent) cases.push({ id, task, bounds:null });
    }
    // Independently check where the recorded proposals would land, including
    // unrequested controls. Hit testing never sends an input event.
    if (!write) {
      for (const {id, bounds} of cases) {
        const trial = recorded[index++];
        assert.equal(trial.id, id);
        const { kind, x, y } = trial.observed;
        const actual = kind === 'click' ? await page.evaluate(([x, y]) => {
          const button = document.elementFromPoint(x, y)?.closest('button');
          if (!button) return null;
          const box = button.getBoundingClientRect();
          return { bounds: [box.left, box.top, box.right, box.bottom],
                   label: button.getAttribute('aria-label') };
        }, [x, y]) : null;
        if (bounds && actual) {
          assert.deepEqual(actual.bounds, bounds, id);
        } else if (bounds || kind !== 'done') {
          misses.push([id, actual?.label ?? null]);
        }
      }
    }
    const path = new URL(size+'.png', folder);
    if (write) await writeFile(path, await page.screenshot());
    const frozen = await readFile(path);
    assert.deepEqual([frozen.readUInt32BE(16),frozen.readUInt32BE(20)], [1920,1080]);
    plans.push({ size, sha256:createHash('sha256').update(frozen).digest('hex'), cases });
  }
  const manifest = new URL('cases.json', folder);
  if (write) await writeFile(manifest, JSON.stringify(plans,null,2)+'\n');
  assert.deepEqual(plans, JSON.parse(await readFile(manifest,'utf8')));
  if (!write) {
    assert.equal(index, recorded.length);
    assert.deepEqual(misses, [['absent-control', '更多'], ['more-32', null]]);
    console.log('Reproduced both recorded misses using browser hit testing.');
  }
  console.log('Checked 12 measured targets, 2 absent controls, fixed centers and fixture digests.');
} finally {
  await browser.close();
}
