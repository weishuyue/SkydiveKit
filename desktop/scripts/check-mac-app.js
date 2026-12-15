// Exercise the full voice bar and /usr/bin/open. Only synthetic canvas frames
// and generated speech can enter this test. Calculator must not already be open.
const { app, BrowserWindow, systemPreferences, ipcMain } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { execFileSync, spawnSync } = require("node:child_process");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");
const speech = require("./synthetic-speech");
const { DeepSeek } = require("../app/vercel");
const { managed } = require("../app/dsh");
const live = managed || process.argv.includes("--live");
const key = live && process.env.DEEPSEEK_API_KEY;
delete process.env.DEEPSEEK_API_KEY;
const system = { env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME } };
const calculator = () => {
  const pid = spawnSync("/usr/bin/pgrep", ["-x", "Calculator"], system);
  return pid.status === 1 ? "" : pid.stdout.toString().trim();
};
const front = () =>
  execFileSync(
    "/usr/bin/osascript",
    [
      "-l",
      "JavaScript",
      "-e",
      'ObjC.import("AppKit"); $.NSWorkspace.sharedWorkspace.frontmostApplication.bundleIdentifier.js === "com.apple.calculator"',
    ],
    system,
  )
    .toString()
    .trim() === "true";
const dir =
  process.env.SKYDIVEKIT_CHECK_TMP ||
  fs.mkdtempSync(path.join(tmpdir(), "sky-mac-"));
process.on("uncaughtException", (error) => {
  console.error(error.name, error.code, error.stack?.split("\n")[1]);
  app.exit(1);
});
app.setPath("userData", dir);
fs.writeFileSync(
  path.join(dir, "preferences.json"),
  JSON.stringify({
    provider: "deepseek",
    language: "zh-Hans",
    onboarded: false,
    autoListen: false,
  }),
);
if (!managed) process.env.DEEPSEEK_API_KEY = key || "offline-fixture";
const provider = require("../app/vercel");
let finished = Promise.withResolvers();
const cross = process.argv.includes("--cross-app");
let browser,
  scrolled = false,
  stage = "launch";
function progress(event) {
  const marker = [stage, event].join(" ");
  if (managed) fs.writeFileSync(path.join(dir, "progress"), marker);
  else console.log(marker);
}
const expectedCalls = live ? (cross ? 3 : 2) : 0;
let propose;
const { reviewing } = require("../app/controls/review");
let count = 0,
  calls = 0,
  blocks = 0,
  stops = 0,
  opened,
  bar;
