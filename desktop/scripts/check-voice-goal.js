// Opt-in paid integration check. Draw a synthetic counter and allow only
// a simulated right-arrow press. No desktop capture, mic or native input.
const { app, BrowserWindow } = require("electron");
const assert = require("node:assert/strict");
const { DeepSeek } = require("../app/vercel");
const { officialConnection } = require("../app/deepseek-keychain");
const { summary } = require("../app/voice-goal");
async function testGoal() {
  assert.ok(
    process.argv.includes("--keychain"),
    "Pass --keychain to make up to seven official API requests.",
  );
  const request = await officialConnection(AbortSignal.timeout(90000));
  const win = new BrowserWindow({
    show: false,
    webPreferences: { sandbox: true, contextIsolation: true },
  });
  await win.loadURL("about:blank");
  let value = 64,
    calls = 0,
    done = false,
    report;
  const client = new DeepSeek(
    "",
    {
      model: "deepseek-flash",
      language: "zh-Hans",
      unattended: true,
      arm() {},
      cancel() {},
      status() {},
      trackGoal(text) {
        assert.ok(summary(text).includes("512"));
      },
      frame: () =>
        win.webContents.executeJavaScript(`(()=>{
      const c=document.createElement('canvas'); c.width=640;c.height=400;
      const ctx=c.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,640,400);
      ctx.fillStyle="#15264c";ctx.textAlign="center";ctx.font="28px system-ui";
      ctx.fillText("Counter",320,95);ctx.font="bold 84px system-ui";
      ctx.fillText("${value}",320,224);ctx.font="24px system-ui";
      ctx.fillText("Right arrow   →   ×2",320,315);
      return c.toDataURL("image/jpeg",.85);
    })()`),
      act(steps) {
        assert.ok(value < 512);
        assert.equal(steps.length, 1);
        assert.equal(steps[0].action, "press");
        assert.equal(steps[0].text, "right");
        value *= 2;
        console.log("Simulated counter", value);
        return "The screen changed. Check the result in the new image before continuing.";
      },
      error: (msg) => {
        throw Error(msg);
      },
      onPause: () => assert.fail("Unexpected goal pause"),
      onRunReport: (value) => {
        report = value;
      },
      done() {
        assert.equal(value, 512);
        done = true;
      },
    },
    (...args) => {
      if (++calls > 7) throw Error("Request limit reached");
      return request(...args);
    },
  );
  await client.ask(
    "请用键盘右方向键让屏幕上的数字翻倍，每次只执行一步，直到达到512。",
  );
  assert.ok(done);
  assert.equal(report.outcome, "completed");
  assert.equal(report.requests, calls);
  assert.equal(report.actions, 3);
  assert.ok(report.totalMs > 0);
  console.log("Task metrics", JSON.stringify(report));
  client.close();
  win.destroy();
  console.log("Verified goal at 512 in", calls, "requests");
}
app
  .whenReady()
  .then(testGoal)
  .then(
    () => app.exit(0),
    (e) => {
      console.error(
        "Goal check failed:",
        e.message.startsWith("DeepSeek official") ? e.message : e.name,
      );
      app.exit(1);
    },
  );
