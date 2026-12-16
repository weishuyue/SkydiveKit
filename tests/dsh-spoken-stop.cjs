// Isolated Electron entry. Keep the real startup, audio worklet and recognizer.
// Substitute media inputs before the renderer receives its first settings.
const { app, ipcMain } = require('electron');
const assert = require('node:assert/strict');
const { writeFileSync, existsSync } = require('node:fs');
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
const stop = speech(16000, '停止。', 'Tingting').toString('base64');
dsh.post = async () => { record('unexpected model call'); throw Error('Offline test'); };
const handle = ipcMain.handle.bind(ipcMain);
let bar;
ipcMain.handle = (name, fn) => {
  if (name !== 'settings') return handle(name, fn);
  return handle(name, async (event, ...args) => {
    const settings = await fn(event, ...args);
    if (!settings.startVoiceOnce) return settings;
    assert.equal(settings.autoListen, false);
    assert.equal(settings.provider, 'deepseek');
    bar = event.sender;
    await bar.executeJavaScript('(' + inject.toString() + ')(' + JSON.stringify(stop) + ')');
    return settings;
  });
};
require('../desktop/app/main');
ipcMain.handle = handle;
const report = dsh.voiceState;
dsh.voiceState = state => {
  if (state === 'listening') {
    bar.executeJavaScript('playStop()').catch(() => record('speech failed'));
  }
  if (state === 'stopped' && !existsSync(result)) {
    record(existsSync(join(dir, 'preferences.json')) ? 'preferences changed' : 'stopped');
  }
  report(state);
};

async function inject(encoded) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 480;
  const ctx = canvas.getContext('2d');
  ctx.fillRect(0, 0, 640, 480);
  navigator.mediaDevices.getDisplayMedia = async () => {
    const stream = canvas.captureStream(15);
    setInterval(() => ctx.fillRect(0, 0, 640, 480), 100);
    return stream;
  };
  const source = new AudioContext({ sampleRate: 16000 });
  const dest = source.createMediaStreamDestination();
  navigator.mediaDevices.getUserMedia = async () => dest.stream;
  await source.resume();
  window.playStop = () => {
    const pcm = new Int16Array(Uint8Array.from(atob(encoded), v => v.charCodeAt(0)).buffer);
    const data = source.createBuffer(1, pcm.length, 16000);
    data.copyToChannel(Float32Array.from(pcm, v => v / 32768), 0);
    const track = source.createBufferSource();
    track.buffer = data;
    track.connect(dest);
    track.start(source.currentTime + 1);
  };
}
