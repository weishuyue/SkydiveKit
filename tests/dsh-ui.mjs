// Invoked by dsh-smoke with an isolated profile. Only the screen picker is
// replaced. The media stream, DSH UI, command transport and host are real.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';

const { chromium } = createRequire(import.meta.url)('playwright');

// Playwright waits for child "close", which also waits for inherited pipes.
// On Mac, Chrome helpers may retain the pipe long after the browser exits.
async function launchPanelBrowser(options) {
  if (process.platform !== 'darwin' || !options.executablePath) return chromium.launch(options);
  const server = await chromium.launchServer({ ...options, host: '127.0.0.1', port: 0 });
  const child = server.process();
  const release = () => {
    child.stdout?.destroy();
    child.stderr?.destroy();
  };
  if (child.exitCode !== null || child.signalCode) release();
  else child.once('exit', release);
  try {
    const client = await chromium.connect(server.wsEndpoint());
    return {
      newContext: settings => client.newContext(settings),
      async close() {
        try { await client.close(); } finally { await server.close(); }
      },
    };
  } catch (error) {
    await server.close();
    throw error;
  }
}

export async function exercisePanel(url, live, fixture) {
  const env = { ...process.env };
  delete env.DEEPSEEK_API_KEY;
  // Optional native-picker test targets only a uniquely named page inside
  // this new headless browser. Never select a monitor or an OS window.
  const nativeTab = process.argv.includes('--tab');
  const code = String(100000 + Math.floor(Math.random() * 900000));
  const title = 'SkydiveKit-' + randomUUID();
  const browser = await launchPanelBrowser({ env, executablePath: process.env.CHROME_PATH || undefined,
    args: nativeTab ? ['--auto-select-tab-capture-source-by-title=' + title] : [] });
  try {
    const context = await browser.newContext({ locale: 'zh-CN', viewport: { width: 1400, height: 920 } });
    const page = await context.newPage();
    const assertQuiet = async () => {
      // The isolated profile starts empty. After stop, any listening row
      // left in the conversation would be a persisted launcher command.
      assert.equal(await page.getByText('正在聆听', { exact: true }).count(), 0);
      assert.equal(await page.getByText('skydive', { exact: true }).count(), 0);
    };
    page.setDefaultTimeout(8000);
    const watch = process.argv.includes('--watch');
    const imagePath = watch ? 'ocr.png' : 'dense/24.png';
    const png = await readFile(new URL('../src-tauri/tests/fixtures/' + imagePath, import.meta.url), 'base64');
    if (nativeTab) {
      const source = await page.context().newPage();
      await source.setContent(`<title>${title}</title>
        <style>body{margin:0;background:rgb(15,145,95);display:grid;place-items:center;height:100vh}
        main{background:white;padding:60px 90px;border-radius:25px;color:#143543;text-align:center;font:36px system-ui}
        strong{display:block;font: bold 96px monospace;letter-spacing:8px;margin-top:24px}</style>
        <main>SkydiveKit · 测试编号<strong>${code}</strong></main>`);
      await source.waitForFunction(expected => document.title === expected, title);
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
        fixture.image = image;
        fixture.track = track;
        fixture.canvas = canvas;
        if (mode === 'delay') await new Promise(resolve => { fixture.resume = resolve; });
        return stream;
      } });
    }, png);
    const dialogue = process.argv.includes('--one-click-dialogue');
    const oneClick = process.argv.includes('--desktop') && (!live || dialogue);
    await page.goto(url);
    const button = name => page.getByRole('button', { name, exact: true });
    await button('继续').click();
    const close = button('关闭').first();
    const skip = button('跳过');
    for (const step of [close, skip]) {
      const shown = await step.waitFor({ timeout: 1500 }).then(() => true, () => false);
      if (shown) await step.click();
    }
    if (oneClick) {
      const entry = button('SkydiveKit');
      await entry.waitFor();
      const [newSession, voice, plugins] = await Promise.all(
        [button('新建会话').filter({ hasText: '新会话' }), entry, button('插件')].map(item => item.boundingBox()));
      assert.ok(newSession && voice && plugins && newSession.y + newSession.height <= voice.y && voice.y + voice.height <= plugins.y,
        'SkydiveKit should sit directly below New Session and above Plugins');
      await entry.click();
      await entry.and(page.locator('[aria-current="page"]')).waitFor();
      console.log('Left sidebar order confirmed: New Session, SkydiveKit, Plugins.');
      const pane = page.getByRole('region', { name: 'SkydiveKit 桌面语音' });
      const launch = pane.getByRole('button', { name: '启动', exact: true });
      await launch.waitFor();
      // Opening the global panel is navigation only. Leaving and returning
      // must not create a conversation or start a capture.
      await button('插件').click();
      await pane.waitFor({ state: 'hidden' });
      await entry.click();
      await launch.waitFor();
      const mode = pane.getByRole('radio', { name: '每次确认' });
      const auto = pane.getByRole('radio', { name: '无需确认' });
      const selected = value => pane.locator('.sdk-modes button[aria-checked=true]:enabled').filter({hasText:value==='all'?'每次确认':'无需确认'}).waitFor();
      await mode.waitFor();
      assert.equal(await pane.locator('input,textarea').count(), 0);
      assert.equal(await pane.locator('.sdk-modes button').count(),2);
      const approvalTest = process.argv.includes('--spoken-stop') && !process.argv.includes('--one-click-app');
      if (approvalTest) {
        assert.ok(fixture?.result);
        await selected('all');
        await auto.click();
        await selected('never');
        await pane.getByText(/发送、删除和付款/).waitFor();
        await pane.getByRole('radio',{name:'声波'}).click();
        await pane.locator('[aria-label="声波"][aria-checked=true]').waitFor();
        await button('插件').click();
        await pane.waitFor({ state: 'hidden' });
        await entry.click();
        await selected('never');
        assert.equal(await pane.getByRole('radio',{name:'声波'}).getAttribute('aria-checked'),'true');
        await mode.click();
        await selected('all');
        console.log('Two approval modes and dock icons saved across navigation.');
      }
      if (process.argv.includes('--keychain')) await pane.getByText(/直连 DeepSeek 官方 API/).waitFor();
      if (process.env.SKYDIVEKIT_LAUNCH_PREVIEW) {
        await pane.locator('.sdk-modes button[aria-checked=true]').waitFor();
        await pane.locator('.sdk-wrap').screenshot({ path: process.env.SKYDIVEKIT_LAUNCH_PREVIEW });
      }
      const launchApp = process.argv.includes('--one-click-app');
      const spokenStop = process.argv.includes('--spoken-stop') || launchApp || dialogue;
      if (spokenStop) {
        await launch.click();
        await pane.getByRole('status').filter({ hasText: '正在等待麦克风授权' }).waitFor({timeout:20000}).catch(async err=>{throw Error(await pane.innerText(),{cause:err});});
        assert.equal(await pane.locator('.sdk-start').count(), 1);
        await pane.getByRole('button', { name: '取消启动' }).click();
        await launch.waitFor();
        assert.equal(await readFile(fixture.result.replace(/result$/, 'cancelled'), 'utf8'), 'cancelled');
        assert.equal(await pane.getAttribute('data-phase'), 'idle');
        console.log('Cancelled during simulated permission wait before voice startup.');
        if (!dialogue && !launchApp) {
          await launch.click();
          await pane.getByRole('status').filter({ hasText: '正在聆听' }).waitFor({ timeout: 35000 });
          await pane.getByRole('alert').filter({ hasText: '麦克风连接中断' }).waitFor();
          await launch.waitFor();
          assert.equal(await pane.locator('.sdk-start').count(), 1);
          console.log('Simulated microphone loss left a visible error and a single retry button.');
        }
      }
      for (let attempt = 0; attempt < (spokenStop ? 1 : 2); attempt++) {
        await launch.click();
        try {
          await pane.locator('[role=alert], [role=status]').filter({ hasText: /正在聆听/ })
            .or(pane.getByRole('alert')).waitFor({ timeout: 35000 });
          assert.equal(await pane.getAttribute('data-phase'), 'live', await pane.innerText());
          assert.equal(await pane.locator('.sdk-start').count(), 1);
          console.log('DSH one-click listening confirmed', attempt + 1);
          if (spokenStop) {
            if (!dialogue && !launchApp) {
              assert.ok(await mode.isDisabled());
              assert.equal(await mode.getAttribute('aria-checked'), 'true');
              await pane.getByText(/点击浮动栏的开始键/).waitFor();
              await pane.getByText('正在聆听', { exact: true }).waitFor({ timeout: 35000 });
              console.log('Manual pause disabled both streams and resumed in the same DSH session.');
            }
            if (dialogue && !live) {
              await pane.getByRole('status').filter({ hasText: '上一条指令未完成' }).waitFor({ timeout: 20000 });
              assert.equal(await pane.getAttribute('data-phase'), 'paused');
              await pane.getByRole('button', { name: '停止', exact: true }).waitFor();
              await pane.getByText('正在聆听', { exact: true }).waitFor();
              console.log('A malformed reply kept the same microphone session open for the next question.');
            }
            try {
              await launch.waitFor({ timeout: dialogue ? 70000 : 15000 });
            } catch (error) {
              const status = await readFile(fixture.result.replace(/result$/, 'voice-state'), 'utf8').catch(() => 'unknown');
              throw Error('Waiting for spoken stop, last voice state was ' + status, { cause: error });
            }
            if (dialogue) {
              assert.equal(await readFile(fixture.result, 'utf8'), 'blue interrupted green stopped');
              console.log((process.argv.includes('--keychain') ? 'Keychain DeepSeek' : live ? 'Live DeepSeek' : 'Offline replay') + ' confirmed first answer, interruption, updated screen, previous answer recall and spoken stop.');
              assert.equal(await pane.getAttribute('data-phase'), 'idle');
              await pane.getByRole('button',{name:'历史对话'}).click();
              await pane.locator('.sdk-list article').first().waitFor();
              assert.match(await pane.locator('.sdk-list').innerText(),/蓝|藍/);
              const search = pane.getByRole('searchbox',{name:'搜索历史对话'});
              await search.fill('no-such-turn-476');
              await pane.getByText('没有匹配的对话。').waitFor();
              await search.fill('');
              const clickHistory = name => pane.getByRole('button',{name,exact:true}).click();
              if (process.env.SKYDIVEKIT_HISTORY_PREVIEW)
                await pane.locator('.sdk-wrap').screenshot({path:process.env.SKYDIVEKIT_HISTORY_PREVIEW});
              const beforeFilter = await pane.locator('.sdk-list article').count();
              await clickHistory('今天');
              assert.equal(await pane.locator('.sdk-list article').count(),beforeFilter);
              await clickHistory('最近七天');
              assert.equal(await pane.locator('.sdk-list article').count(),beforeFilter);
              await clickHistory('重置筛选');
              const firstRow=pane.locator('.sdk-list article').first();
              const question=await firstRow.locator('strong').innerText();
              const answer=await firstRow.locator('p').innerText();
              await search.fill(question.slice(0,2)+' '+answer.slice(0,2));
              assert.ok(await pane.locator('.sdk-list article').count()>0);
              const downloadPromise=page.waitForEvent('download');
              await clickHistory('导出结果');
              const download=await downloadPromise;
              const chunks=[];
              for await(const chunk of await download.createReadStream()) chunks.push(chunk);
              const contents=Buffer.concat(chunks).toString('utf8');
              assert.ok(contents.includes(question));
              assert.ok(contents.includes(answer));
              await clickHistory('重置筛选');
              await clickHistory('运行检查');
              await pane.getByText('本机语音',{exact:true}).waitFor();
              await clickHistory('重新检查');
              await clickHistory('历史对话');
              await pane.locator('.sdk-list article').first().waitFor();
              console.log('History date filters, multi-term search, text export and diagnostics passed.');
              await pane.locator('.sdk-run-history summary').click();
              await pane.locator('.sdk-run-history article').first().waitFor();
              assert.match(await pane.locator('.sdk-run-history').innerText(),/总耗时.*秒/);
              assert.match(await pane.locator('.sdk-run-history').innerText(),/模型请求/);
              await clickHistory('保存到本机');
              await clickHistory('确认保存');
              await clickHistory('关闭保存');
              await clickHistory('确认关闭');
              await pane.getByRole('button',{name:'保存到本机'}).waitFor();
              await clickHistory('清空历史');
              await clickHistory('取消');
              await pane.locator('.sdk-list article').first().waitFor();
              await clickHistory('清空历史');
              await clickHistory('确认清空');
              await pane.getByText(/还没有对话/).waitFor();
              await assertQuiet();
              return;
            }
            assert.equal(await readFile(fixture.result, 'utf8'), launchApp ? 'calculator stopped' : 'all resumed stopped');
            if (approvalTest) await selected('all');
            if (launchApp) console.log('Real Calculator launched by local Mandarin speech and stayed frontmost through spoken stop.');
            console.log('Spoken Mandarin stop returned the panel to idle.');
          }
        } finally {
          const stop = pane.getByRole('button', { name: /停止|取消启动/ });
          if (await stop.isVisible()) await stop.click();
        }
        await launch.waitFor();
        assert.equal(await pane.getAttribute('data-phase'), 'idle');
      }
      await assertQuiet();
      return;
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
    if (process.argv.includes('--desktop')) {
      const state = panel.getByRole('status');
      try {
        if (live) await panel.getByRole('checkbox', { name: /使用 DSH 的 DeepSeek 配置/ }).check();
        await button('打开桌面语音').click();
        await state.filter({ hasText: '桌面浮动栏已打开。' }).waitFor({ timeout: 18000 });
        console.log(await state.innerText());
        if (live) {
          assert.match(await state.innerText(), /已连接 DSH/);
          let result, progress;
          const questions = process.argv.includes('--display-questions') || (process.argv.includes('--titles') && process.argv.includes('--live'));
          for (let i = 0; i < (questions || process.argv.includes('--round-trip') ? 530 : 300) && !result; i++) {
            if (questions || process.argv.includes('--titles') || process.argv.includes('--cross-app') || process.argv.includes('--changes') || process.argv.includes('--visual-point')) {
              const step = await readFile(fixture.result.replace(/result$/, 'progress'), 'utf8').catch(() => '');
              if (step && step !== progress && /^[a-z0-9 -]{1,50}$/iu.test(step)) console.log(progress = step);
            }
            result = await readFile(fixture.result, 'utf8').catch(() => '');
            if (!result) await page.waitForTimeout(200);
          }
          assert.equal(result, 'pass');
          console.log(process.argv.includes('--interrupt') ? (questions ? 'Live DeepSeek' : 'Offline replay') + ' showed a partial answer, stopped on speech, selected the new window and answered with clean context.'
            : process.argv.includes('--titles') && questions ? 'DeepSeek read isolated pages across a spoken window switch and recalled both cities from a blank frame.'
            : process.argv.includes('--titles') ? 'DSH rejected a duplicate title, selected only the named Chrome window, returned and stopped by voice offline.'
            : process.argv.includes('--document-title') ? 'One utterance switched displays and selected the verified TextEdit document by title from Chrome.'
            : process.argv.includes('--combined') ? (questions
            ? 'One utterance switched the display, activated TextEdit and asked DeepSeek to read the verified document. Both cities were recalled in order.'
            : 'One utterance switched the display, activated TextEdit and selected the verified document locally.')
            : questions ? 'DeepSeek read the isolated Chrome and TextEdit images across two displays and recalled both cities in order with a blank image.'
            : process.argv.includes('--displays') ? 'DSH switched the live share between two monitors, switched Chrome tabs, selected the temporary TextEdit document and stopped by voice without a model request.'
            : process.argv.includes('--before-speech') && process.argv.includes('--native-screen') ? 'DSH replay verified two Chrome windows in order before speech without uploading screenshots.'
            : process.argv.includes('--before-speech') ? (process.argv.includes('--replay') ? 'DSH replay' : 'Live DSH') + ' compared blue, orange, blue before speech and excluded the later green frame.'
            : process.argv.includes('--changes') ? (process.argv.includes('--replay') ? 'DSH replay' : 'Live DSH') + (process.argv.includes('--transient') ? ' detected a transient orange circle between identical blue frames.' : ' compared blue and orange frames across one spoken request.')
            : process.argv.includes('--moved-point') ? 'DSH replay discarded the prior location after the Chrome button moved.'
            : process.argv.includes('--visual-point') ? (process.argv.includes('--replay') ? 'DSH replay' : 'Live DSH') + ' pointed inside the Chrome mute button without clicking, then stopped by voice.'
            : process.argv.includes('--cancel-input') ? 'DSH showed the real field and selection review. Spoken stop closed it and both fields stayed empty.'
            : process.argv.includes('--divert-input') ? 'DSH blocked text after the focused field changed inside the same Chrome window.'
            : process.argv.includes('--transfer') ? (process.argv.includes('--replay') ? 'DSH replay' : 'Live DeepSeek') + ' verified the requested city in only the original Chrome field after returning from TextEdit with a fixture review decision.'
            : process.argv.includes('--stop-return') ? 'DSH stopped while waiting for the return capture, discarded the late video track and sent no further requests or input.'
            : process.argv.includes('--across-screens') ? (process.argv.includes('--replay') ? 'DSH replay' : 'Live DeepSeek') + ' verified TextEdit on display two, returned to the original Chrome window on display one, switched tabs and stopped with the same audio session.'
            : process.argv.includes('--by-app') ? (process.argv.includes('--replay') ? 'DSH replay' : 'Live DeepSeek') + ' read TextEdit after local activation, returned to the original Chrome tab, reported both cities in order, selected the document locally and stopped.'
            : process.argv.includes('--round-trip') ? (process.argv.includes('--replay') ? 'DSH replay' : 'Live DeepSeek') + ' verified a five-action Chrome to TextEdit round trip, selection, original window, first tab and ordered answer.'
            : process.argv.includes('--native-screen') && process.argv.includes('--editor') ? 'DSH replay verified both Chrome tabs and the TextEdit line before and after selection on the Mac display, offline.'
            : process.argv.includes('--native-screen') ? 'DSH replay verified both Chrome windows on the Mac display without uploading screenshots.'
            : process.argv.includes('--windows') ? (process.argv.includes('--replay') ? 'DSH replay' : 'Live DSH') + ' switched between two Chrome windows, read the second page, opened Calculator and stopped.'
            : process.argv.includes('--editor') ? (process.argv.includes('--replay') ? 'DSH replay' : 'Live DSH') + ' read Chrome tab two, switched to TextEdit, selected the document and reported both cities in one voice turn.'
            : process.argv.includes('--tabs') ? (process.argv.includes('--replay') ? 'DSH replay' : 'Live DSH') + ' switched Chrome tabs by shortcut, checked the second tab, opened Calculator and stopped.'
            : process.argv.includes('--replay') ? 'DSH replay passed with local speech, real Chrome and Calculator, and scripted model responses.'
            : process.argv.includes('--cross-app') ? 'DSH voice scrolled Chrome, launched Calculator, answered a follow-up and stopped.'
            : process.argv.includes('--calculator')
            ? 'DSH DeepSeek opened Calculator by voice, verified focus and cancelled the approval on spoken stop.'
            : 'DSH DeepSeek returned a validated click and confirmed the second fixture.');
        }
      } finally {
        await button('退出浮动栏').click();
        await state.filter({ hasText: '桌面浮动栏已关闭。' }).waitFor();
      }
      return;
    }
    if (process.argv.includes('--mac') && !process.argv.includes('--mic')) {
      const { exerciseMac } = await import('./dsh-mac-ui.mjs');
      return await exerciseMac(page, button, live, fixture);
    }
    if (process.argv.includes('--control') && !process.argv.includes('--mic')) {
      const { exerciseControl } = await import('./dsh-control-ui.mjs');
      return await exerciseControl(page, button, live);
    }
    if (process.argv.includes('--explore') || process.argv.includes('--public')) {
      const { exerciseExplorer } = await import('./dsh-explore-ui.mjs');
      return await exerciseExplorer(page, button, live);
    }
    if (process.argv.includes('--mic') || process.argv.includes('--voice') || process.argv.includes('--dialogue') || process.argv.includes('--tour')) {
      const { exerciseVoice } = await import('./dsh-voice-ui.mjs');
      return await exerciseVoice(page, panel, button, live, fixture);
    }
    if (process.argv.includes('--form')) return await exerciseForm(page, button, live);
    if (process.argv.includes('--options')) return await exerciseOptions(page, button, live);
    if (process.argv.includes('--browser')) return await exerciseBrowser(page, button, live);
    if (process.argv.includes('--archive')) {
      await exerciseArchive(page, button, live);
      return;
    }
    if (process.argv.includes('--lab')) {
      await exerciseLab(page, button, live);
      return;
    }
    if (nativeTab) {
      await page.bringToFront();
      await page.waitForFunction(() => document.hasFocus() && !document.hidden);
      await choose.click();
      const alert = panel.getByRole('alert');
      await freeze.or(alert).waitFor({ timeout: 20000 });
      if (await alert.isVisible()) throw new Error(await alert.innerText());
      const track = await panel.locator('video').evaluateHandle(v => v.srcObject.getVideoTracks()[0]);
      assert.equal(await track.evaluate(t => t.getSettings().displaySurface), 'browser');
      await page.waitForFunction(() => {
        const video = document.querySelector('.sdk-pane video');
        if (!video || video.readyState < 2) return false;
        const c = document.createElement('canvas').getContext('2d');
        c.drawImage(video, 0, 0, 80, 80, 0, 0, 1, 1);
        return Math.abs(c.getImageData(0, 0, 1, 1).data[1] - 145) < 10;
      });
      await freeze.click();
      await panel.locator('img').waitFor();
      assert.equal(await track.evaluate(t => t.readyState), 'ended');
      const rgb = await panel.locator('img').evaluate(async img => {
        await img.decode();
        const c = document.createElement('canvas').getContext('2d');
        c.drawImage(img, 0, 0, 80, 80, 0, 0, 1, 1);
        return Array.from(c.getImageData(0, 0, 1, 1).data.slice(0, 3));
      });
      assert.ok(rgb.every((v, i) => Math.abs(v - [15, 145, 95][i]) < 10), 'unexpected test tab pixels ' + rgb);
      console.log('Passed native Chrome tab capture, color verification and track disposal.');
      if (live) {
        await panel.getByRole('textbox').fill('画面中央的六位测试编号是多少？仅回答六个数字。');
        await button('发送这一帧并提问').click();
        await panel.getByText('读屏结果「' + code + '」', { exact: true }).waitFor({ timeout: 35000 });
        console.log('DeepSeek read the random six digits from real Chrome tab capture.');
        if (process.argv.includes('--preview')) await panel.screenshot({ path: '.local/dsh-tab18.png' });
      }
      return;
    }
    assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
    if (watch) {
      await choose.click();
      await freeze.waitFor();
      const input = panel.getByRole('textbox');
      const consent = panel.getByRole('checkbox');
      const start = button('开始连续观察');
      const stop = button('停止观察并结束共享');
      assert.ok(await consent.isDisabled());
      await input.fill('定位');
      await consent.check();
      await input.fill('定位文字为 SKYDIVE 的按钮中心。');
      assert.ok(!await consent.isChecked());
      assert.ok(await start.isDisabled());
      await consent.check();
      if (!live) {
        // Finish before the first frame settles. No credentials in this host.
        await start.click();
        await stop.click();
        await ended();
        await choose.click();
        await freeze.waitFor();
        assert.ok(!await consent.isChecked());
        await consent.check();
        await start.click();
        await button('收起右侧边栏').click();
        await ended();
        console.log('Passed continuous consent, edit invalidation and capture disposal.');
        return;
      }
      await start.click();
      const state = panel.getByRole('progressbar');
      const marker = panel.locator('.sdk-point');
      const result = panel.getByRole('status');
      const read = async n => {
        await panel.getByText('等待画面变化', { exact: true }).waitFor({ timeout: 35000 });
        assert.equal(await state.getAttribute('value'), String(n));
        console.log('Frame', n, await result.innerText());
      };
      const draw = async mode => {
        await page.evaluate(mode => {
          const { canvas, image } = window.testCapture;
          const ctx = canvas.getContext('2d');
          ctx.fillStyle = '#f5f7fa';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          if (mode === 'right') {
            ctx.drawImage(image, 0, 0, 400, 200, 400, 0, 400, 200);
            ctx.drawImage(image, 400, 0, 400, 200, 0, 0, 400, 200);
          } else {
            ctx.drawImage(image, 400, 0, 400, 200, 400, 0, 400, 200);
          }
        }, mode);
        await marker.waitFor({ state: 'detached' });
        await result.waitFor({ state: 'detached' });
      };
      const hit = async left => {
        const point = /^建议位置 \((\d+), (\d+)\)/.exec(await result.innerText());
        assert.ok(point && +point[1] >= left && +point[1] < left + 340 &&
          +point[2] >= 40 && +point[2] < 160);
        assert.equal(await marker.count(), 1);
      };
      await read(1);
      await hit(40);
      // Remain stationary for longer than the rate limit.
      await page.waitForTimeout(3600);
      assert.equal(await state.getAttribute('value'), '1');
      if (process.argv.includes('--preview')) await panel.screenshot({ path: '.local/dsh-observe.png' });
      await draw('right');
      await read(2);
      await hit(440);
      await draw('absent');
      await read(3);
      assert.equal(await marker.count(), 0);
      assert.match(await result.innerText(), /未能确认目标/);
      await stop.click();
      await ended();
      console.log('Passed live static suppression, movement, absence and stop.');
      return;
    }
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
    const ask = button('发送这一帧并提问');
    assert.ok(await ask.isDisabled());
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
    assert.ok(await ask.isEnabled());
    assert.ok(await page.evaluate(() => window.testCapture.requests.every(o => o.audio === false)));
    console.log('Passed local preview, freeze, track disposal, discard and task validation.');
    if (!live) return;
    if (process.argv.includes('--read')) {
      await input.fill('文件列表第一行的文件名是什么？只答完整文件名，包含扩展名。');
      await ask.click();
      await panel.getByText('读屏结果「年度规划.pdf」', { exact: true }).waitFor({ timeout: 35000 });
      assert.equal(await panel.locator('.sdk-point').count(), 0);
      if (process.argv.includes('--preview')) await panel.screenshot({ path: '.local/dsh-read.png' });
      await input.fill('更换问题');
      assert.equal(await panel.getByRole('status').count(), 0);
      console.log('Read first filename via DSH, no marker. Editing cleared the answer.');
      return;
    }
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

async function exerciseLab(page, button, live) {
  await button('模拟点击').click();
  const lab = page.getByRole('region', { name: 'SkydiveKit 模拟点击' });
  const canvas = lab.locator('canvas');
  const propose = button('本地演练');
  const approve = button('确认模拟点击');
  const swap = button('交换顺序');
  const alert = lab.getByRole('alert');
  const status = lab.getByRole('status');
  await canvas.evaluate(el => {
    window.labEvents = [];
    el.addEventListener('click', e => window.labEvents.push([e.clientX, e.clientY]), true);
  });
  const count = () => page.evaluate(() => window.labEvents.length);
  const pixels = () => canvas.evaluate(el => el.toDataURL());

  // Approval must not survive layout A -> B -> A or a different target.
  const original = await pixels();
  await propose.click();
  await approve.or(alert).waitFor();
  if (await alert.isVisible()) throw new Error(await alert.innerText());
  assert.equal(await count(), 0);
  await swap.click();
  assert.match(await status.innerText(), /失效/);
  await swap.click();
  assert.equal(await pixels(), original);
  assert.equal(await approve.count(), 0);
  await propose.click();
  await button('更换目标').click();
  assert.equal(await approve.count(), 0);
  await button('更换目标').click();
  await propose.click();
  await page.keyboard.press('Escape');
  assert.equal(await approve.count(), 0);
  await propose.click();
  await button('取消').click();
  assert.equal(await approve.count(), 0);
  assert.equal(await count(), 0);

  // A one-pixel edit outside the control invalidates the entire snapshot.
  await propose.click();
  await canvas.evaluate(el => el.getContext('2d').fillRect(0, 0, 1, 1));
  await approve.click();
  assert.match(await alert.innerText(), /未执行/);
  assert.equal(await count(), 0);
  await button('重置收件箱').click();

  // No fall-through to an obscuring element.
  await propose.click();
  await canvas.evaluate(el => {
    const cover = document.createElement('div');
    cover.id = 'test-cover';
    cover.style.cssText = 'position:absolute;inset:0;z-index:5';
    el.parentNode.append(cover);
  });
  await approve.click();
  assert.match(await alert.innerText(), /未执行/);
  assert.equal(await count(), 0);
  await page.locator('#test-cover').evaluate(el => el.remove());

  // Swallow a dispatched event. The verifier must detect the missing effect.
  await propose.click();
  await canvas.evaluate(el => el.addEventListener('click', e => e.preventDefault(), { capture: true, once: true }));
  await approve.click();
  assert.match(await alert.innerText(), /未自动重试/);
  assert.equal(await count(), 1);
  assert.equal(await pixels(), original);
  assert.equal(await approve.count(), 0);
  // Corrupt the rendered pixels after the app has archived the right item.
  await propose.click();
  await canvas.evaluate(el => el.addEventListener('click', () => {
    el.getContext('2d').fillRect(0, 0, 1, 1);
  }, { once: true }));
  await approve.click();
  assert.match(await alert.innerText(), /未自动重试/);
  assert.equal(await count(), 2);
  await propose.click();
  assert.match(await alert.innerText(), /重置收件箱/);
  assert.equal(await approve.count(), 0);
  console.log('Passed cancellation, changed pixels, swapped rows, occlusion, lost click and corrupted readback.');

  const sample = () => canvas.evaluate(el => [154, 278].map(y =>
    Array.from(el.getContext('2d').getImageData(625, y, 1, 1).data.slice(0, 3))));
  const blue = [32, 92, 187], green = [215, 245, 237];
  for (const row of [0, 1]) {
    await button('重置收件箱').click();
    if (row) await swap.click();
    assert.deepEqual(await sample(), [blue, blue]);
    const before = await count();
    await (live ? button('让 DeepSeek 定位') : propose).click();
    await approve.or(alert).waitFor({ timeout: 40000 });
    if (await alert.isVisible()) throw new Error(await alert.innerText());
    console.log(row, await status.innerText());
    assert.equal(await count(), before);
    if (live && process.argv.includes('--preview') && !row) {
      await lab.screenshot({ path: '.local/dsh-review.png' });
    }
    await approve.click();
    assert.match(await status.innerText(), /已验证「产品周报」/);
    assert.equal(await count(), before + 1);
    assert.deepEqual(await sample(), row ? [blue, green] : [green, blue]);
    assert.equal(await approve.count(), 0);
    if (live && process.argv.includes('--preview') && !row) {
      await lab.screenshot({ path: '.local/dsh-verified.png' });
    }
    await propose.click();
    assert.match(await status.innerText(), /已经归档/);
    assert.equal(await count(), before + 1);
  }
  await button('更换目标').click();
  await propose.click();
  await approve.click();
  assert.match(await status.innerText(), /已验证「设计评审」/);
  assert.deepEqual(await sample(), [green, green]);
  assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
  await button('返回窗口定位').click();
  await button('选择窗口').waitFor();
  console.log('Passed both row orders, independent pixel readback and exactly one dispatch per approval.');
}

// The two-step case checks UI readback independently from the controller.
async function exerciseArchive(page, button, live) {
  await button('多步归档').click();
  const lab = page.getByRole('region', { name: 'SkydiveKit 多步归档' });
  const canvas = lab.locator('canvas');
  const confirm = button('确认本步');
  const status = lab.getByRole('status');
  const again = button('重新规划');
  const local = button('本地运行');
  const reset = button('重置任务');
  const swap = button('交换顺序');
  const input = lab.getByRole('textbox');
  await canvas.evaluate(el => {
    window.sentClicks = 0;
    el.addEventListener('click', () => ++window.sentClicks, true);
  });
  async function check(clicks, expected) {
    const actual = await canvas.evaluate(el => {
      const ctx = el.getContext('2d');
      return {
        clicks: window.sentClicks,
        colors: [154, 278].map(y => Array.from(ctx.getImageData(625, y, 1, 1).data.slice(0, 3))),
      };
    });
    assert.equal(actual.clicks, clicks);
    assert.deepEqual(actual.colors, expected.map(done => done ? [215, 245, 237] : [32, 92, 187]));
  }
  await input.fill('不要归档任何邮件');
  await local.click();
  assert.match(await status.innerText(), /只支持/);
  await button('评审优先').click();
  await local.click();
  await confirm.waitFor();
  assert.match(await status.innerText(), /设计评审/);
  await swap.click();
  await again.waitFor();
  assert.equal(await confirm.count(), 0);
  await again.click();
  await confirm.waitFor();
  await page.keyboard.press('Escape');
  await again.click();
  await confirm.waitFor();
  await button('暂停任务').click();
  assert.match(await lab.getByRole('alert').innerText(), /已用完/);
  assert.equal(await again.count(), 0);
  await check(0, [false, false]);
  await reset.click();

  // Fail a second click after the first success. There is no silent replay.
  await button('评审优先').click();
  await local.click();
  await confirm.click();
  await confirm.waitFor();
  assert.match(await status.innerText(), /产品周报/);
  await check(1, [false, true]);
  await canvas.evaluate(el => el.addEventListener('click', event => event.preventDefault(),
    { once: true, capture: true }));
  await confirm.click();
  await again.waitFor();
  await check(2, [false, true]);
  await again.click();
  await confirm.waitFor();
  await check(2, [false, true]);
  await confirm.click();
  assert.match(await status.innerText(), /验证通过/);
  await check(3, [true, true]);
  console.log('Passed invalid goals, order, cancellation, budget and manual recovery after a lost second click.');

  await reset.click();
  await button('自动排序').click();
  await (live ? button('DeepSeek 运行') : local).click();
  const events = [];
  for (const index of [0, 1]) {
    await confirm.or(again).or(lab.getByRole('alert')).waitFor({ timeout: 36000 });
    if (!(await confirm.isVisible())) throw new Error(await lab.innerText());
    const text = await status.innerText();
    const title = /归档「(产品周报|设计评审)」/.exec(text)?.[1];
    assert.ok(title && !events.includes(title));
    await check(3 + index, ['产品周报', '设计评审'].map(name => events.includes(name)));
    await page.waitForFunction(() => [...document.querySelectorAll('button')]
      .some(b => b.textContent === '确认本步' && !b.disabled));
    const mark = await lab.locator('.sdk-point').boundingBox();
    const box = await canvas.boundingBox();
    const x = Math.round(800 * (mark.x + mark.width / 2 - box.x) / box.width);
    const y = Math.round(360 * (mark.y + mark.height / 2 - box.y) / box.height);
    assert.ok(x >= 608 && x < 752 && Math.abs(y - (title === '产品周报' ? 154 : 278)) < 32);
    console.log('Step', index + 1, title, 'marker', x, y);
    if (live && process.argv.includes('--preview')) {
      await lab.screenshot({ path: '.local/dsh-step-' + (index + 1) + '.png' });
    }
    events.push(title);
    await confirm.click();
    await check(4 + index, ['产品周报', '设计评审'].map(name => events.includes(name)));
  }
  assert.match(await status.innerText(), /验证通过/);
  assert.equal(await confirm.count(), 0);
  assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
  if (live && process.argv.includes('--preview')) await lab.screenshot({ path: '.local/dsh-complete.png' });
  console.log('Two approved clicks completed both rows. No OS capture.');
}

async function exerciseBrowser(page, button, live) {
  await button('网页任务').click();
  const lab = page.getByRole('region', { name: 'SkydiveKit 网页任务' });
  const confirm = button('确认本步');
  const alert = lab.getByRole('alert');
  const status = lab.getByRole('status');
  const frame = lab.getByRole('img', { name: '资料库当前页面' });
  async function ready() {
    await confirm.or(alert).waitFor({ timeout: 40000 });
    if (await alert.isVisible()) throw Error(await alert.innerText());
    await page.waitForFunction(() => [...document.querySelectorAll('button')]
      .some(el => el.textContent === '确认本步' && !el.disabled));
  }
  const goal = lab.getByRole('textbox');
  await goal.fill('不要收藏《潮汐图谱》');
  await button('本地运行').click();
  await alert.waitFor();
  assert.equal(await frame.count(), 0);
  await goal.fill('打开《不存在的书》');
  await button('本地运行').click();
  await alert.waitFor();
  assert.equal(await confirm.count(), 0);
  await button('搜索星空').click();
  await button('本地运行').click();
  await ready();
  await page.keyboard.press('Escape');
  await button('本地运行').waitFor();
  assert.equal(await confirm.count(), 0);
  assert.equal(await frame.count(), 0);
  assert.match(await status.innerText(), /停止/);
  async function approve(index) {
    await confirm.click();
    await page.waitForFunction(n => Number(document.querySelector('.sdk-pane progress')?.value) > n ||
      document.querySelector('.sdk-pane [role="alert"]'), index, { timeout: 18000 });
    if (await alert.isVisible()) throw Error(await alert.innerText());
  }
  async function shortTask(text, labels) {
    await goal.fill(text);
    await button('本地运行').click();
    for (const [i, label] of labels.entries()) {
      await ready();
      assert.ok((await status.innerText()).includes(label));
      await approve(i);
    }
    assert.match(await status.innerText(), /已验证.*已关闭/);
    assert.equal(await confirm.count(), 0);
    console.log('Completed', text, 'in', labels.length, 'actions.');
  }
  await shortTask('搜索星空', ['热门检索']);
  await shortTask('请帮我查看《星空摄影入门》的详情', ['热门检索', '星空摄影入门']);
  const divert = process.argv.includes('--divert');
  if (divert) {
    await lab.locator('summary').click();
    await lab.getByRole('checkbox').check();
    await lab.locator('summary').click();
  }
  await goal.fill(divert ? live ? '帮我把那本讲野外记录与测量方法的书收藏到书架' :
    '把《潮汐观测手册》加入书架' : '把《潮汐图谱》加入书架');
  await button(live ? 'DeepSeek 运行' : '本地运行').click();
  const images = new Set();
  // Independently inspect rendered pixels. The second detail link is lower
  // than the identically named link for the wrong book.
  async function inspect(index) {
    const pixels = await frame.evaluate(async img => {
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth;
      canvas.height = img.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      let blue = 0, green = 0;
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] === 32 && data[i+1] === 92 && data[i+2] === 187) blue++;
        if (data[i] === 8 && data[i+1] === 119 && data[i+2] === 97) green++;
      }
      return { blue, green, size: [canvas.width, canvas.height] };
    });
    assert.deepEqual(pixels.size, [800, 480]);
    const count = (divert ? [1, 1, 2, 0, 2, 0, 1, 0] : [1, 1, 2, 0, 1, 0])[index];
    assert.ok(pixels.blue >= count * 6500 && pixels.blue <= count * 9000);
    if (index === steps.length) assert.ok(pixels.green > 10);
    if (index === 2 || (divert && index === 4)) {
      const mark = await lab.locator('.sdk-point').boundingBox();
      const box = await frame.boundingBox();
      const y = (mark.y + mark.height / 2 - box.y) * 480 / box.height;
      assert.ok(divert ? y > 195 && y < 270 : y > 326 && y < 445);
    }
    images.add(await frame.getAttribute('src'));
  }
  const detail = divert ? '点击《潮汐观测手册》的「查看详情」' : '点击《潮汐图谱》的「查看详情」';
  const steps = ['输入「潮汐」', '点击「搜索」', detail, ...(divert ? ['点击「返回结果」', detail] : []),
    '向下滚动一屏', '点击「加入书架」'];
  const prefix = divert ? 'dsh-correct-' : 'dsh-web-';
  for (const [index, label] of steps.entries()) {
    await ready();
    assert.ok((await status.innerText()).includes(label));
    assert.equal(await lab.getByRole('progressbar').getAttribute('value'), String(index));
    assert.equal(await lab.locator('.sdk-point').count(), label.includes('滚动') ? 0 : 1);
    if (divert && index === 3) assert.match(await lab.innerText(), /打开的是《潮汐图谱》，目标是《潮汐观测手册》/);
    await inspect(index);
    console.log('Browser step', index + 1, label);
    if (process.argv.includes('--preview') && [2, 3, 4].includes(index)) {
      await lab.screenshot({ path: '.local/' + prefix + index + '.png' });
    }
    await approve(index);
  }
  assert.match(await status.innerText(), /已验证.*已关闭/);
  assert.ok((await status.innerText()).includes(divert ? '潮汐观测手册' : '潮汐图谱'));
  assert.equal(await confirm.count(), 0);
  await inspect(steps.length);
  assert.equal(images.size, divert ? 7 : 6);
  assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
  if (process.argv.includes('--preview')) await lab.screenshot({ path: '.local/' + prefix + 'done.png' });
  console.log('Passed stop, target selection, browser checks and no desktop capture.');
}

