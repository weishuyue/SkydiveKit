// Real display captures stay local even in the isolated question test.
const { app, BrowserWindow, screen, systemPreferences } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { setTimeout: wait } = require("node:timers/promises");
const withVoice = process.argv.includes("--voice");
const titles = process.argv.includes("--titles");
const interrupt = process.argv.includes("--interrupt");
if (interrupt) assert.ok(titles);
const combined = process.argv.includes("--combined");
const withApps = process.argv.includes("--apps");
if (titles) assert.ok(withVoice && !withApps);
if (withApps) assert.ok(withVoice);
if (combined) assert.ok(withApps);
const documentTitle = process.argv.includes("--document-title");
if (documentTitle) assert.ok(combined);
let browser,
  expectedTitle,
  allowSelection = false;
let apps,
  completed = 0,
  failed = false;
const dsh = require("../app/dsh");
const speech = require("./synthetic-speech");
const dir =
  process.env.SKYDIVEKIT_CHECK_TMP ||
  fs.mkdtempSync(path.join(tmpdir(), "sky-displays-"));
app.setPath("userData", dir);
fs.writeFileSync(
  path.join(dir, "preferences.json"),
  JSON.stringify({
    provider: "deepseek",
    onboarded: true,
    language: "zh-Hans",
    autoListen: false,
  }),
);
delete process.env.DEEPSEEK_API_KEY;
const askCities = process.argv.includes("--display-questions");
const online = process.argv.includes("--live");
if (online)
  assert.ok(
    (askCities || interrupt) &&
      dsh.managed &&
      !process.argv.includes("--replay"),
  );
if (askCities) assert.ok(withVoice && (withApps || titles));
let phase = "setup",
  answer;
function report(name) {
  phase = name;
  if (dsh.managed) fs.writeFileSync(path.join(dir, "progress"), phase);
  else console.log(phase);
}
const questions = interrupt
  ? require("./interrupt-questions").interruption(
      online ? dsh.post : null,
      report,
    )
  : askCities
    ? require("./display-questions").questions(
        online ? dsh.post : null,
        report,
        titles,
      )
    : null;