const run = (code) => bar.webContents.executeJavaScript(code);
const until = async (test) => {
  for (let i = 0; i < 120; i++) {
    if (await test()) return;
    await wait(50);
  }
  throw Error("Timeout waiting for Mac state.");
};
provider.DeepSeek = class extends DeepSeek {
  constructor(secret, callbacks, post) {
    if (managed) assert.ok(typeof post === "function" && !secret && !key);
    propose = callbacks.act;
    super(
      secret,
      {
        ...callbacks,
        endVoice() {
          stops++;
          callbacks.endVoice();
        },
        async act(steps, local) {
          if (stage === "scroll") {
            assert.ok(local && !scrolled);
            assert.deepEqual(steps, [{ action: "scroll", dy: 600 }]);
            await browser.before();
            const result = await callbacks.act(steps, local);
            await browser.after();
            scrolled = true;
            return result;
          }
          assert.equal(stage, "launch");
          assert.equal(!!local, !live);
          assert.equal(count++, 0);
          assert.equal(steps.length, 1);
          assert.equal(steps[0].action, "open");
          assert.equal(steps[0].text, "calculator");
          assert.equal(calculator(), "");
          const action = callbacks.act(steps, local);
          const [result] = await Promise.all([
            action,
            (async () => {
              await until(front);
              await run('paintState("Calculator")');
            })(),
          ]);
          opened = calculator();
          assert.match(opened, /^\d+$/);
          console.log("Verified Calculator became frontmost.");
          await wait(220);
          return result;
        },
        done(message) {
          progress("done");
          callbacks.done(message);
          finished.resolve(message);
        },
        error(message) {
          progress("error");
          callbacks.error(message);
          finished.reject(Error(message));
        },
      },
      async (url, options) => {
        if (!calls)
          console.log(
            "Speech",
            JSON.parse(options.body).messages.at(-1).content[0].text,
          );
        assert.ok(
          stage !== "scroll" &&
            live &&
            (managed || key) &&
            ++calls <= expectedCalls,
        );
        progress("request-" + calls);
        assert.equal(url, DeepSeek.endpoint);
        const body = JSON.parse(options.body);
        if (calls === 3) {
          assert.equal(body.messages[1].role, "user");
          assert.equal(body.messages[2].role, "assistant");
          assert.ok(
            !JSON.stringify(body.messages.slice(0, -1)).includes("data:image"),
          );
        }
        if (calls === 2)
          console.log("Review frame", body.messages.at(-2).content);
        const image = body.messages.at(-1).content.at(-1).image_url.url;
        // Match the exact encoded canvas, never a screen or a window thumbnail.
        const matches = await run(
          'frameCanvas.toDataURL("image/jpeg",0.78) === ' +
            JSON.stringify(image) +
            " && display===testStream && video.srcObject===testStream",
        );
        assert.ok(matches, "Unexpected capture source");
        return managed ? post(url, options) : fetch(url, options);
      },
    );
  }
};
require("../app/main");
ipcMain.on("audio", () => blocks++);
async function runCheck() {
  assert.equal(process.platform, "darwin");
  if (live && !managed) assert.ok(key, "Set DEEPSEEK_API_KEY for --live");
  assert.equal(calculator(), "", "Quit Calculator before testing.");
  assert.equal(systemPreferences.getMediaAccessStatus("microphone"), "granted");
  await until(
    () =>
      (bar = BrowserWindow.getAllWindows().find(
        (w) => w.isVisible() && w.webContents.getURL().endsWith("bar.html"),
      )),
  );
  progress("setup");
  await until(() =>
    run(
      '!!prefs && !$("settings").hidden && selected()==="deepseek" && modelId()==="deepseek-flash" && canSpeak()',
    ),
  );
  assert.ok(
    await run(
      '!voice && !stream && !display && !$("autoListen").checked && !$("key").value',
    ),
  );
  if (managed) assert.ok(await run('prefs.credentials.deepseek.env==="DSH"'));
  await run("save(false)");
  assert.ok(await run('page==="Permissions" && !voice && !stream && !display'));
  await run("save(false)");
  await until(() => run("!!prefs?.onboarded"));
  assert.ok(await run('!voice && !stream && !display && $("settings").hidden'));
  const saved = JSON.parse(
    fs.readFileSync(path.join(dir, "preferences.json"), "utf8"),
  );
  assert.ok(
    !saved.deepseekSecret && saved.provider === "deepseek" && !saved.autoListen,
  );
  progress("configured");
  const prompt = live ? "请帮我启动苹果系统自带的计算器应用。" : "打开计算器。";

  await run("(" + setup.toString() + ")()");
  await run("beginVoice()");
  assert.ok(
    await run("voice && context?.state==='running' && display===testStream"),
  );
  async function ask(phrase) {
    progress("speech");
    finished = Promise.withResolvers();
    const pcm = speech(16000, phrase, "Tingting");
    await run(
      'window.sourceAudio="' + pcm.toString("base64") + '"; playTest()',
    );
    return Promise.race([
      finished.promise,
      wait(22000, null, { ref: false }).then(() => {
        throw Error("No completion");
      }),
    ]);
  }
  if (cross) {
    browser = await require("./voice-browser").browserFixture();
    stage = "scroll";
    await ask("向下滚动。");
    assert.ok(scrolled && !calls);
    stage = "launch";
  }
  await ask(prompt);
  if (cross) {
    await browser.verifyBackground();
    if (live) {
      stage = "follow";
      await run('paintState("Mac desktop")');
      await wait(300);
      const answer = await ask("刚才我让你打开了哪个应用？");
      assert.match(answer, /计算器|計算機|計算器|calculator/i);
      console.log(
        "Confirmed follow-up from history without the previous image.",
      );
    }
  }
  assert.ok(blocks > 20);
  assert.equal(count, 1);
  assert.equal(calls, expectedCalls);
  assert.ok(front());
  // No native text may be sent, even if someone manually clicks Allow during the test.
  let writes = 0;
  require("../app/native").type = () => {
    writes++;
    throw Error("Unexpected approval");
  };
  progress("approval");
  const review = propose(
    [{ action: "type", text: "SkydiveKit · cancel test" }],
    false,
  ).then(
    () => false,
    () => true,
  );
  await until(
    () =>
      reviewing() &&
      BrowserWindow.getAllWindows().some(
        (w) => w.isVisible() && w.webContents.getURL().endsWith("review.html"),
      ),
  );
  const stopSpeech = speech(16000, "停止。", "Tingting");
  await run(
    'window.sourceAudio="' + stopSpeech.toString("base64") + '"; playTest()',
  );
  await until(() => run("!voice && !stream && !context && !display"));
  assert.equal(count, 1);
  assert.equal(calls, expectedCalls);
  assert.equal(stops, 1);
  assert.ok(await review);
  assert.equal(writes, 0);
  assert.ok(!reviewing());
  console.log("Spoken stop dismissed the real approval without typing.");
  console.log("Voice bar stopped.", blocks, "PCM blocks,", calls, "API calls.");
}
function setup() {
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 480;
  const c = canvas.getContext("2d");
  window.paintState = (label) => {
    c.fillStyle = "#103460";
    c.fillRect(0, 0, 800, 480);
    c.fillStyle = "white";
    c.font = "32px sans-serif";
    if (label === "Calculator") {
      c.fillStyle = "#41454A";
      c.fillRect(260, 15, 280, 452);
      c.fillStyle = "white";
      c.fillText(label, 280, 65);
      c.fillText("0", 480, 120);
      [..."789÷456×123−0.=+"].forEach((d, i) => {
        const x = 273 + (i % 4) * 65,
          y = 146 + Math.floor(i / 4) * 78;
        c.fillStyle = i % 4 === 3 ? "orange" : "#76797C";
        c.fillRect(x, y, 60, 70);
        c.fillStyle = "white";
        c.fillText(d, x + 19, y + 46);
      });
    } else c.fillText(label, 50, 230);
  };
  paintState("Mac desktop");
  window.testStream = canvas.captureStream(24);
  navigator.mediaDevices.getDisplayMedia = async () => testStream;
  const source = new AudioContext({ sampleRate: 16000 });
  const dest = source.createMediaStreamDestination();
  navigator.mediaDevices.getUserMedia = async () => dest.stream;
  window.playTest = async () => {
    await source.resume();
    const pcm = new Int16Array(
      Uint8Array.from(atob(sourceAudio), (s) => s.charCodeAt(0)).buffer,
    );
    const data = source.createBuffer(1, pcm.length, 16000);
    data.copyToChannel(
      Float32Array.from(pcm, (v) => v / 32768),
      0,
    );
    const track = source.createBufferSource();
    track.buffer = data;
    track.connect(dest);
    track.start(source.currentTime + 0.25);
  };
}
app
  .whenReady()
  .then(runCheck)
  .finally(async () => {
    progress("closing");
    await browser?.close();
    progress("closed");
  })
  .then(
    () => finish(0),
    (err) => {
      console.error(err.message);
      progress("failed-" + err.name);
      finish(1);
    },
  );
function finish(code) {
  if (opened && calculator() === opened && front()) {
    execFileSync(
      "/usr/bin/osascript",
      [
        "-l",
        "JavaScript",
        "-e",
        'ObjC.import("AppKit"); $.NSRunningApplication.runningApplicationWithProcessIdentifier(' +
          opened +
          ").terminate",
      ],
      system,
    );
  }
  if (managed) {
    fs.writeFileSync(
      path.join(dir, "result"),
      code === 0
        ? "pass"
        : "failed after " +
            calls +
            " model requests, " +
            count +
            " launches and " +
            stops +
            " spoken stops",
    );
    return;
  }
  app.exit(code);
}
