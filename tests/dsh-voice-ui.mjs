import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';

// Supply a WAV through a Web Audio graph. The original microphone API is
// never called. The plugin still records a real MediaStream in Chromium.
export async function exerciseVoice(page, panel, button, live) {
  const audio = await readFile(process.env.SKYDIVEKIT_VOICE_WAV || '.local/question11.wav');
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
      const original = window.fetch.bind(window);
      window.fetch = (url, options) => {
        if (String(url).endsWith('/transcribe')) {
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
