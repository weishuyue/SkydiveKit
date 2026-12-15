// Invoked by dsh-smoke with an isolated profile. Only the screen picker is
// replaced. The media stream, DSH UI, command transport and host are real.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const { chromium } = createRequire(import.meta.url)('playwright');

export async function exercisePanel(url, live) {
  const env = { ...process.env };
  delete env.DEEPSEEK_API_KEY;
  // Optional native-picker test targets only a uniquely named page inside
  // this new headless browser. Never select a monitor or an OS window.
  const nativeTab = process.argv.includes('--tab');
  if (nativeTab && live) throw new Error('Run the native tab test without a model.');
  const title = 'SkydiveKit-' + randomUUID();
  const browser = await chromium.launch({ env, executablePath: process.env.CHROME_PATH || undefined,
    args: nativeTab ? ['--auto-select-tab-capture-source-by-title=' + title] : [] });
  try {
    const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1400, height: 920 } });
    const page = await context.newPage();
    page.setDefaultTimeout(8000);
    const png = await readFile(new URL('../src-tauri/tests/fixtures/dense/24.png', import.meta.url), 'base64');
    if (nativeTab) {
      const source = await page.context().newPage();
      await source.setContent('<title>' + title + '</title><body style="background:rgb(15,145,95)">Synthetic tab</body>');
      await page.bringToFront();
    } else await page.addInitScript(data => {
      window.testCapture = { mode: 'window', requests: [] };
      const fixture = window.testCapture;
      Object.defineProperty(navigator.mediaDevices, 'getDisplayMedia', { value: async options => {
        fixture.requests.push(options);
        const mode = fixture.mode;
        if (mode === 'deny') throw new DOMException('cancelled', 'NotAllowedError');
        const image = new Image();
        image.src = 'data:image/png;base64,' + data;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        canvas.getContext('2d').drawImage(image, 0, 0);
        const stream = canvas.captureStream(5);
        const [track] = stream.getVideoTracks();
        const settings = track.getSettings();
        track.getSettings = () => ({ ...settings, displaySurface: mode === 'delay' ? 'window' : mode });
        fixture.track = track;
        fixture.canvas = canvas;
        if (mode === 'delay') await new Promise(resolve => { fixture.resume = resolve; });
        return stream;
      } });
    }, png);
    await page.goto(url);
    const button = name => page.getByRole('button', { name, exact: true });
    await button('继续').click();
    const close = button('关闭').first();
    const skip = button('跳过');
    for (const step of [close, skip]) {
      const shown = await step.waitFor({ timeout: 1500 }).then(() => true, () => false);
      if (shown) await step.click();
    }
    await button('打开右侧边栏').click();
    await page.getByRole('button', { name: /SkydiveKit/ }).first().click();
    const panel = page.getByRole('region', { name: 'SkydiveKit 窗口定位' });
    const choose = button('选择窗口');
    const freeze = button('截取一帧并停止共享');
    const send = button('发送这一帧并定位');
    const mode = value => page.evaluate(v => { window.testCapture.mode = v; }, value);
    const ended = () => page.waitForFunction(() => window.testCapture.track.readyState === 'ended');
    await choose.waitFor();
    if (nativeTab) {
      await choose.click();
      await freeze.waitFor();
      const track = await panel.locator('video').evaluateHandle(v => v.srcObject.getVideoTracks()[0]);
      assert.equal(await track.evaluate(t => t.getSettings().displaySurface), 'browser');
      await freeze.click();
      await panel.locator('img').waitFor();
      assert.equal(await track.evaluate(t => t.readyState), 'ended');
      const rgb = await panel.locator('img').evaluate(async img => {
        await img.decode();
        const c = document.createElement('canvas').getContext('2d');
        c.drawImage(img, 0, 0, 1, 1);
        return Array.from(c.getImageData(0, 0, 1, 1).data.slice(0, 3));
      });
      assert.ok(rgb.every((v, i) => Math.abs(v - [15, 145, 95][i]) < 10), 'unexpected test tab pixels ' + rgb);
      console.log('Passed native Chrome tab capture, color verification and track disposal.');
      return;
    }
    assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
    await mode('deny');
    await choose.click();
    await panel.getByText(/未获得共享权限/).waitFor();
    await mode('monitor');
    await choose.click();
    await panel.getByText(/请选择单个窗口/).waitFor();
    await ended();
    await mode('delay');
    await choose.click();
    await page.waitForFunction(() => !!window.testCapture.resume);
    await button('停止共享').click();
    await page.evaluate(() => window.testCapture.resume());
    await ended();
    await mode('window');
    await choose.click();
    await freeze.waitFor();
    await button('收起右侧边栏').click();
    await ended();
    await button('打开右侧边栏').click();
    await choose.click();
    await freeze.waitFor();
    await page.evaluate(() => {
      const { track } = window.testCapture;
      track.stop();
      track.dispatchEvent(new Event('ended'));
    });
    await panel.getByText(/共享已结束/).waitFor();
    console.log('Passed picker cancellation, full-screen rejection, late grant, sidebar collapse and track end.');
    await choose.click();
    await freeze.click();
    await ended();
    await panel.getByText(/1920 × 1080/).waitFor();
    assert.equal(await send.isDisabled(), true);
    await button('丢弃截图').click();
    assert.equal(await panel.locator('img').count(), 0);
    await mode('browser');
    await choose.click();
    await freeze.click();
    await ended();
    const input = panel.getByRole('textbox');
    await input.fill('点击“设计规范.pdf”这一行左边的复选框。');
    await send.waitFor();
    assert.equal(await send.isEnabled(), true);
    assert.ok(await page.evaluate(() => window.testCapture.requests.every(o => o.audio === false)));
    console.log('Passed local preview, freeze, track disposal, discard and task validation.');
    if (!live) return;
    const layouts = JSON.parse(await readFile(new URL('../src-tauri/tests/fixtures/dense/cases.json', import.meta.url)));
    const cases = layouts.find(row => row.size === 24).cases;
    const misses = [];
    let previewSaved = false;
    for (const { id, task, bounds } of cases) {
      await input.fill(task);
      await send.click();
      const response = panel.locator('[role=status],[role=alert]');
      await response.waitFor({ timeout: 40000 });
      const text = await response.innerText();
      console.log(id, text);
      const point = /^建议位置 \((\d+), (\d+)\)/.exec(text);
      const mark = panel.locator('.sdk-point');
      if (!point) {
        assert.match(text, /^已停止/);
        assert.equal(await mark.count(), 0);
        if (bounds) misses.push(id);
        continue;
      }
      if (!bounds || +point[1] < bounds[0] || +point[1] >= bounds[2] ||
          +point[2] < bounds[1] || +point[2] >= bounds[3]) misses.push(id);
      const dot = await mark.boundingBox();
      const img = await panel.locator('img').boundingBox();
      assert.ok(Math.abs(dot.x + dot.width / 2 - img.x - img.width * point[1] / 1920) < 1);
      assert.ok(Math.abs(dot.y + dot.height / 2 - img.y - img.height * point[2] / 1080) < 1);
      if (!previewSaved && !misses.includes(id) && process.argv.includes('--preview')) {
        previewSaved = true;
        await panel.screenshot({ path: '.local/dsh-panel.png' });
      }
      await input.fill('另一个目标');
      assert.equal(await mark.count(), 0);
    }
    assert.deepEqual(misses, [], 'Live UI misses: ' + misses.join(', '));
  } finally {
    await browser.close();
  }
}
