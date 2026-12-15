// node scripts/render-notepad.mjs .local/review-manual-xxxxxxxx
// Render a *completed* notepad-demo.py --record run. No shell or desktop input.
import { createRequire } from 'node:module';
import { lstat, readFile, realpath, writeFile } from 'node:fs/promises';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const expected = ['', '你好世界', '你好世', '你好世！'];
const titles = ['Focus the editor', 'Type the greeting', 'Remove the last character', 'Add punctuation'];
const labels = ['Focus', 'Type', 'Backspace', 'Finish'];
const check = (ok, message) => { if (!ok) throw new Error(message); };

async function readRun(folder) {
  const match = /^review-(manual|deepseek)-[0-9a-f]{8}$/.exec(basename(folder));
  const local = resolve(root, '.local');
  check(match && dirname(folder) === local, 'Expected a recorded run in .local.');
  for (const path of [local, folder]) {
    const stat = await lstat(path);
    check(stat.isDirectory() && !stat.isSymbolicLink() && await realpath(path) === path, 'Unsafe review folder.');
  }
  async function read(name, maxBytes) {
    const path = join(folder, name);
    const stat = await lstat(path);
    check(stat.isFile() && stat.nlink === 1 && !stat.isSymbolicLink() && stat.size <= maxBytes, 'Invalid capture file.');
    return readFile(path);
  }

  const trace = JSON.parse((await read('trace.json', 64 * 1024)).toString('utf8'));
  check(Array.isArray(trace) && trace.length === 4, 'Expected four verified steps.');
  const frames = [];
  for (const [i, item] of trace.entries()) {
    const { mode, step, proposal_ms, verified_text, action, size } = item;
    check(mode === match[1] && step === i + 1 && verified_text === expected[i], 'Trace does not match this test.');
    check(Number.isSafeInteger(proposal_ms) && proposal_ms >= 0, 'Invalid proposal time.');
    check(Array.isArray(size) && size.length === 2 && size.every(Number.isSafeInteger), 'Missing editor size.');
    const [w, h] = size;
    check(w > 0 && w <= 4096 && h > 0 && h <= 2160, 'Invalid editor size.');
    const valid = [
      action.kind === 'click' && Number.isInteger(action.x) && Number.isInteger(action.y) &&
        action.x >= Math.floor(w / 4) && action.x < Math.floor(3 * w / 4) &&
        action.y >= Math.floor(h / 4) && action.y < Math.floor(3 * h / 4),
      action.kind === 'type' && action.text === expected[1],
      action.kind === 'key' && action.key === 'backspace',
      action.kind === 'type' && action.text === '！',
    ];
    check(valid[i], 'Unexpected action. Only the fixed Notepad sequence is supported.');
    for (const side of ['before', 'after']) {
      const png = await read(step + '-' + side + '.png', 36 * 1024 * 1024);
      check(png.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' &&
        png.readUInt32BE(16) === w && png.readUInt32BE(20) === h, 'Capture dimensions do not match.');
      frames.push('data:image/png;base64,' + png.toString('base64'));
    }
    if (i) check(frames.at(-1) !== frames.at(-2), 'An edit has identical before and after captures.');
  }
  return { trace, frames };
}

