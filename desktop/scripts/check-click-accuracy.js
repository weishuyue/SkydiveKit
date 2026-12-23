// Real native clicks on a disposable fixture. No user document is read or edited.
const { app, systemPreferences } = require("electron");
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
const successive = process.argv.includes("--successive");
if (successive && !(live && process.argv.includes("--external")))
  throw Error("Successive test requires --live --external");
const repeats = Number(
  process.argv.find((arg) => arg.startsWith("--repeat="))?.split("=")[1] || 1,
);
if (!Number.isInteger(repeats) || repeats < 1 || repeats > 3)
  throw Error("Repeat must be 1–3");
async function run() {
  if (!systemPreferences.isTrustedAccessibilityClient(false))
    throw Error("Accessibility permission required");
  const request = live
    ? await require("../app/deepseek-keychain").officialConnection(
        AbortSignal.timeout(120000),
      )
    : null;
  const fixture = require("./click-fixture");
  const external = process.argv.includes("--external");
  const win = await (external
    ? fixture.externalFixture()
    : fixture.createFixture());
  const access = platformAccess();
  const checks = [];
  const runAccess = access.run.bind(access);
  access.run = async (method, target) => {
    const started = performance.now();
    const value = await runAccess(method, target);
    checks.push({
      method,
      elapsedMs: Math.round(performance.now() - started),
      ok: !!value,
      ...(method === "snapshot"
        ? {
            windowKnown: !!value?.window,
            controls: value?.controls?.length ?? 0,
          }
        : {}),
    });
    return value;
  };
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
    patchMatches: require("../app/controls/review").patchMatches,
  });
  try {
    for (let sample = 1; sample <= repeats; sample++)
      for (const scenario of successive
        ? ["successive"]
        : ["normal", "tiny", "left", "right", "scroll", "move", "stale"]) {
        const id =
          scenario === "scroll"
            ? "below"
            : ["move", "stale", "successive"].includes(scenario)
              ? "normal"
              : scenario;
        if (scenario === "scroll")
          await js("document.querySelector('#scroller').scrollTop=400");
        if (scenario === "move") {
          const b = win.getBounds();
          await win.setPosition(b.x + 35, b.y + 20);
        }
        await js(
          "for (const id of ['normal','right']) document.getElementById(id).style.transform=''",
        );
        await win.focus();
        await wait(220);
        guard.clearObservation();
        const checkStart = checks.length;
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
        const proposed = [];
        const displaced = new Set();
        const dispatch = async (step) => {
          proposed.push(step);
          const completed = await js("clicked.slice(" + before + ")");
          const target =
            scenario === "successive"
              ? completed.length
                ? "right"
                : "normal"
              : "normal";
          if (
            (scenario === "stale" || scenario === "successive") &&
            !displaced.has(target)
          ) {
            displaced.add(target);
            await js(
              "document.getElementById(" +
                JSON.stringify(target) +
                ").style.transform='translateX(160px)'",
            );
            await wait(100);
          }
          if (
            step.action !== "click" ||
            step.x < 0 ||
            step.x > 1000 ||
            step.y < 0 ||
            step.y > 1000
          )
            throw Error("Only fixture clicks allowed");
          const state = await guard.before(step, async () => {
            if (!(await win.isFocused())) throw Error("Fixture lost focus");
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
          await guard.after(step, false);
          return successive
            ? "Click sent. Inspect the new image and continue only with the remaining requested target. Never repeat a completed click."
            : "Click sent. Inspect the new image and report completion without clicking again.";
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
              stale: "普通按钮",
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
                if (++calls > (successive ? 7 : 3))
                  throw Error("Fixture request budget");
                return request(...args);
              },
            );
            await client.ask(
              successive
                ? "先点击普通按钮一次，再点击右侧的打开按钮一次。按顺序执行，每次工具调用只允许一个点击动作，完成后报告。"
                : "点击" + names[scenario] + "，只点击一次，然后报告完成。",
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
          sample,
          expected: successive ? ["normal", "right"] : id,
          clicks,
          passed:
            scenario === "stale" && !(external && live)
              ? clicks.length === 0 && !!reason
              : successive
                ? clicks.join(",") === "normal,right"
                : clicks.length === 1 && clicks[0] === id,
          expectedOutcome:
            scenario === "stale" && !(external && live)
              ? "reject-stale"
              : successive
                ? "two-ordered-hits"
                : "one-hit",
          route,
          reason,
          calls,
          proposed,
          oracle: step,
          checks: checks.slice(checkStart),
        });
      }
    console.log(
      JSON.stringify(
        {
          mode: live ? "deepseek-fixture" : "native-fixture",
          external,
          results,
        },
        null,
        2,
      ),
    );
  } finally {
    access.close();
    await win.destroy();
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