let attempts = 0;
global.fetch = dsh.post = async () => {
  attempts++;
  throw Error("No network expected");
};
if (withVoice) {
  if (!dsh.managed) process.env.DEEPSEEK_API_KEY = "offline-fixture";
  const provider = require("../app/vercel");
  provider.DeepSeek = class extends provider.DeepSeek {
    audio(bytes) {
      if (interrupt) questions.audio(bytes);
      super.audio(bytes);
    }
    constructor(key, hooks) {
      super(
        key,
        {
          ...hooks,
          ...(questions
            ? {
                async frame(background) {
                  if (background) return "";
                  return questions.frame(
                    titles ? browser : apps,
                    await hooks.frame(),
                  );
                },
                observe: (frame) => hooks.observe(frame, false),
              }
            : {}),
          status(text) {
            if (interrupt) questions.status(text);
            hooks.status(text);
          },
          async focusWindow(title) {
            if (documentTitle) return apps.focus(title, hooks.focusWindow);
            assert.ok(titles && browser);
            assert.equal(title, expectedTitle);
            await browser.before(null, title === "城市计划北京");
            return hooks.focusWindow(title);
          },
          async act(steps, local) {
            if (titles) {
              assert.ok(allowSelection && local);
              allowSelection = false;
              assert.deepEqual(steps, [{ action: "press", text: "primary+a" }]);
              await browser.after();
              await browser.before(null, true);
              return hooks.act(steps, local);
            }
            assert.ok(apps);
            return apps.act(steps, local, hooks.act);
          },
          focusRunning(name, continuing) {
            assert.ok(apps);
            return apps.focus(name, (target) =>
              hooks.focusRunning(target, continuing),
            );
          },
          done(message) {
            answer = message;
            completed++;
            hooks.done(message);
          },
          error(message) {
            failed = true;
            hooks.error(message);
          },
          point: questions ? async () => false : assert.fail,
        },
        questions?.request ?? global.fetch,
      );
      const transcribe = this.speech.transcript.bind(this.speech);
      this.speech.transcript = async (...args) => {
        const text = await transcribe(...args);
        console.log("Synthetic speech", text);
        return text;
      };
    }
  };
}
require("../app/main");
async function until(check, limit = 120) {
  for (let attempt = 0; attempt < limit; attempt++) {
    if (await check()) return;
    await wait(50);
  }
  throw Error("Display check timed out.");
}
async function verify() {
  assert.equal(process.platform, "darwin");
  assert.equal(systemPreferences.getMediaAccessStatus("screen"), "granted");
  const displays = screen.getAllDisplays();
  if (!titles) assert.ok(displays.length >= 2, "Connect a second display");
  const windowFor = (file) =>
    BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith(file + ".html"),
    );
  await until(() => windowFor("bar")?.isVisible());
  const bar = windowFor("bar"),
    overlay = windowFor("overlay");
  const run = (code) => bar.webContents.executeJavaScript(code);
  const marks = titles
    ? []
    : displays.map(({ bounds: { x, y, width, height } }, index) => {
        const color = index % 2 ? "#16df41" : "#d419ef";
        const mark = new BrowserWindow({
          width: 160,
          height: 160,
          x: Math.floor(x + width / 2) - 80,
          y: Math.floor(y + height / 2) - 80,
          frame: false,
          backgroundColor: color,
          focusable: false,
          alwaysOnTop: true,
          show: false,
        });
        mark.setIgnoreMouseEvents(true);
        mark.showInactive();
        return mark;
      });
  try {
    if (withVoice) {
      await voiceCheck(bar, run, displays);
      return;
    }
    for (const [i, d] of displays.entries()) {
      const { x, y } = d.workArea;
      bar.setPosition(x + 80, y + 80);
      await wait(450);
      assert.equal(screen.getDisplayMatching(bar.getBounds()).id, d.id);
      assert.ok(await run("!display && !opening"), "Old stream retained");
      await run("capture()");
      await wait(350);
      const matches = await run(
        "(" + checkMarker.toString() + ")(" + (i % 2) + ")",
      );
      assert.ok(matches, "Wrong display captured");
      await run('sky.send("command","label Display test")');
      await until(() => overlay.isVisible());
      assert.deepEqual(overlay.getContentBounds(), d.bounds);
      console.log(
        "Verified display",
        i + 1,
        "capture and overlay",
        d.bounds.width,
        d.bounds.height,
      );
      // Leave a capture open to verify the cross-display reset.
      await until(() => run("!busy && !display"));
      await run("capture()");
      assert.ok(await run("!!display && display.active"));
    }
  } finally {
    for (const w of marks) w.destroy();
    await run("reset()");
    await apps?.close();
    await browser?.close();
  }
}
async function checkMarker(green) {
  await media("frame");
  const canvas = frameCanvas;
  const [r, g, b] = canvas
    .getContext("2d")
    .getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
  return green ? g > 150 && r < 110 && b < 130 : r > 150 && g < 100 && b > 150;
}
app
  .whenReady()
  .then(verify)
  .then(
    () => finish(0),
    (e) => {
      console.error(e.message);
      finish(1);
    },
  );
function finish(code) {
  if (dsh.managed)
    fs.writeFileSync(
      path.join(dir, "result"),
      code ? "display check failed at " + phase : "pass",
    );
  else app.exit(code);
}

