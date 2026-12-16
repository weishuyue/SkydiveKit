// Exercise the full voice bar and /usr/bin/open with synthetic speech. Live
// requests use only isolated fixtures. Full-screen pixels stay local.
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
const changes = process.argv.includes("--changes");
const transient = process.argv.includes("--transient");
if (transient) assert.ok(changes);
const beforeSpeech = process.argv.includes("--before-speech");
const recentWindows = beforeSpeech && process.argv.includes("--native-screen");
if (beforeSpeech) assert.ok(transient || recentWindows);
let duringFrame;
const preColors = new Map();
let blueFrame, orangeFrame;
const replay = process.argv.includes("--replay");
// During comparison replay only, hold an earlier model action until the
// replacement has finished. A model or network may ignore cancellation.
const delayed =
  changes && replay && !beforeSpeech ? Promise.withResolvers() : null;
let oldSignal,
  retired = false,
  attempted = 0,
  completed = 0;
const live = replay || managed || process.argv.includes("--live");
const key = live && !replay && process.env.DEEPSEEK_API_KEY;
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
const tabs = process.argv.includes("--tabs");
const withEditor = process.argv.includes("--editor");
if (withEditor) assert.ok(tabs && cross && live && !changes);
const roundTrip = process.argv.includes("--round-trip");
if (roundTrip) assert.ok(withEditor);
const byApp = process.argv.includes("--by-app");
const across = process.argv.includes("--across-screens");
if (across) assert.ok(byApp);
const stopReturn = process.argv.includes("--stop-return");
if (stopReturn)
  assert.ok(across && replay && process.argv.includes("--native-screen"));
let checkDisplay;
let isolated,
  switches = 0,
  returns = 0;
const transfer = process.argv.includes("--transfer"),
  divertInput = process.argv.includes("--divert-input"),
  cancelInput = process.argv.includes("--cancel-input");
if (transfer) assert.ok(roundTrip);
if (byApp) assert.ok(roundTrip && !transfer);
let proposals = 0,
  written = 0;
let journey;
const windows = process.argv.includes("--windows");
const nativeScreen = process.argv.includes("--native-screen");
const captureDisplay = nativeScreen || across;
if (divertInput) assert.ok(transfer && replay && !nativeScreen);
if (cancelInput) assert.ok(transfer && replay && !divertInput);
const visualPoint = process.argv.includes("--visual-point");
const movedPoint = process.argv.includes("--moved-point");
if (movedPoint) assert.ok(visualPoint && replay);
if (visualPoint) assert.ok(live && !nativeScreen && !changes && !cross);
if (nativeScreen) {
  assert.ok(
    replay &&
      (windows || (withEditor && !beforeSpeech)) &&
      cross &&
      !changes &&
      !process.argv.includes("--live"),
  );
  const offline = () => {
    throw Error("Native capture must stay offline");
  };
  global.fetch = offline;
  require("../app/dsh").post = offline;
}
let browser,
  scrolled = false,
  stage = "launch";