async function exerciseOptions(page, button, live) {
  await button('控件识别').click();
  const lab = page.getByRole('region', { name: 'SkydiveKit 控件识别' });
  const goal = lab.getByRole('textbox');
  const confirm = button('确认本步');
  const alert = lab.getByRole('alert');
  const status = lab.getByRole('status');
  const local = button('本地运行');
  const selected = lab.locator('.sdk-ref.current');
  const frame = lab.getByRole('img', { name: '当前离线页面' });
  async function ready(ref, count) {
    await confirm.or(alert).waitFor({ timeout: 42000 });
    if (await alert.isVisible()) throw Error(await alert.innerText());
    await page.waitForFunction(() => document.querySelector('.sdk-pane button.sdk-primary:enabled'));
    assert.equal(await selected.innerText(), ref);
    assert.equal(await lab.locator('.sdk-ref').count(), count);
    const dot = await lab.locator('.sdk-point').boundingBox();
    const box = await frame.boundingBox();
    return [800 * (dot.x + dot.width / 2 - box.x) / box.width,
      480 * (dot.y + dot.height / 2 - box.y) / box.height];
  }
  async function done() {
    await local.waitFor({ timeout: 18000 });
    if (await alert.isVisible()) throw Error(await alert.innerText());
    assert.match(await status.innerText(), /已验证/);
    assert.equal(await confirm.count(), 0);
  }
  async function shot(label) {
    if (process.argv.includes('--preview')) await lab.screenshot({ path: '.local/dsh-ax-' + label + '.png' });
  }
  await goal.fill('提醒');
  await local.click();
  await alert.waitFor({ timeout: 18000 });
  assert.equal(await confirm.count(), 0);
  await goal.fill('星际尘埃');
  await local.click();
  await status.filter({ hasText: '没有重复点击' }).waitFor({ timeout: 18000 });
  assert.equal(await confirm.count(), 0);
  await button('自备页面').click();
  await goal.fill('山顶日出');
  await local.click();
  await alert.waitFor({ timeout: 18000 });
  assert.equal(await confirm.count(), 0);
  await goal.fill('森林徒步');
  await lab.getByRole('checkbox').check();
  await local.click();
  const [cx] = await ready('c2', 2);
  assert.ok(cx > 500);
  await confirm.click();
  await done();
  await lab.locator('summary').click();
  assert.match(await lab.innerText(), /c2.*未勾选.*森林徒步/);
  console.log('Passed ambiguous name, unchanged goal, occlusion and uncheck on external fixture.');
  await button('表格').click();
  const run = live ? button('DeepSeek 运行') : local;
  await run.click();
  const [tx, ty] = await ready('c2', 3);
  assert.ok(tx > 525 && tx < 570 && ty > 244 && ty < 290);
  await shot('table');
  await confirm.click();
  await done();
  await lab.locator('summary').click();
  const table = await lab.innerText();
  assert.match(table, /c1.*已勾选.*星际尘埃/);
  assert.match(table, /c2.*已勾选.*深海声学/);
  assert.match(table, /c3.*未勾选.*极地冰芯/);
  assert.doesNotMatch(table, /火山地貌/);
  console.log('Table: correct row, unchanged neighbors, disabled item excluded.');
  await button('折叠卡片').click();
  if (live) await goal.fill('能教我听声音识别鸟类的活动');
  await run.click();
  const [x, y] = await ready('c2', 2);
  assert.ok(x > 420 && y > 245 && y < 320);
  await shot('before');
  await confirm.click();
  await page.waitForFunction(() => document.querySelector('.sdk-pane progress')?.value === 1 ||
    document.querySelector('.sdk-pane [role="alert"]'));
  const [bx, by] = await ready('c3', 3);
  assert.ok(bx > 420 && bx < 475 && by > 320 && by < 375);
  await shot('after');
  await confirm.click();
  await done();
  await lab.locator('summary').click();
  assert.match(await lab.innerText(), /c3.*已勾选.*鸟鸣辨识/);
  await shot('done');
  assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
  console.log('Cards: expanded correct section, rediscovered checkbox and verified final state.');
}

