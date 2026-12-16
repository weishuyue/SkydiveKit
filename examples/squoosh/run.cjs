// A browser-only SkydiveKit experiment. No system input or desktop capture.
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { spawnSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const draw = require('./art.cjs');

const origin = 'https://squoosh.app';
const workerHash = '3478cddd8493236d2037ed0ada95190e873ee072c27fa884074dfbc254f13a16';
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');
const goal = 'In the right Squoosh panel resize this artwork to width 1200 with aspect ratio maintained ' +
  'and set MozJPEG quality to 85. Click the center of one control that still needs to change. ' +
  'To change a number click its displayed numeric value, not the slider. The local driver will ' +
  'enter the corresponding approved number. Do not click export, download or any other controls.';
const controls = {
  resize: 'label:has(input[name="resize.enable"])',
  width: 'input[name=width]',
  quality: 'input[type=number][max="100"]',
};
const values = { width: '1200', quality: '85' };
const result = 'a[title="Download"][download$=".jpg"][href^="blob:https://squoosh.app/"]';
// Image-space clicks use the top-left of this settings crop as their origin.
function settingsArea(seen) {
  // Keep the panel visible and omit the completed resize section when possible.
  if (!seen.has('resize')) return { x: 992, y: 416, width: 448, height: 448 };
  if (seen.has('width')) return { x: 992, y: 544, width: 448, height: 320 };
  return { x: 928, y: 128, width: 512, height: 736 };
}
const snapshot = (page, clip) => page.screenshot({ clip, type: 'png', animations: 'disabled', caret: 'hide' });

function plan(png, history, clip) {
  const exe = path.resolve(process.env.SKYDIVEKIT_PLANNER);
  assert.equal(sha256(fs.readFileSync(exe)), workerHash, 'Expected the reviewed v0.3.0 planner');
  const input = JSON.stringify({
    target: 'browser', goal, png: png.toString('base64'), history, feedback: '', note: '',
  });
  const child = spawnSync(exe, [], {
    input: input + '\n', timeout: 50000, encoding: 'utf8', windowsHide: true,
    env: { SystemRoot: process.env.SystemRoot, DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY },
  });
  assert.equal(child.status, 0, 'Planner failed');
  const proposal = JSON.parse(child.stdout);
  assert.equal(proposal.action?.kind, 'click', 'Planner did not return a click');
  const { x, y } = proposal.action;
  assert.ok(x >= 0 && y >= 0 && x < clip.width && y < clip.height);
  return { x: clip.x + x, y: clip.y + y };
}

async function scriptedPoint(page, name) {
  const locator = name === 'resize' ? page.locator('input[name="resize.enable"]').locator('..') :
    page.locator(controls[name]);
  const box = await locator.boundingBox();
  return { x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2) };
}

// Never redirect a missed click to the nearest control. Only these three local edits are allowed.
async function apply(page, point, seen, before, clip) {
  const { x, y } = point;
  assert.ok(Number.isInteger(x) && Number.isInteger(y));
  assert.equal(page.url(), origin + '/editor');
  const after = await snapshot(page, clip);
  assert.ok(after.equals(before), 'The page changed during planning');
  const name = await page.evaluate(({ x, y, controls }) => {
    const node = document.elementFromPoint(x, y);
    return Object.keys(controls).find(k => node?.closest(controls[k]));
  }, { x, y, controls });
  if (!name || seen.has(name)) return null; // No action dispatched.
  const control = page.locator(controls[name]);
  assert.equal(await control.count(), 1);
  const oldURL = await page.locator(result).getAttribute('href');
  await page.mouse.click(x, y);
  if (name === 'resize') {
    assert.ok(await page.locator('input[name="resize.enable"]').isChecked());
    assert.ok(await page.locator('input[name=maintainAspect]').isChecked());
  } else {
    assert.ok(await control.evaluate(el => el === document.activeElement));
    await control.fill(values[name]);
    await control.press('Tab');
  }
  await page.mouse.move(20, 100);
  await page.waitForFunction(({ result, oldURL }) => {
    const a = document.querySelector(result);
    return a && a.href !== oldURL;
  }, { result, oldURL }, { timeout: 30000 });
  seen.add(name);
  return name;
}

async function verify(page, input) {
  assert.equal(page.url(), origin + '/editor');
  assert.equal(await page.locator(result).count(), 1);
  assert.equal(await page.locator('select:has(option[value="mozJPEG"])').last().inputValue(), 'mozJPEG');
  assert.ok(await page.locator('input[name="resize.enable"]').isChecked());
  assert.equal(await page.locator(controls.width).inputValue(), '1200');
  const output = await page.evaluate(async selector => {
    const anchor = document.querySelector(selector);
    const blob = await (await fetch(anchor.href)).blob();
    if (blob.type !== 'image/jpeg') throw new Error('Unexpected output');
    const bitmap = await createImageBitmap(blob);
    const bytes = new Uint8Array(await blob.arrayBuffer());
    return { width: bitmap.width, height: bitmap.height, bytes: Array.from(bytes) };
  }, result);
  const jpeg = Buffer.from(output.bytes);
  assert.equal(output.width, 1200);
  assert.equal(output.height, 750);
  assert.equal(await page.locator(controls.quality).inputValue(), '85');
  assert.ok(await page.locator('input[name=maintainAspect]').isChecked());
  assert.ok(jpeg.length < input.length && jpeg.length < 200000, 'Over the 200 kB limit');
  return jpeg;
}