function progress(event) {
  const marker = [stage, event].join(" ");
  if (managed) fs.writeFileSync(path.join(dir, "progress"), marker);
  else console.log(marker);
}
function requestCount() {
  if (byApp) return stopReturn ? 1 : 2;
  if (transfer) return divertInput || cancelInput ? 6 : 7;
  if (withEditor) return roundTrip ? 6 : 4;
  if (visualPoint || recentWindows) return 1;
  if (changes) return delayed ? 2 : 1;
  if (!live) return 0;
  return cross ? 5 : 2;
}
const expectedCalls = requestCount();
async function paintBrowser() {
  if (nativeScreen) return;
  await run("drawPage(" + JSON.stringify(await browser.frame()) + ")");
  await wait(260);
}
let propose;
let failure = "unknown";
function failureClass(message) {
  const known = [
    "Paused · You took control",
    "Paused · The target changed",
    "Paused · Another action",
    "Paused · Waiting",
    "Paused · Duplicate tool request",
    "Paused · Expected a single action",
    "Paused · That action had no visible effect",
    "Paused · The pointer moved off target",
    "DSH DeepSeek",
    "Unexpected capture source",
    "Arrow offset",
    "Browser city missing",
    "Editor city missing",
    "Wrong city order",
    "First tab flower missing",
    "Missing original window",
    "Wrong capture display",
    "Capture did not rotate",
    "Missing second display",
    "Unexpected form input or focus",
    "Missing field verification",
    "Editor observation missing",
    "Task ended before",
    "Editor file changed",
    "Unexpected editor batch",
    "Unexpected named app tool",
    "App routing prefix leaked",
    "Missing single step limit",
    "Missing original window action",
    "Named app input count",
    "Named app return count",
    ...["click", "type", "press", "wait", "open", "label"].map(
      (kind) => "Unexpected editor " + kind,
    ),
    "Unexpected editor action",
    "Unexpected editor coordinates",
    "Unexpected editor shortcut",
    "TextEdit verification failed",
    "Blank TextEdit capture",
    "No visible change after editor action",
    "TextEdit display differs",
    "TextEdit display lacks selection",
    "Test line outside",
    "Test window absent",
    "Blank TextEdit line",
    "Paused",
    "Invalid",
    "No completion",
    "Timeout",
    "Unsupported app",
    "Unsupported tool",
    "Unsupported shortcut",
    "Unsupported action",
    "Unsupported",
    "The expression",
    "Expected",
    "No response",
    "No answer",
    "Cancelled",
    "The model",
    "Cannot",
  ];
  return known.find((prefix) => message.startsWith(prefix)) || "other";
}
const { reviewing } = require("../app/controls/review");
// The isolated test process supplies a decision only for the hard-coded
// two-character fixture. The shipped review window is never clicked.
if (transfer && !cancelInput) {
  const review = require("../app/controls/review");
  review.approve = async ({ step, scope, signal }) => {
    assert.equal(proposals++, 0);
    assert.equal(step.action, "type");
    assert.equal(step.text, "青岛");
    assert.equal(scope, "range", "Missing field verification");
    assert.ok(stage === "editor" && calls === 6 && !signal.aborted);
    await browser.checkFields();
    if (divertInput) await browser.divertField();
    progress(divertInput ? "field-changed" : "field-verified");
    return true;
  };
}
// A mistaken click on Allow must never dispatch text during cancellation.
if (transfer) {
  const driver = require("../app/native");
  const type = driver.type.bind(driver);
  driver.type = async (text) => {
    written++;
    assert.ok(!cancelInput && !divertInput && proposals === 1 && written === 1);
    assert.equal(text, "青岛");
    await browser.checkFields();
    type(text);
  };
}
let count = 0,
  calls = 0,
  blocks = 0,
  stops = 0,
  opened,
  bar;