const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">
<style>
*{box-sizing:border-box}
:root{font-family:"Segoe UI",Arial,"Microsoft YaHei",sans-serif;color:#152440;--blue:#2258e9;--dim:#5e708c}
body{margin:0;width:1280px;height:720px;overflow:hidden;background:linear-gradient(118deg,#f2f6ff,#f9fbff 65%,#eef3ff)}
header,.brand,.mode,.label,.meta,.value,.tag,.rail,.stage{display:flex;align-items:center}
header{background:#fff;border-bottom:1px solid #dfe7f4;height:84px;padding:0 52px}
.brand{gap:11px;font-size:26px;font-weight:700;letter-spacing:-1px}
.brand img{width:39px;height:39px}
.sub{margin-left:24px;padding-left:24px;border-left:1px solid #d8dfec;color:#50627d;font-size:19px;line-height:25px}
.mode{margin-left:auto;padding:9px 16px;background:#eef3ff;border-radius:30px;font-size:16px;color:#234fae;font-weight:600;gap:10px}
.mode:before{content:"";display:block;background:#3167f4;width:8px;height:8px;border-radius:50%}
main{display:grid;grid-template-columns:353px 1fr;gap:40px;padding:36px 52px 0;height:524px}
aside{display:flex;flex-direction:column;min-width:0;padding:5px 0 3px}
.eyebrow{font-size:15px;font-weight:700;letter-spacing:1.6px;color:var(--blue)}
h1{font-size:43px;font-weight:650;line-height:1.09;letter-spacing:-1.6px;margin:15px 0 23px;min-height:94px;max-width:310px;text-wrap:balance}
.value{height:64px;background:#e5edff;border-radius:13px;gap:13px;padding:0 18px;align-self:flex-start;white-space:nowrap}
.value span{font-size:16px;color:#2957bc;font-weight:600}
.value strong{border-left:1px solid #bfcff6;padding-left:13px;font-size:23px;line-height:28px;font-weight:600;color:#163677}
.metrics{margin:21px 0}
.meta{font-size:17px;justify-content:space-between;margin:8px 0;color:var(--dim);font-variant-numeric:tabular-nums}
.meta b{color:#233858;font-weight:600}
.readback{border-top:1px solid #d2deef;margin-top:auto;padding-top:20px}
.tag{color:#127154;gap:8px;font-weight:600;font-size:18px}
.tag svg{width:23px;height:23px}
#verified{font-size:33px;line-height:50px;font-weight:600;margin-top:5px;color:#142546}
#verified.blank{font-size:25px;color:var(--dim);font-weight:500}
.captures{display:grid;grid-template-rows:1fr 1fr;gap:18px;min-width:0}
figure{margin:0;overflow:hidden;border-radius:17px;background:white;box-shadow:0 3px 9px #1d40780a,0 10px 22px #1d407807;border:1px solid #d9e2f1;display:grid;grid-template-rows:51px 1fr}
figure:last-child{border-color:#a7bff7}
.label{justify-content:space-between;height:51px;padding:0 22px;background:#fcfdff;border-bottom:1px solid #e2e8f2;font-weight:650;font-size:19px}
figure:last-child .label{background:#eaf1ff;color:#1c4fd2;border-color:#d9e4fa}
.zoom{font-size:15px;font-weight:500;color:#657693;font-variant-numeric:tabular-nums}
.crop{position:relative;overflow:hidden}
.crop img{position:absolute;top:0;left:0;display:block;max-width:none;transform-origin:top left}
.rail{display:grid;grid-template-columns:repeat(4,1fr);gap:16px;padding:29px 52px 0}
.stage{gap:11px;border-top:4px solid #d7e0ef;padding-top:13px;font-size:17px;color:#687993;font-weight:500}
.stage b{display:grid;place-items:center;width:27px;height:27px;border-radius:50%;background:#e4eaf4;font-size:15px;font-weight:600}
.stage.active{color:var(--blue);font-weight:700;border-color:var(--blue)}
.stage.active b{background:var(--blue);color:white}
.stage.complete{border-color:#95b4fa;color:#455b81}
.stage.complete b{background:#d9e6ff;color:#2957bc}
</style></head><body>
<header><div class="brand"><img id="mark">SkydiveKit</div><div class="sub">Windows capture sequence</div><div class="mode"></div></header>
<main>
<aside>
<div class="eyebrow" id="step"></div>
<h1></h1>
<div class="value"><span id="verb"></span><strong id="args"></strong></div>
<div class="metrics">
<div class="meta">Proposal time<b id="time"></b></div>
<div class="meta">Editor size<b id="size"></b></div>
</div>
<div class="readback"><div class="tag">
<svg viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="11" fill="#168062"/><path d="m6.5 12 3.6 3.6L17.5 8" stroke="white" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round"/></svg>
Verified editor text</div><div id="verified"></div></div>
</aside>
<div class="captures">
<figure><div class="label">Before<span class="zoom"></span></div><div class="crop"><img id="before"></div></figure>
<figure><div class="label">After<span class="zoom"></span></div><div class="crop"><img id="after"></div></figure>
</div>
</main>
<div class="rail"></div>
</body></html>`;

async function run() {
  check(process.argv.length === 3, 'Supply one local review folder.');
  const folder = resolve(process.argv[2]);
  const { trace, frames } = await readRun(folder);
  const mark = 'data:image/svg+xml;base64,' +
    (await readFile(join(root, 'playground', 'mark.svg'))).toString('base64');
  const { chromium } = createRequire(import.meta.url)('playwright');
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined, headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, deviceScaleFactor: 1,
      locale: 'en-US', offline: true, serviceWorkers: 'block' });
    await page.route('**/*', route => route.abort());
    await page.setContent(html);
    // Detect the extent of the first line once for a stable zoom across all eight real crops.
    // Canvas is only used to measure pixels. The displayed images always use the original PNGs.
    const zoom = await page.evaluate(async ({ frames, mark, labels, manual }) => {
      const logo = document.getElementById('mark');
      logo.src = mark;
      await logo.decode();
      document.querySelector('.mode').textContent = manual ? 'Scripted actions · No model' : 'DeepSeek Flash · Test policy';
      for (const [i, label] of labels.entries()) {
        const node = document.createElement('div');
        const number = document.createElement('b');
        number.textContent = i + 1;
        node.append(number, label);
        document.querySelector('.rail').append(node);
      }
      let right = 0, bottom = 0;
      for (const src of frames) {
        const image = new Image();
        image.src = src;
        await image.decode();
        const canvas = document.createElement('canvas');
        const w = canvas.width = Math.min(image.naturalWidth, 580);
        const h = canvas.height = Math.min(image.naturalHeight, 125);
        const ctx = canvas.getContext('2d');
        ctx.drawImage(image, 0, 0);
        const pixels = ctx.getImageData(0, 0, w, h).data;
        const bg = 4 * (w * (h - 1) + Math.floor(w / 2));
        for (let i = 0; i < pixels.length; i += 4) {
          const delta = Math.max(...[0, 1, 2].map(c => Math.abs(pixels[i + c] - pixels[bg + c])));
          if (delta > 65) {
            right = Math.max(right, (i / 4) % w + 1);
            bottom = Math.max(bottom, Math.floor(i / 4 / w) + 1);
          }
        }
      }
      const crop = document.querySelector('.crop');
      return Math.max(1, Math.floor(10 * Math.min(5, crop.clientWidth / (right + 22),
        crop.clientHeight / (bottom + 9))) / 10);
    }, { frames, mark, labels, manual: trace[0].mode === 'manual' });

    const outputs = [];
    for (const [i, item] of trace.entries()) {
      await page.evaluate(async ({ i, item, title, zoom, images }) => {
        const text = (selector, value) => { document.querySelector(selector).textContent = value; };
        text('#step', 'NOTEPAD    /    STEP 0' + item.step + ' OF 04');
        text('h1', title);
        const a = item.action;
        text('#verb', a.kind === 'click' ? 'Click' : a.kind === 'key' ? 'Key' : 'Type');
        text('#args', a.kind === 'click' ? a.x + ', ' + a.y : a.kind === 'key' ? 'Backspace' : a.text);
        text('#time', item.proposal_ms.toLocaleString('en-US') + ' ms');
        text('#size', item.size.join(' × ') + ' px');
        text('#verified', item.verified_text || 'Empty document');
        document.querySelector('#verified').classList.toggle('blank', !item.verified_text);
        document.querySelectorAll('.rail > div').forEach((node, j) => {
          node.className = 'stage ' + (i === j ? 'active' : i > j ? 'complete' : '');
        });
        const elements = [...document.querySelectorAll('.crop img')];
        for (const [index, image] of elements.entries()) {
          image.src = images[index];
          await image.decode();
          image.style.transform = 'scale(' + zoom + ')';
          image.closest('figure').querySelector('.zoom').textContent = 'Top-left crop  ·  ' + zoom.toFixed(1) + '×';
        }
        await document.fonts.ready;
      }, { i, item, title: titles[i], zoom, images: frames.slice(i * 2, i * 2 + 2) });
      outputs.push(await page.screenshot({ type: 'png', animations: 'disabled' }));
    }
    for (const [i, buffer] of outputs.entries()) {
      const file = join(folder, 'step-' + (i + 1) + '.png');
      const stat = await lstat(file).catch(e => { if (e.code !== 'ENOENT') throw e; });
      check(!stat || (stat.isFile() && stat.nlink === 1 && !stat.isSymbolicLink()), 'Unsafe output.');
      await writeFile(file, buffer, { flag: stat ? 'w' : 'wx' });
    }
    console.log('Rendered four 1280 × 720 Notepad review frames locally.');
  } finally { await browser.close(); }
}

run().catch(() => {
  // Withhold internal paths, raw trace contents and browser diagnostics from output.
  console.error('Could not render this run. Check the review folder, four-step trace, eight PNGs and Chromium installation.');
  process.exitCode = 1;
});
