import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

// Supply a WAV through a Web Audio graph. The original microphone API is
// never called. The plugin still records a real MediaStream in Chromium.
export async function exerciseVoice(page, panel, button, live, fixture) {
  const audio = fixture ? await fixture.speech('scroll') :
    await readFile(process.env.SKYDIVEKIT_VOICE_WAV || '.local/question11.wav');
  assert.ok(audio.length > 6400 && audio.length <= 400000);
  const origin = new URL(page.url()).origin;
  const env = Object.fromEntries(['HOME', 'PATH', 'TMPDIR', 'LANG', 'HF_HOME', 'HF_HUB_CACHE']
    .filter(k => process.env[k]).map(k => [k, process.env[k]]));
  const helper = spawn(process.env.SKYDIVEKIT_VOICE_PYTHON || 'python3',
    ['plugins/dsh-skydivekit/voice.py', '--origin', origin], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const exit = once(helper, 'exit');
  try {
    const output = createInterface({ input: helper.stdout });
    const ready = await Promise.race([once(output, 'line'), exit]);
    assert.equal(ready[0], 'SkydiveKit voice ready', 'Check faster-whisper, its local cache and port 17653');
    await page.evaluate(async data => {
      const ctx = new AudioContext();
      await ctx.resume();
      const buffer = await ctx.decodeAudioData(Uint8Array.from(atob(data), c => c.charCodeAt(0)).buffer);
      const test = window.testVoice = { tracks: [], mode: 'hold', requests: 0 };
      // Exercise installed browser voices without sound on the user's machine.
      test.spoken = [];
      const synth = window.speechSynthesis;
      const speak = synth.speak.bind(synth);
      synth.speak = line => {
        const entry = { text: line.text, local: line.voice?.localService, events: [] };
        test.spoken.push(entry);
        for (const name of ['start', 'end', 'error']) line.addEventListener(name, event => entry.events.push(event.error || name));
        line.volume = 0;
        speak(line);
      };
      const original = window.fetch.bind(window);
      window.fetch = (url, options) => {
        if (/\/(?:transcribe|dialogue|library)$/.test(String(url))) {
          if (test.mode === 'late') {
            test.pending = options.signal;
            return new Promise(resolve => { test.respond = () => resolve(Response.json({ text: '过期问题' })); });
          }
          test.requests++;
        }
        return original(url, options);
      };
      Object.defineProperty(navigator.mediaDevices, 'getUserMedia', { value: async options => {
        if (options.video !== false || !options.audio) throw Error('Expected audio only');
        if (test.mode === 'deny') throw new DOMException('denied', 'NotAllowedError');
        const dest = ctx.createMediaStreamDestination();
        test.tracks.push(dest.stream.getAudioTracks()[0]);
        test.play = async wav => {
          const node = ctx.createBufferSource();
          node.buffer = wav ? await ctx.decodeAudioData(Uint8Array.from(atob(wav), c => c.charCodeAt(0)).buffer) : buffer;
          node.connect(dest);
          node.start(ctx.currentTime + .08);
        };
        if (test.mode === 'delay') await new Promise(resolve => { test.grant = resolve; });
        if (test.mode === 'question' || test.mode === 'late') {
          const source = ctx.createBufferSource();
          source.buffer = buffer;
          source.connect(dest);
          source.onended = () => { test.played = true; };
          source.start(ctx.currentTime + .45);
        }
        return dest.stream;
      } });
    }, audio.toString('base64'));
    if (fixture) {
      const { exerciseSpokenMac } = await import('./dsh-mac-ui.mjs');
      return await exerciseSpokenMac(page, button, live, fixture);
    }
    if (process.argv.includes('--mic')) {
      const { exerciseControl } = await import('./dsh-control-ui.mjs');
      return await exerciseControl(page, button, live);
    }
    if (process.argv.includes('--tour')) return await exerciseTour(page, button);
    if (process.argv.includes('--dialogue')) return await exerciseDialogue(page, panel, button, live);
    if (!live) {
      await button('网页寻答').click();
      const explorer = page.getByRole('region', { name: 'SkydiveKit 网页寻答' });
      await explorer.getByRole('checkbox').check();
      await page.evaluate(() => { window.testVoice.mode = 'question'; });
      await button('语音输入').click();
      await explorer.getByText(/已转写/).waitFor({ timeout: 25000 });
      assert.match(await explorer.getByRole('textbox').inputValue(), /第[一1]行的文[件檔]名/);
      assert.ok(await button('DeepSeek 自动寻答').isDisabled());
      assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
      assert.equal(await page.evaluate(() => window.testVoice.requests), 1);
      await page.waitForFunction(() => window.testVoice.tracks.every(t => t.readyState === 'ended'));
      await button('返回窗口定位').click();
      await page.evaluate(() => { Object.assign(window.testVoice, { played: false, requests: 0, mode: 'hold' }); });
      console.log('Explorer dictation filled the question and cleared consent without starting a search.');
    }
    await button('选择窗口').click();
    await button('截取一帧并停止共享').click();
    const input = panel.getByRole('textbox');
    const speak = button('语音输入');
    const ask = button('发送这一帧并提问');
    const stopped = () => page.waitForFunction(() => window.testVoice.tracks.every(t => t.readyState === 'ended'));
    const mode = value => page.evaluate(v => { window.testVoice.mode = v; }, value);
    await input.fill('保留原文');
    await mode('deny');
    await speak.click();
    await panel.getByText(/无法录音/).waitFor();
    await mode('delay');
    await speak.click();
    await page.waitForFunction(() => !!window.testVoice.grant);
    await button('取消语音').click();
    await page.evaluate(() => window.testVoice.grant());
    await stopped();
    await mode('hold');
    await speak.click();
    await button('说完了').waitFor();
    assert.ok(await ask.isDisabled());
    await page.keyboard.press('Escape');
    await stopped();
    assert.equal(await input.inputValue(), '保留原文');
    assert.equal(await page.evaluate(() => window.testVoice.requests), 0);
    // A helper response can arrive after cancellation even when the client
    // aborted its fetch. Never overwrite the new question with that answer.
    await mode('late');
    await speak.click();
    await button('说完了').waitFor();
    await page.waitForFunction(() => window.testVoice.played);
    await button('说完了').click();
    await page.waitForFunction(() => !!window.testVoice.respond);
    await stopped();
    await button('取消语音').click();
    await input.fill('新问题');
    await page.evaluate(() => window.testVoice.respond());
    assert.ok(await page.evaluate(() => window.testVoice.pending.aborted));
    assert.equal(await input.inputValue(), '新问题');
    await mode('question');
    const start = performance.now();
    await speak.click();
    await panel.getByText(/已转写|未听清|本机识别失败/).waitFor({ timeout: 25000 });
    await stopped();
    const elapsed = Math.round(performance.now() - start);
    const text = await input.inputValue();
    assert.match(text, /第[一1]行的文[件檔]名是(?:什么|什麼)/u);
    assert.equal(await page.evaluate(() => window.testVoice.requests), 1);
    assert.ok(await ask.isEnabled());
    assert.equal(await panel.locator('.sdk-message').count(), 0);
    console.log('Voice input verified with one local request in', elapsed, 'ms including playback.');
    if (live) {
      await ask.click();
      await panel.getByText('读屏结果「年度规划.pdf」', { exact: true }).waitFor({ timeout: 35000 });
      assert.equal(await panel.locator('.sdk-point').count(), 0);
      console.log('Verified the spoken question and the first filename via DeepSeek.');
    }
    if (process.argv.includes('--preview')) await panel.screenshot({ path: '.local/dsh-voice.png' });
    await mode('hold');
    await speak.click();
    await button('说完了').waitFor();
    await button('收起右侧边栏').click();
    await stopped();
    assert.equal(await page.evaluate(() => window.testVoice.requests), 1);
    console.log('Denied, delayed, Escape and collapse released tracks. Late transcription ignored.');
  } finally {
    if (helper.exitCode === null && !helper.signalCode) helper.kill();
    await exit;
  }
}

async function exerciseTour(page, button) {
  await button('语音逛馆').click();
  const lab = page.getByRole('region', { name: 'SkydiveKit 语音逛馆' });
  const status = lab.getByRole('status');
  await lab.getByRole('checkbox', { name: '本机中文播报书名' }).check();
  await button('开启麦克风并自动查书').click();
  await lab.getByText('正在聆听', { exact: true }).waitFor();
  const cases = [
    ['search13', '找到两本书 · 星空漫游、星空摄影入门'],
    ['open13', '正在查看《星空漫游》'],
    ['next13', '正在查看《星空摄影入门》'],
  ];
  for (const [index, [file, expected]] of cases.entries()) {
    const t = performance.now();
    await playClip(page, file);
    await lab.getByText(expected, { exact: true }).waitFor({ timeout: 15000 }).catch(async () => {
      throw Error('Tour stage ' + file + ' failed: ' + await status.innerText());
    });
    assert.equal(await lab.getByRole('img').count(), 1);
    assert.equal(await button('确认本步').count(), 0);
    console.log(file, expected, Math.round(performance.now() - t), 'ms');
    // Wait for the voice to start before the next utterance interrupts it.
    await page.waitForFunction(i => window.testVoice.spoken[i]?.events.includes('start'), index);
    if (process.argv.includes('--preview')) await lab.screenshot({ path: '.local/dsh-' + file + '.png' });
  }
  assert.equal(await page.evaluate(() => window.testCapture.requests.length), 0);
  await page.waitForFunction(() => window.testVoice.spoken[2]?.events.includes('end'), null, { timeout: 14000 });
  const audio = await page.evaluate(() => window.testVoice.spoken);
  assert.deepEqual(audio.map(t => t.text), cases.map(c => c[1]));
  assert.ok(audio.every(t => t.local));
  console.log('Local speech events', audio.map(t => t.events));
  assert.ok(audio.every(t => t.events.includes('start')));
  assert.ok(audio.every(t => t.events.some(e => ['interrupted', 'canceled', 'end'].includes(e))));
  await page.keyboard.press('Escape');
  await page.waitForFunction(() => window.testVoice.tracks.every(t => t.readyState === 'ended'));
  await button('开启麦克风并自动查书').waitFor();
  assert.equal(await lab.getByRole('img').count(), 0);
}

async function playClip(page, file) {
  const wav = file ? await readFile('.local/' + file + '.wav', 'base64') : null;
  await page.evaluate(audio => window.testVoice.play(audio), wav);
}

async function exerciseDialogue(page, panel, button, live) {
  const follow = process.argv.includes('--follow');
  const start = async () => {
    await button('选择窗口').click();
    await panel.getByText('语音对话 · 边看边问', { exact: true }).click();
    const consent = panel.getByRole('checkbox', { name: /同意持续录音/ });
    assert.ok(!await consent.isChecked());
    assert.ok(await button('开始语音对话').isDisabled());
    await consent.check();
    if (follow) await panel.getByRole('checkbox', { name: /本机中文播报回答/ }).check();
    await button('开始语音对话').click();
    await panel.getByText('正在聆听', { exact: true }).waitFor();
  };
  const ended = async () => {
    await page.waitForFunction(() => window.testCapture.track.readyState === 'ended' &&
      window.testVoice.tracks.every(track => track.readyState === 'ended'));
    await button('选择窗口').waitFor();
  };
  const play = file => playClip(page, file);
  const status = panel.getByRole('status');
  await start();
  await page.keyboard.press('Escape');
  await ended();
  assert.equal(await page.evaluate(() => window.testVoice.requests), 0);
  await start();
  if (!live) {
    // Hold the first local response. A second burst must abort it before
    // the second transcript is available, even with the same live track.
    await page.evaluate(() => { window.testVoice.mode = 'late'; });
    await play();
    await page.waitForFunction(() => !!window.testVoice.respond);
    await page.evaluate(() => { window.testVoice.mode = 'hold'; });
  }
  await play();
  if (!live) {
    await panel.getByText('已打断，正在听', { exact: true }).waitFor();
    assert.ok(await page.evaluate(() => window.testVoice.pending.aborted));
    await page.evaluate(() => window.testVoice.respond());
    assert.equal(await panel.getByText(/过期问题/).count(), 0);
    console.log('Speech onset cancelled pending ASR on the same microphone stream.');
  }
  await panel.getByText('未识别到口令，未发送', { exact: true }).waitFor({ timeout: 12000 });
  assert.equal(await page.evaluate(() => window.testVoice.requests), 1);
  assert.equal(await status.count(), 0);
  console.log('Fresh consent required. Unprefixed question kept local.');
  const point = process.argv.includes('--point');
  if (follow) {
    await play('dialog12');
    await panel.getByText('读屏结果「年度规划.pdf」', { exact: true }).waitFor({ timeout: 30000 });
    await play('repeat13');
    await panel.getByText('已重复上次回答，未发送新截图', { exact: true }).waitFor({ timeout: 12000 });
    assert.match(await panel.innerText(), /已发送 1 帧/);
    await play('follow13');
    await panel.getByText('读屏结果「苏遥」', { exact: true }).waitFor({ timeout: 30000 }).catch(async () => {
      throw Error('Follow-up did not resolve. ' + await panel.innerText());
    });
    assert.match(await panel.innerText(), /本轮目标 · 「年度规划.pdf」/);
    const spoken = await page.evaluate(() => window.testVoice.spoken);
    assert.deepEqual(spoken.map(t => t.text), ['答案是，年度规划.pdf', '答案是，年度规划.pdf', '答案是，苏遥']);
    assert.ok(spoken.every(t => t.local));
    console.log('Answered filename, repeated locally and resolved its owner. Local speech events', spoken.map(t => t.events));
    if (process.argv.includes('--preview')) await panel.screenshot({ path: '.local/dsh-follow13.png' });
  } else if (point) {
    // Measure the blue New button directly on the original fixture. Ignore
    // the white glyphs within it and compare against the rendered marker.
    const bounds = await page.evaluate(() => {
      const { canvas } = window.testCapture;
      const pixels = canvas.getContext('2d').getImageData(1600, 76, 320, 100).data;
      let left = 1920, top = 1080, right = 0, bottom = 0;
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] !== 39 || pixels[i + 1] !== 95 || pixels[i + 2] !== 195) continue;
        const x = 1600 + i / 4 % 320, y = 76 + Math.floor(i / 1280);
        left = Math.min(x, left); top = Math.min(y, top);
        right = Math.max(x + 1, right); bottom = Math.max(y + 1, bottom);
      }
      return [left, top, right, bottom];
    });
    const [left, top, right, bottom] = bounds;
    assert.ok(right - left >= 60 && bottom - top >= 30, 'Missing fixture button');
    const started = performance.now();
    await play('point12');
    await status.waitFor({ timeout: 35000 });
    const marker = panel.locator('.sdk-point');
    const rect = await panel.locator('video').boundingBox();
    const mark = await marker.boundingBox();
    assert.ok(mark, 'Expected a suggestion');
    const x = Math.round((mark.x + mark.width / 2 - rect.x) * 1920 / rect.width);
    const y = Math.round((mark.y + mark.height / 2 - rect.y) * 1080 / rect.height);
    console.log('Voice marker', x, y, 'button', bounds, Math.round(performance.now() - started), 'ms including playback');
    assert.ok(left <= x && x < right && top <= y && y < bottom);
    if (process.argv.includes('--preview')) await panel.screenshot({ path: '.local/dsh-dialogue-point.png' });
  } else if (live) {
    const reorder = swapped => page.evaluate(swap => {
      const { canvas, image } = window.testCapture;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      if (swap) {
        ctx.drawImage(image, 0, 280, 1920, 58, 0, 222, 1920, 58);
        ctx.drawImage(image, 0, 222, 1920, 58, 0, 280, 1920, 58);
      }
    }, swapped);
    for (const [i, name] of ['设计规范.pdf', '年度规划.pdf'].entries()) {
      const t = performance.now();
      await play('dialog12');
      await panel.getByText('正在听', { exact: true }).waitFor();
      // The first row changes during speech, after the mic has already opened.
      await reorder(i === 0);
      await status.waitFor({ timeout: 30000 });
      assert.equal(await status.innerText(), '读屏结果「' + name + '」');
      console.log('Fresh frame', i + 1, name, Math.round(performance.now() - t), 'ms including playback');
      if (process.argv.includes('--preview')) await panel.screenshot({ path: '.local/dsh-dialogue-' + i + '.png' });
      if (i === 0) {
        await reorder(false);
        await panel.getByText('画面已变化，请重新提问', { exact: true }).waitFor();
        assert.equal(await status.count(), 0);
      }
    }
  }
  await play('stop12');
  await ended();
  assert.match(await status.innerText(), /已收到停止指令/);
  const expected = point ? 1 : live ? 2 : 0;
  assert.ok((await status.innerText()).includes('共发送 ' + expected + ' 帧'));
  assert.equal(await page.evaluate(() => window.testVoice.requests), expected + (follow ? 3 : 2));
  await start();
  await button('收起右侧边栏').click();
  await page.waitForFunction(() => window.testCapture.track.readyState === 'ended' &&
    window.testVoice.tracks.every(track => track.readyState === 'ended'));
  console.log('Voice stop, Esc and sidebar collapse released both tracks.');
}
