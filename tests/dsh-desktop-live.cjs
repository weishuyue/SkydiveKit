// Alternate test entry point for a temporary Electron installation. The
// production launcher has no test commands and cannot request an action.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { app, BrowserWindow } = require('electron');
const dir = app.getAppPath();
const runtime = path.join(__dirname, '../desktop');
const provider = require(path.join(runtime, 'app/vercel'));
const complete = status => fs.writeFileSync(path.join(dir, 'result'), status);
assert.ok(!process.env.DEEPSEEK_API_KEY);
assert.equal(process.env.SKYDIVEKIT_DSH_MODEL, '1');
app.setPath('userData', dir);
fs.writeFileSync(path.join(dir, 'preferences.json'), '{"provider":"deepseek","onboarded":true}');
global.fetch = async () => { throw Error('No direct API access'); };
let clicked = false, frames = 0;
provider.DeepSeek = class extends provider.DeepSeek {
  constructor(key, callbacks, post) {
    assert.equal(key, null);
    assert.equal(typeof post, 'function');
    super(key, {
      ...callbacks, arm() {}, observe: null,
      frame() {
        assert.ok(++frames <= 2);
        const file = clicked ? 'circle-green.jpg' : 'circle-blue.jpg';
        return 'data:image/jpeg;base64,' + fs.readFileSync(path.join(runtime, 'test/fixtures', file), 'base64');
      },
      act(steps) {
        const [{ action, x, y }] = steps;
        assert.equal(steps.length, 1);
        assert.equal(action, 'click');
        assert.ok(!clicked && Math.abs(x-500) <= 125 && Math.abs(y-500) <= 125);
        clicked = true;
      },
      done(text) {
        complete(clicked && frames === 2 && /绿|綠/.test(text) ? 'pass' : 'wrong result');
        callbacks.done('Test done');
      },
      error() { complete('failed at frame ' + frames); callbacks.error('Test failed'); },
    }, post);
  }
};
require(path.join(runtime, 'app/main'));
app.whenReady().then(() => {
  const timer = setInterval(async () => {
    const bar = BrowserWindow.getAllWindows().find(w => w.isVisible() && w.webContents.getURL().endsWith('bar.html'));
    if (!bar) return;
    clearInterval(timer);
    await bar.webContents.executeJavaScript('sky.send("command","只点击蓝色圆形中心一次，然后看新画面。若圆形已变色，只用中文回答新的颜色。")');
  }, 120);
});