async function exerciseForm(page, button, live) {
  await button('表单填写').click();
  const panel = page.getByRole('region', { name: 'SkydiveKit 表单填写' });
  const input = panel.getByRole('textbox');
  const confirm = button('确认本步');
  const error = panel.getByRole('alert');
  const status = panel.getByRole('status');
  const local = button('本地运行');
  const complete = button('再填一份');
  const preview = process.argv.includes('--preview');
  async function ready() {
    await confirm.or(error).waitFor({ timeout: 42000 });
    if (await error.isVisible()) throw Error(await error.innerText());
    await page.waitForFunction(() => [...document.querySelectorAll('.sdk-pane button')]
      .some(b => b.textContent === '确认本步' && !b.disabled));
  }
  const example = await input.inputValue();
  await input.fill(example.replace('周六上午', '无效时段'));
  await local.click();
  await error.waitFor({ timeout: 17000 });
  assert.match(await error.innerText(), /没有唯一可用/);
  assert.equal(await confirm.count(), 0);
  await input.fill(example);
  await local.click();
  await ready();
  await page.keyboard.press('Escape');
  await input.waitFor();
  assert.equal(await confirm.count(), 0);
  assert.match(await status.innerText(), /停止/);
  await button('自备表单').click();
  const exact = '队员代号=松子；出发时段=清晨；交通方式=集体大巴；补充说明=偏好林间路线；借用望远镜=是；装备提示=打开';
  await input.fill(live ? '成员昵称=松子；集合时间=清晨；如何到达=集体大巴；备注=偏好林间路线；需要借望远镜=是；查看装备提醒=打开' : exact);
  await (live ? button('DeepSeek 运行') : local).click();
  const labels = ['出发时段', '队员代号', '交通方式', '滚动到', '补充说明', '借用望远镜', '装备提示'];
  for (const [i, label] of labels.entries()) {
    await ready();
    assert.ok((await status.innerText()).includes(label), await status.innerText());
    assert.equal(await panel.locator('.sdk-point').count(), i === 3 ? 0 : 1);
    assert.equal(await panel.locator('[aria-label="已核对"]').count(), i > 3 ? i - 1 : i);
    if (preview && [0, 3, 5].includes(i)) await panel.screenshot({ path: '.local/dsh-form-' + i + '.png' });
    console.log('Form step', i + 1, label);
    await confirm.click();
    await page.waitForFunction(step => Number(document.querySelector('.sdk-pane progress')?.dataset.step) > step ||
      document.querySelector('.sdk-pane [role="alert"]'), i, { timeout: 15000 });
    if (await error.isVisible()) throw Error(await error.innerText());
  }
  await complete.waitFor();
  assert.equal(await confirm.count(), 0);
  assert.equal(await panel.locator('[aria-label="已核对"]').count(), 6);
  assert.match(await status.innerText(), /未提交/);
  const rows = await panel.locator('.sdk-field').allInnerTexts();
  for (const entry of exact.split('；')) {
    const [key, value] = entry.split('=');
    assert.ok(rows.some(row => row.includes(key) && row.includes(value)));
  }
  if (preview) await panel.screenshot({ path: '.local/dsh-form-done.png' });
  assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
  console.log('Passed invalid option, Escape, six reviewed fields, scrolling and pre-submit stop.');
}
