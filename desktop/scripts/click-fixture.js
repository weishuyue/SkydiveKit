const { app, BrowserWindow } = require("electron");
const { spawn } = require("node:child_process");
const { mkdtempSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
async function createFixture() {
  const win = new BrowserWindow({
    width: 820,
    height: 640,
    show: true,
    webPreferences: { sandbox: true },
  });
  const html = `<!doctype html><meta charset="utf-8"><style>body{font:18px system-ui;margin:30px;background:#f3f6fb}button{font:inherit;margin:18px;padding:12px}#tiny{width:18px;height:18px;padding:0;font-size:9px}#scroller{height:180px;overflow:auto;border:1px solid #abc}#below{margin-top:350px}#result{background:white;padding:16px}</style>
 <h1>SkydiveKit 点击测试</h1><p>仅此窗口会接受测试输入</p>
 <button id="normal">普通按钮</button><button id="tiny" aria-label="小按钮">+</button>
 <div><button id="left">打开</button><button id="right">打开</button></div>
 <div id="scroller"><button id="below">滚动目标</button></div>
 <p id="result">尚未点击</p><script>window.clicked=[];document.addEventListener('click',e=>{if(e.target.tagName==='BUTTON'){clicked.push(e.target.id);document.querySelector('#result').textContent='已点击 '+e.target.id}})</script>`;
  await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
  win.show();
  win.focus();
  return win;
}
module.exports = { createFixture, externalFixture };

// A separate app PID lets the real macOS adapter observe and activate controls.
// IPC is restricted to this disposable fixture, with no external files or pages.
async function externalFixture() {
  const env = { ...process.env };
  delete env.ELECTRON_RUN_AS_NODE;
  const child = spawn(process.execPath, [__filename, "--fixture-child"], {
    env,
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  child.stderr.on("data", (data) => process.stderr.write(data));
  const pending = new Map();
  let sequence = 0,
    bounds,
    outer;
  const call = (op, ...args) =>
    new Promise((resolve, reject) => {
      const id = ++sequence;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(Error("Fixture IPC timed out"));
      }, 5000);
      pending.set(id, { resolve, reject, timer });
      child.send({ id, op, args });
    });
  child.on("message", ({ id, value, error }) => {
    const entry = pending.get(id);
    if (!entry) return;
    pending.delete(id);
    clearTimeout(entry.timer);
    if (error) entry.reject(Error(error));
    else entry.resolve(value);
  });
  child.on("exit", () => {
    for (const entry of pending.values()) {
      clearTimeout(entry.timer);
      entry.reject(Error("Fixture exited"));
    }
    pending.clear();
  });
  try {
    ({ bounds, outer } = await call("ready"));
    return {
      getContentBounds: () => bounds,
      getBounds: () => outer,
      async setPosition(x, y) {
        ({ bounds, outer } = await call("position", x, y));
      },
      focus: () => call("focus"),
      isFocused: () => call("focused"),
      webContents: {
        executeJavaScript: (code) => call("evaluate", code),
        capturePage: async () => {
          const frame = await call("capture");
          return { toDataURL: () => frame };
        },
      },
      async destroy() {
        const exited = new Promise((resolve) => child.once("exit", resolve));
        child.send({ op: "close" });
        await exited;
      },
    };
  } catch (error) {
    child.kill();
    throw error;
  }
}
if (process.argv.includes("--fixture-child")) {
  app.setPath("userData", mkdtempSync(join(tmpdir(), "skydive-click-child-")));
  app.commandLine.appendSwitch("force-renderer-accessibility");
  const ready = app.whenReady().then(createFixture);
  process.on("disconnect", () => app.exit());
  process.on("message", async ({ id, op, args = [] }) => {
    try {
      const win = await ready;
      let value;
      if (op === "ready")
        value = { bounds: win.getContentBounds(), outer: win.getBounds() };
      else if (op === "position") {
        win.setPosition(...args);
        value = { bounds: win.getContentBounds(), outer: win.getBounds() };
      } else if (op === "focus") win.focus();
      else if (op === "focused") value = win.isFocused();
      else if (op === "evaluate")
        value = await win.webContents.executeJavaScript(args[0]);
      else if (op === "capture")
        value = (await win.webContents.capturePage()).toDataURL();
      else if (op === "close") {
        win.destroy();
        app.exit();
        return;
      } else throw Error("Unknown fixture operation");
      process.send({ id, value });
    } catch (error) {
      process.send({ id, error: error.message });
    }
  });
}
