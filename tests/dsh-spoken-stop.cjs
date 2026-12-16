// Isolated Electron entry. Keep the real startup, audio worklet and recognizer.
// Use a synthetic microphone. --one-click-app keeps real display capture local.
const { app, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const { writeFileSync, existsSync, readFileSync } = require('node:fs');
const { join } = require('node:path');
const speech = require('../desktop/scripts/synthetic-speech');
const dsh = require('../desktop/app/dsh');
const dir = process.env.SKYDIVEKIT_CHECK_TMP;
assert.ok(dir && dsh.oneClick);
app.setPath('userData', dir);
const result = join(dir, 'result');
const record = value => writeFileSync(result, value);
// First launch waits for cancellation without prompting macOS. The next
// launch still performs every real permission check before opening media.
const cancelled = join(dir, 'cancelled');
const lost = join(dir, 'mic-lost');
const attach = dsh.attach;
dsh.attach = options => attach({
  ...options,
  async requestAccess(progress, signal) {
    if (!existsSync(cancelled)) {
      progress('mic');
      await new Promise(resolve => signal.addEventListener('abort', () => {
        writeFileSync(cancelled, 'cancelled');
        resolve();
      }, { once: true }));
      return;
    }
    return options.requestAccess(progress, signal);
  },
});
const launchApp = process.argv.includes('--one-click-app');
const dialogue = process.argv.includes('--one-click-dialogue');
const open = launchApp && speech(16000, '打开计算器。', 'Tingting').toString('base64');
const stop = speech(16000, '停止。', 'Tingting').toString('base64');
if (!dialogue) dsh.post = async () => { record('unexpected model call'); throw Error('Offline test'); };
const handle = ipcMain.handle.bind(ipcMain);
let bar;
const play = (pcm, color) => bar.executeJavaScript('playSpeech(' + JSON.stringify(pcm) + ',' + JSON.stringify(color) + ')').catch(() => record('speech failed'));
const session = dialogue && require('./dsh-one-click-dialogue.cjs')({
  play, stop, run: code => bar.executeJavaScript(code), live: process.argv.includes('--live'),
});
// The offline dialogue uses a canvas and disables all desktop actions.
// A real mouse moving over other applications must not cancel that fixture.
if (dialogue && !process.argv.includes('--live')) {
  const input = require('../desktop/app/input-guard');
  const watch = input.watchMovement;
  input.watchMovement = mode => {
    const sample = watch(mode);
    return () => sample({ x: 10, y: 10 });
  };
}
const verified = launchApp && require('./dsh-one-click-app.cjs')(() => play(stop));
ipcMain.handle = (name, fn) => {
  if (name !== 'settings') return handle(name, fn);
  return handle(name, async (event, ...args) => {
    const settings = await fn(event, ...args);
    if (!settings.startVoiceOnce) return settings;
    assert.equal(settings.autoListen, false);
    assert.equal(settings.provider, 'deepseek');
    bar = event.sender;
    await bar.executeJavaScript('(' + inject.toString() + ')(' + JSON.stringify(launchApp) + ')');
    return settings;
  });
};
require('../desktop/app/main');
ipcMain.handle = handle;
const report = dsh.voiceState;
const preferences = join(dir, 'preferences.json');
let checkingSettings = false;
async function checkDock() {
  await new Promise(resolve => setTimeout(resolve, 1600));
  assert.ok(await bar.executeJavaScript(`!$("prompt") && $("gear").hidden && $("go").title==="暂停" && $("stop").title==="关闭" &&
    document.querySelector("#command img").src.endsWith("wave.svg") && !document.querySelector(".waves").offsetWidth`));
  await bar.executeJavaScript('$("go").click()');
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.ok(await bar.executeJavaScript(`paused && voice && !stream.getAudioTracks()[0].enabled &&
    !display.getVideoTracks()[0].enabled && $("go").title==="开始"`));
  await new Promise(resolve => setTimeout(resolve, 2200));
  await bar.executeJavaScript('$("go").click()');
  await new Promise(resolve => setTimeout(resolve, 350));
  assert.ok(await bar.executeJavaScript(`!paused && voice && stream.getAudioTracks()[0].enabled &&
    display.getVideoTracks()[0].enabled && $("go").title==="暂停"`));
  play(stop);
}
// Only fixed protocol states, never transcripts, keys, or images.
const lastState = join(dir, 'voice-state');
dsh.voiceState = state => {
  if (/^(?:listening|resumed|stopped|(?:paused|failed) [a-z]+)$/.test(state))
    writeFileSync(lastState, state);
  if (state === 'listening') {
    if (dialogue) session.start();
    else if (!launchApp && !existsSync(lost)) {
      writeFileSync(lost, 'disconnect');
      bar.executeJavaScript(`setTimeout(() => {
        const track = stream.getAudioTracks()[0];
        track.stop();
        track.dispatchEvent(new Event('ended'));
      }, 1600)`);
    } else if (!launchApp && !checkingSettings) {
      checkingSettings = true;
      checkDock().catch(() => { record('settings failed'); report('failed session'); });
    } else {
      if (checkingSettings) {
        bar.executeJavaScript('voice && stream.active && display.active && context.state==="running"')
          .then(ready => ready ? play(stop) : record('invalid media'));
      } else play(open || stop);
    }
  }
  if (state === 'stopped' && !existsSync(result)) {
    if (checkingSettings) {
      const prefs = JSON.parse(readFileSync(preferences, 'utf8'));
      record(prefs.reviewMode === 'all' && prefs.dockIcon === 'wave'
        ? 'all resumed stopped' : 'unexpected preference');
    } else if (existsSync(preferences)) record('preferences changed');
    else if (dialogue) record(session.result());
    else record(launchApp ? verified() : 'stopped');
  }
  report(state);
};

async function inject(nativeScreen) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  ctx.fillRect(0, 0, 640, 480);
  if (!nativeScreen) navigator.mediaDevices.getDisplayMedia = async () => {
    const stream = window.testDisplay = canvas.captureStream(15);
    setInterval(() => ctx.fillRect(0, 0, 1, 1), 100);
    return stream;
  };
  let source, dest;
  navigator.mediaDevices.getUserMedia = async () => {
    if (source) await source.close();
    source = new AudioContext({ sampleRate: 16000 });
    dest = source.createMediaStreamDestination();
    await source.resume();
    return dest.stream;
  };
  window.playSpeech = (encoded, color) => {
    if (color) {
      ctx.fillStyle = 'white';
      ctx.fillRect(0, 0, 640, 480);
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(320, 240, 145, 0, Math.PI * 2);
      ctx.fill();
    }
    const pcm = new Int16Array(Uint8Array.from(atob(encoded), v => v.charCodeAt(0)).buffer);
    const data = source.createBuffer(1, pcm.length, 16000);
    data.copyToChannel(Float32Array.from(pcm, v => v / 32768), 0);
    const track = source.createBufferSource();
    track.buffer = data;
    track.connect(dest);
    track.start(source.currentTime + 1);
  };
}