// Replace only getUserMedia. Capture the real display with the regular
// getDisplayMedia handler. Keep the same microphone and AudioContext.
function syntheticMic() {
  const source = new AudioContext({ sampleRate: 16000 });
  const dest = source.createMediaStreamDestination();
  navigator.mediaDevices.getUserMedia = async () => dest.stream;
  window.playSpeech = async (data) => {
    await source.resume();
    const pcm = new Int16Array(
      Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer,
    );
    const buffer = source.createBuffer(1, pcm.length, 16000);
    buffer.copyToChannel(
      Float32Array.from(pcm, (v) => v / 32768),
      0,
    );
    const track = source.createBufferSource();
    track.buffer = buffer;
    track.connect(dest);
    track.start(source.currentTime + 0.2);
  };
}
async function voiceCheck(bar, run, displays) {
  const { chooseDisplay } = require("../app/mac-displays");
  const primary = screen.getPrimaryDisplay();
  const other = titles
    ? null
    : chooseDisplay(displays, primary.id, primary.id, 2).display;
  const current = () => screen.getDisplayMatching(bar.getBounds()).id;
  const check = async (d) => {
    assert.equal(current(), d.id);
    assert.equal(attempts, 0);
    assert.ok(
      await run(
        "voice && stream===micRef && stream.active && context===contextRef && context.state==='running' && display?.active && video.srcObject===display",
      ),
    );
    await wait(330);
    assert.ok(
      await run(
        "(" +
          checkMarker.toString() +
          ")(" +
          (displays.findIndex((v) => v.id === d.id) % 2) +
          ")",
      ),
      "Wrong display after switch",
    );
  };
  // Do not block Electron running the system synthesizer while measuring
  // a streaming model response or the interruption that follows.
  const replacement = "切换到标题包含城市计划杭州的窗口然后全选当前文档内容。";
  const prepared = interrupt ? speech(16000, replacement, "Tingting") : null;
  const play = async (prompt) => {
    const bytes =
      prepared && prompt === replacement
        ? prepared
        : speech(16000, prompt, "Tingting");
    await run("playSpeech(" + JSON.stringify(bytes.toString("base64")) + ")");
  };
  await until(() => run("!!prefs?.onboarded && !voice"));
  assert.equal(current(), primary.id);
  await run("(" + syntheticMic.toString() + ")()");
  if (titles)
    browser = await require("./voice-browser").browserFixture(
      false,
      true,
      false,
      true,
    );
  if (withApps)
    apps = await require("./display-apps").displayApps(other, documentTitle);
  await run("beginVoice()");
  assert.ok(await run("!!voice && !!display && !!stream"));
  await run(
    "window.micRef=stream; window.contextRef=context; window.oldDisplay=display; true",
  );
  if (!titles) await check(primary);
  console.log("Ready on primary display");
  const frame = () => run('media("frame")');
  const ask = async (text, question = false) => {
    const before = completed;
    await play(text);
    await until(
      () => {
        if (failed || attempts) throw Error("Unexpected speech route");
        return completed === before + 1;
      },
      question ? 500 : combined || titles ? 300 : 120,
    );
    await wait(350);
    assert.ok(
      await run("voice && !busy && stream===micRef && context===contextRef"),
    );
    if (question || titles) return answer;
    await apps.verify(await frame());
  };
  if (titles) {
    const select = async (title, more = "") => {
      expectedTitle = title;
      return ask("切换到标题包含" + title + "的窗口" + more + "。");
    };
    await browser.before();
    await browser.checkCapture(await frame());
    report("duplicate-title");
    assert.match(await select("城市计划"), /多个窗口/);
    await browser.before();
    if (interrupt) {
      const count = completed;
      report("waiting-for-stream");
      await play("请用八百字详细介绍网页里写的这个城市。");
      await questions.waitForReply(
        bar,
        run,
        until,
        () => !failed && !attempts && completed === count,
      );
      await browser.before();
      allowSelection = true;
      await select("城市计划杭州", "然后全选当前文档内容");
      assert.equal(completed, count + 1);
      assert.equal(allowSelection, false);
      questions.verifyAbort();
      await browser.checkSelection();
      await browser.checkCapture(await frame());
      questions.finish(await ask("请只告诉我这个网页里写的城市名。", true));
      assert.equal(completed, count + 2);
    } else if (questions) {
      await questions.ask(0, (text) => ask(text, true));
      expectedTitle = "城市计划杭州";
      await questions.ask(1, (text) =>
        ask("切换到标题包含" + expectedTitle + "的窗口然后" + text, true),
      );
      await questions.ask(2, (text) => ask(text, true));
      questions.finish();
    } else {
      report("title-and-select");
      allowSelection = true;
      await select("城市计划杭州", "然后全选当前文档内容");
      assert.equal(allowSelection, false);
      await browser.checkSelection();
      await browser.checkCapture(await frame());
    }
    report("title-return");
    assert.match(await select("城市计划北京"), /已切到指定窗口/);
    await browser.after(true);
    await browser.checkCapture(await frame());
    await play("停止。");
    await until(() => run("!voice && !display && !context && !stream"));
    assert.ok(
      await run(
        "!micRef.active && !oldDisplay.active && contextRef.state==='closed'",
      ),
    );
    assert.equal(attempts, 0);
    report("verified-titles-and-stop");
    return;
  }
  const question = (n, prefix = "") =>
    questions?.ask(n, (text) => ask(prefix + text, true));
  if (apps) {
    await apps.verify(await frame());
    await ask("切换到第二个标签页。");
    await question(0);
  }
  for (const [prompt, d] of [
    ["切换到第二个屏幕。", other],
    ["切换到第一个屏幕。", primary],
  ]) {
    if (combined && d.id === other.id) {
      const prefix = documentTitle
        ? "切换到第二个屏幕然后切换到标题包含城市会议记录的窗口然后"
        : "切换到第二个屏幕然后切换到应用文本编辑然后";
      if (questions) await question(1, prefix);
      else await ask(prefix + "全选当前文档内容。");
    } else await play(prompt);
    await until(async () => {
      if (attempts) throw Error("Unexpected model attempt");
      return (
        current() === d.id &&
        (await run("!busy && voice && display?.active && display!==oldDisplay"))
      );
    });
    assert.ok(
      await run("oldDisplay.getTracks().every(t=>t.readyState==='ended')"),
    );
    await check(d);
    if (apps && d.id === other.id) {
      if (!combined) await ask("切换到应用文本编辑。");
      if (!combined || questions) await ask("请全选当前文档内容。");
      if (!combined) await question(1);
    } else if (apps) {
      await apps.finish(await frame());
      await question(2);
    }
    await run("window.oldDisplay=display;true");
    console.log(
      "Verified spoken switch with uninterrupted audio",
      d.bounds.width,
      d.bounds.height,
    );
  }
  if (combined && !questions) {
    // The document is still frontmost on display 2. A typed instruction
    // naming display 1 must not dispatch another keyboard command.
    const previous = completed;
    await run(
      'sky.send("command","切换到第一个屏幕然后切换到应用文本编辑再全选当前文档内容")',
    );
    await until(() => failed || completed > previous);
    assert.equal(failed, false);
    assert.match(answer, /未能确认指定屏幕上的前台窗口/);
    await check(primary);
    await apps.finish(await frame());
    report("wrong-screen-blocked");
  }
  await play("停止。");
  await until(() => run("!voice && !display && !context && !stream"));
  assert.ok(
    await run(
      "!micRef.active && !oldDisplay.active && contextRef.state==='closed'",
    ),
  );
  assert.equal(attempts, 0);
  if (questions) {
    questions.finish();
    return;
  }
  console.log("Verified spoken stop and no model traffic.");
  // Typed local selection must not silently start the mic or an idle capture.
  for (const [target, d] of [
    ["switch to monitor 2", other],
    ["切回主屏", primary],
  ]) {
    await run('sky.send("command",' + JSON.stringify(target) + ")");
    await until(
      async () =>
        current() === d.id &&
        (await run("!busy && !voice && !opening && !display")),
    );
  }
  // Begin a separate session with a fresh audio source. Delay the second
  // display grant using a canvas, so no real screen is held after Stop.
  await run("(" + syntheticMic.toString() + ")()");
  await run("beginVoice()");
  assert.ok(await run("!!voice && display.active && stream.active"));
  await run(`
    window.initialVideo=display;
    window.initialMic=stream;
    window.delayedGrant=Promise.withResolvers();
    window.requestedDisplay=false;
    navigator.mediaDevices.getDisplayMedia=()=>{ window.requestedDisplay=true;return delayedGrant.promise; };
    true
  `);
  const before = completed;
  await play("切换到第二个屏幕。");
  await until(() =>
    run(
      "requestedDisplay && voice && !initialVideo.active && initialMic.active && !!opening",
    ),
  );
  assert.equal(current(), other.id);
  assert.ok(bar.isVisible(), "Stop must remain accessible while switching");
  await play("停止。");
  await until(() =>
    run("!voice && !display && !stream && !opening && !initialMic.active"),
  );
  await run(`
    window.late=document.createElement("canvas").captureStream(1);
    delayedGrant.resolve(late);
    true
  `);
  await until(() =>
    run("!late.active && !display && !opening && !voice && !video.srcObject"),
  );
  await wait(180);
  assert.equal(completed, before);
  assert.equal(failed, false);
  assert.equal(attempts, 0);
  console.log("Spoken stop rejected a late display grant.");
}
