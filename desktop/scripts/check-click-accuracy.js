// Real native clicks on a disposable fixture. No user document is read or edited.
const { app, BrowserWindow, systemPreferences } = require("electron");
const { mkdtempSync } = require("node:fs");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { setTimeout: wait } = require("node:timers/promises");
const { platformAccess } = require("../app/controls/platform");
const { Guard } = require("../app/controls/guard");
const native = require("../app/native");
app.setPath("userData", mkdtempSync(join(tmpdir(), "skydive-click-")));
const results = [];
const live = process.argv.includes("--live");
async function run() {
  if (!systemPreferences.isTrustedAccessibilityClient(false))
    throw Error("Accessibility permission required");
  const request = live
    ? await require("../app/deepseek-keychain").officialConnection(
        AbortSignal.timeout(120000),
      )
    : null;
  const win = new BrowserWindow({
    width: 820,
    height: 640,
    show: true,
    webPreferences: { sandbox: true },
  });
  const access = platformAccess();
  const html = `<!doctype html><meta charset="utf-8"><style>body{font:18px system-ui;margin:30px;background:#f3f6fb}button{font:inherit;margin:18px;padding:12px}#tiny{width:18px;height:18px;padding:0;font-size:9px}#scroller{height:180px;overflow:auto;border:1px solid #abc}#below{margin-top:350px}#result{background:white;padding:16px}</style>
 <h1>SkydiveKit 点击测试</h1><p>仅此窗口会接受测试输入</p>
 <button id="normal">普通按钮</button><button id="tiny" aria-label="小按钮">+</button>
 <div><button id="left">打开</button><button id="right">打开</button></div>
 <div id="scroller"><button id="below">滚动目标</button></div>
 <p id="result">尚未点击</p><script>window.clicked=[];document.addEventListener('click',e=>{if(e.target.tagName==='BUTTON'){clicked.push(e.target.id);document.querySelector('#result').textContent='已点击 '+e.target.id}})</script>`;
  await win.loadURL("data:text/html;charset=utf-8," + encodeURIComponent(html));
  win.show();
  win.focus();
  await wait(400);
  const js = (code) => win.webContents.executeJavaScript(code);
  const capture = async () => (await win.webContents.capturePage()).toDataURL();
  const guard = new Guard({
    access,
    bounds: () => win.getContentBounds(),
    read: capture,
    checkWindow: () => true,
    reviewMode: () => "never",
    approve: async () => true,
    patchMatches: (a, b) => a === b,
  });
  try {
    for (const scenario of [
      "normal",
      "tiny",
      "left",
      "right",
      "scroll",
      "move",
    ]) {
      const id =
        scenario === "scroll"
          ? "below"
          : scenario === "move"
            ? "normal"
            : scenario;
      if (scenario === "scroll")
        await js("document.querySelector('#scroller').scrollTop=400");
      if (scenario === "move") {
        const b = win.getBounds();
        win.setPosition(b.x + 35, b.y + 20);
      }
      win.focus();
      await wait(220);
      guard.clearObservation();
      const before = await js("clicked.length");
      const rect = await js(
        `(()=>{const r=document.getElementById(${JSON.stringify(id)}).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2}})()`,
      );
      const bounds = win.getContentBounds();
      const step = {
        action: "click",
        x: Math.round((rect.x / bounds.width) * 1000),
        y: Math.round((rect.y / bounds.height) * 1000),
      };
      let reason = "",
        route = "coordinate",
        calls = 0;
      const dispatch = async (step) => {
        if (
          step.action !== "click" ||
          step.x < 0 ||
          step.x > 1000 ||
          step.y < 0 ||
          step.y > 1000
        )
          throw Error("Only fixture clicks allowed");
        const state = await guard.before(step, async () => {
          if (!win.isFocused()) throw Error("Fixture lost focus");
        });
        if (state.pressed) route = "accessibility";
        else {
          await guard.recheck(state, step);
          native.click(
            {
              x: bounds.x + Math.round((step.x * bounds.width) / 1000),
              y: bounds.y + Math.round((step.y * bounds.height) / 1000),
            },
            "left",
            1,
          );
        }
        await wait(180);
        return "Click sent. Inspect the new image and report completion without clicking again.";
      };
      let client;
      try {
        if (live) {
          const names = {
            normal: "普通按钮",
            tiny: "加号小按钮",
            left: "左侧的打开按钮",
            right: "右侧的打开按钮",
            scroll: "滚动目标按钮",
            move: "普通按钮",
          };
          client = new (require("../app/vercel").DeepSeek)(
            "",
            {
              model: "deepseek-flash",
              language: "zh-Hans",
              unattended: true,
              arm() {},
              cancel() {},
              status() {},
              done() {},
              error: (message) => {
                reason = message;
              },
              frame: capture,
              observe: (frame) => guard.observe(frame, true),
              act: async (steps) => {
                if (steps.length !== 1) throw Error("One click at a time");
                return dispatch(steps[0]);
              },
            },
            (...args) => {
              if (++calls > 3) throw Error("Fixture request budget");
              return request(...args);
            },
          );
          await client.ask(
            "点击" + names[scenario] + "，只点击一次，然后报告完成。",
          );
        } else {
          await guard.observe(await capture(), true);
          await dispatch(step);
        }
      } catch (e) {
        reason = e.code || e.message;
      }
      client?.close();
      const clicks = await js("clicked.slice(" + before + ")");
      results.push({
        scenario,
        expected: id,
        clicks,
        passed: clicks.length === 1 && clicks[0] === id,
        route,
        reason,
        calls,
      });
    }
    console.log(
      JSON.stringify(
        { mode: live ? "deepseek-fixture" : "native-fixture", results },
        null,
        2,
      ),
    );
  } finally {
    access.close();
    win.destroy();
  }
}
app
  .whenReady()
  .then(run)
  .then(
    () => app.exit(results.every((r) => r.passed) ? 0 : 1),
    (e) => {
      console.error(e.message);
      app.exit(1);
    },
  );