const run = (code) => bar.webContents.executeJavaScript(code);
const until = async (test, attempts = 120) => {
  for (let i = 0; i < attempts; i++) {
    if (await test()) return;
    await wait(50);
  }
  throw Error("Timeout waiting for Mac state.");
};
provider.DeepSeek = class extends DeepSeek {
  async ask(...args) {
    const old = stage === "pending";
    try {
      return await super.ask(...args);
    } finally {
      if (old) retired = true;
    }
  }
  constructor(secret, callbacks, post) {
    if (managed) assert.ok(typeof post === "function" && !secret && !key);
    propose = callbacks.act;
    super(
      secret,
      {
        ...callbacks,
        async frame(background) {
          if (across && !background) {
            await checkDisplay(returns ? "home" : "away");
            // Compare real pixels locally. Only the separately captured
            // test document or test viewport may reach the model.
            if (!nativeScreen) await journey.verify(await callbacks.frame());
          }
          if (byApp && !nativeScreen) {
            if (background) return "";
            assert.equal(stage, "named-app");
            assert.equal(switches, 1);
            // Only a verified temporary document or the isolated Chrome
            // viewport can enter the online request, never a real desktop.
            isolated = await journey.isolatedImage(returns ? 0 : 1);
            return isolated;
          }
          const image = await callbacks.frame(background);
          if (stage === "compare") {
            if (delayed)
              assert.ok(
                oldSignal?.aborted,
                "New speech did not cancel the old request on onset",
              );
            const color = await run(
              'display===testStream && video.srcObject===testStream && Array.from(frameCanvas.getContext("2d").getImageData(400,240,1,1).data)',
            );
            assert.ok(color);
            if (beforeSpeech) {
              assert.ok(background);
              assert.ok(
                await run(
                  'frameCanvas.toDataURL("image/jpeg",0.78) === ' +
                    JSON.stringify(image),
                ),
              );
            }
            if (
              beforeSpeech &&
              color[1] > 210 &&
              color[0] < 60 &&
              color[2] < 60
            ) {
              duringFrame = image;
            } else if (color[2] > 200 && color[0] < 60) {
              if (beforeSpeech) preColors.set(image, "blue");
              blueFrame ??= image;
              if (!background) assert.ok(transient);
            } else {
              assert.ok(color[0] > 200 && color[2] < 60);
              if (beforeSpeech) preColors.set(image, "orange");
              orangeFrame ??= image;
              if (!background) assert.ok(!transient);
            }
          }
          return image;
        },
        endVoice() {
          stops++;
          callbacks.endVoice();
        },
        async focusRunning(name, continuing) {
          if (!byApp) return callbacks.focusRunning(name, continuing);
          assert.ok(continuing && name === "文本编辑");
          assert.equal(stage, switches ? "named-select" : "named-app");
          assert.equal(++switches, returns + 1);
          progress("activating-app");
          return journey.focus(name, (target) =>
            callbacks.focusRunning(target, true),
          );
        },
        async returnWindow() {
          assert.ok(roundTrip && journey);
          progress("return-to-origin");
          if (byApp) {
            assert.equal(calls, 1);
            assert.equal(returns++, 0);
            return journey.returnToBrowser(callbacks.returnWindow);
          }
          return journey.restore(callbacks.returnWindow, browser, paintBrowser);
        },
        async act(steps, local) {
          attempted++;
          if (byApp && !local) {
            const name = steps[0].action;
            const safe = [
              "click",
              "press",
              "open",
              "type",
              "wait",
              "label",
            ].includes(name)
              ? name
              : "other";
            failure = "Unexpected named app tool " + safe;
            throw Error(failure);
          }
          if (stage === "after-return")
            return journey.firstTab(steps, local, callbacks.act);
          if (journey)
            return journey.act(
              steps,
              local,
              callbacks.act,
              browser,
              paintBrowser,
              run,
            );
          if (visualPoint) {
            assert.equal(attempted, 1);
            assert.equal(steps.length, 1);
            assert.equal(steps[0].action, "label");
            assert.equal(steps[0].text, "静音按钮");
            await browser.before();
            return callbacks.act(steps, local);
          }
          if (
            changes ||
            recentWindows ||
            stage === "focus" ||
            stage === "point"
          )
            throw Error("Unexpected desktop action");
          if (["previous", "next", "first-tab", "second-tab"].includes(stage)) {
            assert.ok((windows || tabs) && replay && local && scrolled);
            const reverse = stage === "previous" || stage === "first-tab";
            const expected = tabs
              ? {
                  previous: "ctrl+shift+tab",
                  next: "ctrl+tab",
                  "first-tab": "primary+1",
                  "second-tab": "primary+2",
                }[stage]
              : reverse
                ? "primary+shift+grave"
                : "primary+grave";
            assert.deepEqual(steps, [{ action: "press", text: expected }]);
            await browser.before(steps[0], reverse);
            const result = await callbacks.act(steps, true);
            await browser.after(reverse);
            await paintBrowser();
            return result;
          }
          if (["scroll", "tabs", "windows"].includes(stage)) {
            assert.ok(Boolean(local) === !live && !scrolled);
            assert.equal(steps.length, 1);
            if (tabs || windows) {
              assert.equal(steps[0].action, "press");
              assert.equal(
                steps[0].text.toLowerCase(),
                windows ? "primary+grave" : "primary+2",
              );
            } else
              assert.ok(
                steps[0].action === "scroll" &&
                  steps[0].dy > 0 &&
                  steps[0].dy <= 3000,
              );
            await browser.before(steps[0]);
            const [result] = await Promise.all([
              callbacks.act(steps, local),
              (async () => {
                await browser.after();
                if (live) await paintBrowser();
              })(),
            ]);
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
              if (!nativeScreen) await run('paintState("Calculator")');
            })(),
          ]);
          opened = calculator();
          assert.match(opened, /^\d+$/);
          console.log("Verified Calculator became frontmost.");
          await wait(220);
          return result;
        },
        done(message) {
          completed++;
          progress("done");
          callbacks.done(message);
          finished.resolve(message);
        },
        error(message) {
          if (failure === "unknown") failure = failureClass(message);
          progress("error");
          callbacks.error(message);
          finished.reject(Error(message));
        },
      },
      async (url, options) => {
        if (
          [
            "previous",
            "next",
            "first-tab",
            "second-tab",
            "focus",
            "point",
          ].includes(stage)
        )
          throw Error("Unexpected model request for local command");
        if (!calls)
          console.log(
            "Speech",
            JSON.parse(options.body).messages.at(-1).content[0].text,
          );
        assert.ok(
          live && (managed || key || replay) && ++calls <= expectedCalls,
        );
        progress("request-" + calls);
        assert.equal(url, DeepSeek.endpoint);
        const body = JSON.parse(options.body);
        if (journey)
          assert.equal(
            body.tools[0].function.parameters.properties.steps.maxItems,
            1,
            "Missing single step limit",
          );
        if (roundTrip) {
          assert.ok(
            body.tools[0].function.parameters.properties.steps.items.properties.action.enum.includes(
              "return_window",
            ),
            "Missing original window action",
          );
          if (byApp) {
            assert.equal(stage, "named-app");
            assert.equal(returns, calls - 1);
            const prompt = body.messages[1].content[0].text;
            assert.ok(
              !prompt.includes("文本编辑") && prompt.includes("切回原来的窗口"),
              "App routing prefix leaked",
            );
          }
          if (byApp ? calls > 1 : calls > 4)
            assert.ok(
              body.messages.some((m) =>
                m.tool_calls?.some((call) =>
                  /青岛|青島|Qingdao/iu.test(
                    JSON.parse(call.function.arguments).observed ?? "",
                  ),
                ),
              ),
              "Editor observation missing",
            );
        }
        if (journey && calls > 2) {
          const carried = body.messages.some(
            (m) =>
              m.role === "assistant" &&
              m.tool_calls?.some((call) => {
                const { observed } = JSON.parse(call.function.arguments);
                return (
                  typeof observed === "string" &&
                  /苏州|蘇州|Suzhou/iu.test(observed)
                );
              }),
          );
          assert.ok(carried, "Browser city missing from tool context");
          progress("prior-city-in-context");
        }
        const images = body.messages.flatMap((m) =>
          Array.isArray(m.content)
            ? m.content.filter((p) => p.type === "image_url")
            : [],
        );
        if (recentWindows) {
          assert.ok(replay && nativeScreen && stage === "recall");
          assert.equal(body.tools, undefined);
          assert.ok(
            body.messages
              .at(-1)
              .content.some((p) => p.text === "Last sample before speech."),
          );
          assert.ok(images.length >= 3 && images.length <= 4);
          // Check retained frames independently of the synthetic reply.
          let matched = 0;
          for (const image of images) {
            if (
              matched < 3 &&
              (await browser.matchesCapture(image.image_url.url, matched !== 1))
            )
              matched++;
          }
          assert.equal(
            matched,
            3,
            "Missing A/B/A in pre-speech desktop frames",
          );
          progress("verified-recent-windows");
          return Response.json({
            choices: [{ message: { content: "已核对测试窗口" } }],
          });
        }
        assert.equal(
          images.length,
          stage === "compare" ? (transient ? 3 : 2) : 1,
        );
        if (visualPoint) {
          assert.equal(body.messages.length, 2);
          assert.deepEqual(
            body.messages[1].content.map((p) => p.type),
            ["text", "image_url"],
          );
          assert.deepEqual(
            body.tools[0].function.parameters.properties.steps.items.properties
              .action.enum,
            ["label"],
          );
        }
        if (stage === "compare") {
          assert.equal(
            body.messages.length,
            2,
            "Cancelled request reached history",
          );
          if (beforeSpeech) {
            assert.deepEqual(
              images.map((p) => preColors.get(p.image_url.url)),
              ["blue", "orange", "blue"],
            );
          } else {
            assert.ok(blueFrame && images[0].image_url.url === blueFrame);
            assert.ok(orangeFrame && images[1].image_url.url === orangeFrame);
            if (transient) assert.ok(images[2].image_url.url === blueFrame);
          }
          assert.equal(body.tools, undefined);
          if (beforeSpeech) {
            assert.ok(
              duringFrame &&
                images.every((p) => p.image_url.url !== duringFrame),
            );
            assert.ok(
              body.messages[1].content.some(
                (p) => p.text === "Last sample before speech.",
              ),
            );
          }
        }
        if (stage === "follow") {
          assert.equal(body.messages[1].role, "user");
          assert.equal(body.messages[2].role, "assistant");
          assert.ok(
            !JSON.stringify(body.messages.slice(0, -1)).includes("data:image"),
          );
        }
        if (calls === 2 && !changes)
          console.log("Review frame", body.messages.at(-2).content);
        const image = body.messages.at(-1).content.at(-1).image_url.url;
        if (nativeScreen) {
          assert.ok(replay);
          if (journey) {
            if (byApp) await journey.verify(image);
            else await journey.checkCapture(image, browser);
            progress("verified-desktop-" + calls);
          } else if (stage === "windows") {
            await browser.checkCapture(image);
            progress("verified-screen-" + calls);
          }
        } else if (byApp) {
          assert.ok(
            isolated && image === isolated,
            "Unexpected capture source",
          );
          isolated = null;
        } else if (beforeSpeech) {
          assert.ok(
            preColors.get(image) === "blue" &&
              (await run(
                "display===testStream && video.srcObject===testStream",
              )),
          );
        } else {
          // Match the exact encoded canvas, never a screen or a window thumbnail.
          const matches = await run(
            'frameCanvas.toDataURL("image/jpeg",0.78) === ' +
              JSON.stringify(image) +
              " && display===testStream && video.srcObject===testStream",
          );
          assert.ok(matches, "Unexpected capture source");
        }
        if (replay) {
          const old = stage === "pending";
          if (old) {
            oldSignal = options.signal;
            await delayed.promise;
          } else await wait(750);
          const center = visualPoint && (await browser.muteCenter());
          if (movedPoint) {
            await browser.moveMute();
            await paintBrowser();
          }
          const step = journey
            ? journey.replay()
            : center
              ? {
                  action: "label",
                  x: Math.round((center.x * 1000) / center.rect.monitorWidth),
                  y: Math.round((center.y * 1000) / center.rect.monitorHeight),
                }
              : stage === "windows" && !scrolled
                ? { action: "press", text: "cmd+backtick" }
                : stage === "tabs" && !scrolled
                  ? { action: "press", text: "primary+2" }
                  : stage === "scroll" && !scrolled
                    ? { action: "scroll", x: 420, y: 480, dy: 600 }
                    : (old || stage === "launch") && !count
                      ? { action: "open", text: "calculator" }
                      : null;
          return Response.json({
            choices: [
              step
                ? {
                    finish_reason: "tool_calls",
                    message: {
                      role: "assistant",
                      tool_calls: [
                        {
                          type: "function",
                          id: "replay-" + calls,
                          function: {
                            name: "desktop",
                            arguments: JSON.stringify({
                              observed: journey?.observation?.(),
                              steps: [step],
                            }),
                          },
                        },
                      ],
                    },
                  }
                : {
                    message: {
                      role: "assistant",
                      content: journey
                        ? journey.answer
                        : changes
                          ? transient
                            ? "蓝色，橙色，蓝色"
                            : "蓝色变成橙色"
                          : stage === "windows"
                            ? "杭州"
                            : stage === "tabs"
                              ? "苏州"
                              : stage === "scroll"
                                ? "海棠"
                                : "计算器",
                    },
                  },
            ],
          });
        }
        return managed ? post(url, options) : fetch(url, options);
      },
    );
  }
};
require("../app/main");
ipcMain.on("audio", () => blocks++);
async function runCheck() {
  assert.equal(process.platform, "darwin");
  if (tabs || windows)
    assert.ok(
      cross && live && !(tabs && windows),
      "--tabs or --windows requires --cross-app with --live or --replay",
    );
  if (live && !managed && !replay)
    assert.ok(key, "Set DEEPSEEK_API_KEY for --live");
  if (!changes && !visualPoint && !recentWindows && !withEditor)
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
  if (require("../app/streaming-asr").runtime("zh-Hans"))
    assert.ok(
      await run(
        'usesStreaming() && $("localState").textContent===tr("X-ASR installed")',
      ),
    );
  if (managed) assert.ok(await run('prefs.credentials.deepseek.env==="DSH"'));
  assert.ok(
    await run('!$("recallBeforeSpeech").checked && !$("recallOptions").hidden'),
  );
  if (beforeSpeech) {
    await run('$("tabOptions").click(); $("recallBeforeSpeech").click()');
    assert.ok(
      await run(
        'page==="Options" && $("recallBeforeSpeech").checked && $("recallBeforeSpeech").offsetWidth>0',
      ),
    );
  }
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
  assert.equal(saved.recallBeforeSpeech, beforeSpeech);
  progress("configured");
  const prompt = live ? "请帮我启动苹果系统自带的计算器应用。" : "打开计算器。";

  if (recentWindows) {
    stage = "recall";
    browser = await require("./voice-browser").browserFixture(false, true);
  } else if (beforeSpeech) stage = "compare";
  await run(
    "(" + setup.toString() + ")(" + captureDisplay + "," + beforeSpeech + ")",
  );
  await run("beginVoice()");
  assert.ok(
    await run(
      "voice && context?.state==='running' && display?.active && video.srcObject===display && " +
        (captureDisplay ? "!window.testStream" : "display===testStream"),
    ),
  );
  async function play(phrase) {
    progress("speech");
    const pcm = speech(16000, phrase, "Tingting");
    await run(
      'window.sourceAudio="' + pcm.toString("base64") + '"; playTest()',
    );
  }
  async function ask(phrase) {
    finished = Promise.withResolvers();
    await play(phrase);
    return Promise.race([
      finished.promise,
      wait(roundTrip ? 70000 : withEditor ? 42000 : 22000, null, {
        ref: false,
      }).then(() => {
        throw Error("No completion");
      }),
    ]);
  }
  if (recentWindows) {
    await wait(580);
    await browser.showOther(false);
    await wait(520);
    await browser.showOther(true);
    await wait(480);
    assert.equal(calls, 0);
    await ask("我开口前屏幕有什么变化。");
    assert.equal(calls, 1);
    assert.equal(attempted, 0);
    await browser.before();
    await play("停止。");
    await until(() => run("!voice && !stream && !context && !display"));
    assert.equal(stops, 1);
    return;
  }
  if (changes) {
    assert.ok(live && !cross);
    if (delayed) {
      stage = "pending";
      await play(prompt);
      await until(() => !!oldSignal);
      assert.ok(!oldSignal.aborted);
    }
    stage = "compare";
    if (beforeSpeech) {
      await until(() => !!blueFrame);
      await run('paintCircle("#ff8000")');
      await wait(600);
      assert.ok(orangeFrame);
      await run('paintCircle("#0044ff");window.compareMode="before"');
      await wait(460);
      assert.equal(calls, 0);
      progress("flash-ended-before-speech");
    } else {
      await run(
        'paintCircle("#0044ff");window.compareMode=' +
          JSON.stringify(transient ? "transient" : "change"),
      );
      await wait(350);
    }
    const answer = await ask(
      beforeSpeech
        ? "我开口前屏幕有什么变化请按顺序说出三个颜色。"
        : transient
          ? "刚才屏幕有什么变化请按顺序说出三个颜色。"
          : "刚才屏幕有什么变化请说出圆形前后的颜色。",
    );
    assert.match(
      answer,
      transient
        ? /(蓝|藍|blue).*(橙|桔|橘|orange).*(蓝|藍|blue)/isu
        : /(蓝|藍|blue).*(橙|桔|橘|orange)/isu,
    );
    assert.equal(calls, expectedCalls);
    if (delayed) {
      assert.ok(oldSignal.aborted && !retired);
      delayed.resolve();
      await until(() => retired);
      progress("late-action-rejected");
    }
    assert.equal(completed, 1);
    assert.equal(attempted, 0);
    assert.equal(count, 0);
    await run('sky.send("stop")');
    await until(() => run("!voice && !stream && !context && !display"));
    console.log(
      beforeSpeech
        ? "Verified blue, orange, blue before speech and excluded the green frame during speech."
        : transient
          ? "Verified blue, orange, blue within a single utterance and stopped capture."
          : "Verified blue to orange during speech and stopped capture.",
    );
    return;
  }
  async function checkMute() {
    await browser.addMute(visualPoint);
    if (visualPoint) await paintBrowser();
    assert.equal(await ask("请指出静音按钮。"), "Marked");
    const overlay = BrowserWindow.getAllWindows().find(
      (w) => w.isVisible() && w.webContents.getURL().endsWith("overlay.html"),
    );
    assert.ok(overlay);
    await until(() =>
      overlay.webContents.executeJavaScript(
        '!!document.querySelector(".label span")',
      ),
    );
    const offset = await browser.verifyMute(overlay, visualPoint);
    progress("verified-mute " + offset.join(" "));
  }
  if (visualPoint) {
    stage = "visual-point";
    browser = await require("./voice-browser").browserFixture();
    if (movedPoint) {
      await assert.rejects(checkMute(), /Paused · The target changed/);
      assert.equal(calls, 1);
      assert.equal(attempted, 1);
      assert.ok(
        !BrowserWindow.getAllWindows().some(
          (w) =>
            w.isVisible() && w.webContents.getURL().endsWith("overlay.html"),
        ),
      );
      await until(() => run("!voice && !stream && !context && !display"));
      progress("stale-arrow-rejected");
      return;
    }
    await checkMute();
    assert.equal(calls, 1);
    assert.equal(attempted, 1);
    await play("停止。");
    await until(() => run("!voice && !stream && !context && !display"));
    assert.equal(stops, 1);
    return;
  }
  if (byApp) {
    stage = "named-tab";
    const { screen } = require("electron");
    const primary = screen.getPrimaryDisplay();
    const other = across
      ? require("../app/mac-displays").chooseDisplay(
          screen.getAllDisplays(),
          primary.id,
          primary.id,
          2,
        )?.display
      : primary;
    assert.ok(other, "Missing second display");
    journey = await require("./display-apps").displayApps(other);
    if (across) {
      await run(
        "window.micRef=stream;window.audioRef=context;window.displayRef=display;true",
      );
      const current = () => screen.getDisplayMatching(bar.getBounds()).id;
      assert.equal(current(), primary.id);
      checkDisplay = async (phase) => {
        assert.equal(
          current(),
          phase === "home" ? primary.id : other.id,
          "Wrong capture display",
        );
        assert.ok(
          await run(
            "voice && stream===micRef && stream.active && context===audioRef && context.state==='running' && display.active && video.srcObject===display && display!==displayRef && displayRef.getTracks().every(t=>t.readyState==='ended')",
          ),
          "Capture did not rotate",
        );
        await run("window.displayRef=display;true");
        if (stopReturn && phase === "away") {
          await run(`
            window.delayedGrant=Promise.withResolvers();
            navigator.mediaDevices.getDisplayMedia=()=>{
              window.waitingForHome=true;
              return delayedGrant.promise;
            };
            true
          `);
        }
        progress("capture-" + phase);
      };
    }
    await ask("切换到第二个标签页。");
    assert.equal(attempted, 1);
    assert.equal(calls, 0);
    stage = "named-app";
    const phrase =
      (across ? "切换到第二个屏幕然后" : "") +
      "切换到应用文本编辑，然后记住文档里的城市名，再切回原来的窗口，最后依次告诉我文档和网页里的城市名。";
    if (stopReturn) {
      const before = completed;
      await Promise.race([
        ask(phrase).then(() => {
          throw Error("Task ended before return capture");
        }),
        until(
          () =>
            run(
              "window.waitingForHome && voice && !!opening && !displayRef.active && stream===micRef && micRef.active",
            ),
          1200,
        ),
      ]);
      assert.equal(screen.getDisplayMatching(bar.getBounds()).id, primary.id);
      assert.ok(bar.isVisible(), "Stop control hidden");
      await journey.verifyReturn();
      progress("waiting-for-home");
      await play("停止。");
      await until(() =>
        run(
          "!voice && !stream && !context && !opening && !display && !micRef.active && audioRef.state==='closed'",
        ),
      );
      await run(`
        window.late=document.createElement("canvas").captureStream(1);
        delayedGrant.resolve(late);
        true
      `);
      await until(() =>
        run(
          "!late.active && !video.srcObject && !voice && !display && !opening",
        ),
      );
      await wait(250);
      await journey.verifyReturn();
      assert.equal(attempted, 1);
      assert.equal(calls, expectedCalls);
      assert.equal(completed, before);
      assert.equal(returns, 1);
      assert.equal(stops, 1);
      assert.equal(failure, "unknown");
      progress("late-capture-rejected");
      return;
    }
    const answer = await ask(phrase);
    assert.equal(returns, 1, "Named app return count");
    assert.equal(attempted, 1, "Named app input count");
    assert.match(
      answer,
      /(?:青岛|青島|Qingdao)[\s\S]*?(?:苏州|蘇州|Suzhou)/iu,
      "Wrong city order",
    );
    if (across) {
      stage = "after-return";
      await ask("切换到第一个标签页。");
      assert.equal(switches, 1);
      await journey.verify(await run('media("frame")'));
      assert.ok(
        await run(
          "display===displayRef && display.active && stream===micRef && context===audioRef",
        ),
      );
    } else {
      stage = "named-select";
      await ask("切换到应用文本编辑然后全选当前文档内容。");
      assert.equal(switches, 2);
    }
    assert.equal(attempted, 2);
    assert.equal(calls, expectedCalls);
    await play("停止。");
    await until(() => run("!voice && !stream && !context && !display"));
    assert.equal(stops, 1);
    if (across)
      assert.ok(
        await run(
          "!micRef.active && !displayRef.active && audioRef.state==='closed'",
        ),
      );
    return;
  }
  if (withEditor) {
    stage = "editor";
    journey = await require("./editor-journey").editorJourney(
      nativeScreen,
      roundTrip,
      transfer,
    );
    browser = await require("./voice-browser").browserFixture(true);
    if (transfer) await browser.addFields(!divertInput);
    await paintBrowser();
    if (cancelInput) {
      const panel = () =>
        BrowserWindow.getAllWindows().find(
          (w) =>
            w.isVisible() && w.webContents.getURL().endsWith("review.html"),
        );
      await Promise.race([
        ask(journey.prompt).then(() => {
          throw Error("Task ended before input review");
        }),
        until(() => reviewing() && panel(), 1200),
      ]);
      const { language, translate } = require("../app/i18n");
      const locale = language(
        app.getPreferredSystemLanguages()[0] || app.getLocale(),
      );
      const details = await panel().webContents.executeJavaScript(
        '["details","note","allow"].map(id => document.getElementById(id).innerText)',
      );
      assert.deepEqual(details, [
        "青岛",
        translate(locale, "Field and selection checked. Esc cancels."),
        translate(locale, "Allow once"),
      ]);
      // The review panel can cover the pointer. The fixture checks the
      // browser immediately before the proposal and again after dismissal.
      progress("review-verified");
      await play("停止。");
      await until(() => run("!voice && !stream && !context && !display"));
      assert.ok(!reviewing() && !panel());
      assert.equal(stops, 1);
      assert.equal(calls, expectedCalls);
      assert.equal(written, 0);
      await browser.checkFields();
      progress("review-cancelled");
      return;
    }
    if (divertInput) {
      await assert.rejects(ask(journey.prompt), /target changed/);
      assert.equal(proposals, 1);
      assert.equal(written, 0);
      assert.equal(calls, expectedCalls);
      await browser.checkFields("", true);
      progress("diversion-blocked");
      return;
    }
    const answer = await ask(journey.prompt);
    if (transfer) {
      assert.equal(proposals, 1);
      assert.equal(written, 1);
    }
    await journey.verify(answer, browser);
    assert.equal(calls, expectedCalls);
    assert.equal(attempted, transfer ? 5 : roundTrip ? 4 : 3);
    progress("cities-and-selection-verified");
    await play("停止。");
    await until(() => run("!voice && !stream && !context && !display"));
    assert.equal(stops, 1);
    return;
  }
  if (cross) {
    browser = await require("./voice-browser").browserFixture(
      tabs,
      windows,
      nativeScreen,
    );
    stage = windows ? "windows" : tabs ? "tabs" : "scroll";
    if (live) {
      await paintBrowser();
      const answer = await ask(
        windows
          ? "请切换到当前应用的下一个窗口然后告诉我城市名。"
          : tabs
            ? "请用快捷键切换到浏览器的第二个标签页然后告诉我城市名。"
            : "请往下滚动一页，然后告诉我第二页的花名。",
      );
      assert.match(
        answer,
        windows ? /杭州|Hangzhou/i : tabs ? /苏州|蘇州|Suzhou/i : /海棠/,
      );
      assert.equal(calls, 2);
    } else await ask("向下滚动。");
    assert.ok(scrolled);
    if ((windows || tabs) && replay) {
      stage = "previous";
      await ask(tabs ? "上一个标签页。" : "上一个窗口。");
      stage = "next";
      await ask(tabs ? "下一个标签页。" : "下一个窗口。");
      if (tabs) {
        stage = "first-tab";
        await ask("切换到第一个标签页。");
        stage = "second-tab";
        await ask("切换到第二个标签页。");
      }
      assert.equal(attempted, tabs ? 5 : 3);
      assert.equal(calls, 2);
      progress("local-roundtrip");
      if (nativeScreen) {
        stage = "point";
        await checkMute();
        assert.equal(calls, 2);
        assert.equal(attempted, 3);
      }
    }
    stage = "launch";
  }
  await ask(prompt);
  if (cross) {
    await browser.verifyBackground();
    if (live) {
      stage = "follow";
      if (!nativeScreen) await run('paintState("Mac desktop")');
      await wait(300);
      const answer = await ask("刚才我让你打开了哪个应用？");
      assert.match(answer, /计算器|計算機|計算器|calculator/i);
      console.log(
        "Confirmed follow-up from history without the previous image.",
      );
    }
  }
  if (windows && replay) {
    stage = "focus";
    await browser.foreground();
    assert.equal(front(), false);
    await run('sky.send("command","switch to app SkydiveKit Missing 84762")');
    await until(() => run('$("answer").textContent.includes("没有找到")'));
    assert.equal(front(), false);
    await browser.before(null, true);
    assert.equal(calculator(), opened);
    const message = await ask("切换到应用计算器。");
    assert.match(message, /已切到/);
    await until(front);
    assert.equal(calculator(), opened);
    assert.equal(calls, expectedCalls);
    progress("named-focus");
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
  console.log(
    "Voice bar stopped.",
    blocks,
    "PCM blocks,",
    calls,
    replay ? "replayed responses." : "API calls.",
  );
}
function setup(nativeScreen, beforeSpeech) {
  const canvas = document.createElement("canvas");
  canvas.width = 800;
  canvas.height = 480;
  const c = canvas.getContext("2d");
  window.drawPage = async (frame) => {
    if (!(frame.width > 0 && frame.height > 0))
      throw Error("Missing test window dimensions");
    const bytes = Uint8Array.from(atob(frame.data), (s) => s.charCodeAt(0));
    const image = await createImageBitmap(
      new Blob([bytes], { type: "image/png" }),
    );
    canvas.width = frame.monitorWidth;
    canvas.height = frame.monitorHeight;
    c.fillStyle = "#efece8";
    c.fillRect(0, 0, canvas.width, canvas.height);
    c.drawImage(image, frame.x, frame.y, frame.width, frame.height);
    image.close();
  };
  window.paintState = (label) => {
    canvas.width = 800;
    canvas.height = 480;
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
  window.paintCircle = (color) => {
    c.fillStyle = "white";
    c.fillRect(0, 0, 800, 480);
    c.beginPath();
    c.arc(400, 240, 140, 0, 2 * Math.PI);
    c.fillStyle = color;
    c.fill();
  };
  if (beforeSpeech) paintCircle("#0044ff");
  else paintState("Mac desktop");
  if (!nativeScreen) {
    window.testStream = canvas.captureStream(24);
    navigator.mediaDevices.getDisplayMedia = async () => testStream;
  }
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
    // Change the display by wall time, independent of the sampling code.
    if (window.compareMode === "before")
      setTimeout(() => paintCircle("#00ff00"), 900);
    else if (window.compareMode) {
      setTimeout(() => paintCircle("#ff8000"), 1300);
      if (window.compareMode === "transient")
        setTimeout(() => paintCircle("#0044ff"), 1900);
    }
  };
}
app
  .whenReady()
  .then(runCheck)
  .finally(async () => {
    progress("closing");
    try {
      closeCalculator();
    } finally {
      try {
        await browser?.close();
      } finally {
        await journey?.close();
      }
    }
    progress("closed");
  })
  .then(
    () => finish(0),
    (err) => {
      console.error(err.message);
      if (failure === "unknown") failure = failureClass(err.message);
      progress("failed-" + err.name);
      finish(1);
    },
  );
function closeCalculator() {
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
}
function finish(code) {
  if (managed) {
    fs.writeFileSync(
      path.join(dir, "result"),
      code === 0
        ? "pass"
        : stage +
            " " +
            failure +
            " after " +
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