async function run(live) {
  if (live) assert.ok(process.env.SKYDIVEKIT_PLANNER && process.env.DEEPSEEK_API_KEY,
    'Supply SKYDIVEKIT_PLANNER and a scoped DEEPSEEK_API_KEY');
  const browser = await chromium.launch({
    headless: true, chromiumSandbox: true, executablePath: process.env.CHROME_PATH, args: ['--incognito'],
    env: Object.fromEntries(['SystemRoot','WINDIR','ProgramFiles','PATH','TEMP','TMP','HOME']
      .filter(key => process.env[key]).map(key => [key, process.env[key]])),
  });
  const audit = { mode: live ? 'deepseek-flash' : 'scripted', browser: browser.version(), actions: [] };
  if (live) audit.planner_sha256 = workerHash;
  try {
    const context = await browser.newContext({
      serviceWorkers: 'block', viewport: { width: 1440, height: 900 }, locale: 'en-US',
      permissions: [], acceptDownloads: false,
    });
    // Create the only permitted input off-site, without a file picker or a local path.
    const art = await context.newPage();
    await art.setContent('<canvas></canvas>');
    await art.locator('canvas').evaluate(draw);
    const data = await art.locator('canvas').evaluate(canvas => canvas.toDataURL().split(',')[1]);
    const input = Buffer.from(data, 'base64');
    await art.close();
    audit.input = { bytes: input.length, sha256: sha256(input) };
    await context.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      if (req.method() === 'GET' && url.origin === origin && !url.search) return route.continue();
      return route.abort();
    });
    await context.routeWebSocket('**/*', socket => socket.close());
    const page = await context.newPage();
    await page.goto(origin + '/', { waitUntil: 'domcontentloaded' });
    await page.locator('input[type=file]').first().setInputFiles({
      name: 'alpine.png', mimeType: 'image/png', buffer: input,
    });
    await page.locator(result).waitFor({ timeout: 45000 });
    // Frame the comparison. These view-only gestures do not set the encoder or resize options.
    assert.equal(page.url(), origin + '/editor');
    await page.locator('div[class*="_scrubber_"]').hover();
    await page.mouse.down();
    await page.mouse.move(170, 450, { steps: 12 });
    await page.mouse.up();
    const minus = page.locator('button:has(path[d="M19 13H5v-2h14v2z"])');
    for (let i = 0; i < 2; i++) {
      assert.equal(page.url(), origin + '/editor');
      await minus.click();
    }
    await page.mouse.move(20, 100);

    const history = [], seen = new Set();
    // At most one extra observation, only after a miss with no input dispatched.
    const limit = live ? 4 : 3;
    while (seen.size < 3 && audit.actions.length < limit) {
      assert.equal(context.pages().length, 1);
      assert.equal(page.url(), origin + '/editor');
      const clip = settingsArea(seen);
      const before = await snapshot(page, clip);
      const start = Date.now();
      const point = live ? plan(before, history, clip) :
        await scriptedPoint(page, Object.keys(controls)[seen.size]);
      const elapsed = Date.now() - start;
      console.log('Proposed', point.x, point.y);
      const name = await apply(page, point, seen, before, clip);
      audit.actions.push({ control: name, x: point.x, y: point.y, clip, proposal_ms: elapsed });
      if (!name) {
        history.push('Miss at (' + (point.x - clip.x) + ', ' + (point.y - clip.y) +
          '). No input sent. Aim at the center of an unfinished control.');
        console.log('Rejected before input');
        continue;
      }
      history.push('Clicked ' + name + ', now ' + (values[name] || 'enabled'));
      console.log('Checked', name);
    }
    assert.equal(seen.size, 3, 'Stopped at the proposal limit');
    const jpg = await verify(page, input);
    audit.output = { width: 1200, height: 750, bytes: jpg.length, sha256: sha256(jpg) };
    const out = fs.mkdtempSync(path.join(process.cwd(), 'test-results', 'squoosh-'));
    fs.writeFileSync(path.join(out, 'alpine.jpg'), jpg);
    await page.locator('input:focus').evaluateAll(nodes => nodes.forEach(node => node.blur()));
    await page.screenshot({ path: path.join(out, 'squoosh.jpg'), type: 'jpeg', quality: 96 });
    fs.writeFileSync(path.join(out, 'result.json'), JSON.stringify(audit, null, 2) + '\n');
    console.log('Verified', path.basename(out), input.length, '->', jpg.length, 'bytes');
  } finally {
    await browser.close();
  }
}

if (require.main === module) {
  assert.ok(process.argv.length === 3 && ['--scripted', '--live'].includes(process.argv[2]),
    'Choose --scripted or --live');
  fs.mkdirSync('test-results', { recursive: true });
  run(process.argv[2] === '--live').catch(err => {
    console.error(err.message.slice(0, 160));
    process.exitCode = 1;
  });
}
