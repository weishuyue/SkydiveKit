// Real macOS scroll. Verify that our AppKit target is key and the top
// window at the pointer before each event. No screen capture or API calls.
const { app, screen, systemPreferences } = require("electron");
const assert = require("node:assert/strict");
const { spawn, execFileSync } = require("node:child_process");
const { once } = require("node:events");
const { createInterface } = require("node:readline");
const { setTimeout: wait } = require("node:timers/promises");
const fs = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { DeepSeek } = require("../app/vercel");
const speech = require("./synthetic-speech");
const driver = require("../app/native");
const dir =
  process.env.SKYDIVEKIT_CHECK_TMP ||
  fs.mkdtempSync(join(tmpdir(), "sky-voice-"));
app.setPath("userData", dir);
app.on("window-all-closed", () => {});
async function run() {
  assert.equal(process.platform, "darwin");
  assert.ok(
    systemPreferences.isTrustedAccessibilityClient(false),
    "Accessibility required",
  );
  const pcm = Buffer.concat([
    speech(16000, "向下滚动。", "Tingting"),
    Buffer.alloc(16000),
  ]);
  const follow = Buffer.concat([
    speech(16000, "再滚动一点。", "Tingting"),
    Buffer.alloc(16000),
  ]);
  const bin = join(dir, "window");
  const env = {
    PATH: "/usr/bin:/bin",
    HOME: process.env.HOME,
    TMPDIR: tmpdir(),
  };
  execFileSync("swiftc", [join(__dirname, "scroll-window.swift"), "-o", bin], {
    env,
  });
  const target = spawn(bin, [], { env, stdio: ["pipe", "pipe", "ignore"] });
  target.stdin.on("error", () => {});
  const exit = once(target, "exit");
  const lines = createInterface({ input: target.stdout })[
    Symbol.asyncIterator
  ]();
  async function read() {
    target.stdin.write("report\n");
    const { value } = await lines.next();
    return JSON.parse(value);
  }
  async function checkFront() {
    for (let i = 0; i < 24; i++) {
      const state = await read();
      if (state.front) return state;
      await wait(75);
    }
    throw Error("Target covered or lost focus");
  }
  const access = require("../app/controls/platform").platformAccess();
  const { Guard } = require("../app/controls/guard");
  const guard = new Guard({
    access,
    bounds: () => screen.getPrimaryDisplay().bounds,
    checkWindow: () => true,
    read: () => assert.fail("Window identity required for this test"),
    approve: assert.fail,
  });
  const checkOldStep = () =>
    guard.before({ action: "scroll", dy: 600 }, async () => {});
  const user = screen.getCursorScreenPoint();
  const { width, height } = screen.getPrimaryDisplay().bounds;
  const center = { x: Math.round(width / 2), y: Math.round(height / 2) };
  let result,
    count = 0;
  const client = new DeepSeek(
    "",
    {
      language: "zh-Hans",
      status() {},
      arm() {},
      cancel() {},
      frame() {
        throw Error("Local command unexpectedly requested a screenshot");
      },
      done(text) {
        result.resolve(text);
      },
      error(message) {
        result.reject(Error(message));
      },
      async act(steps, local) {
        assert.ok(local);
        assert.deepEqual(steps, [
          { action: "scroll", dy: count === 1 ? 200 : 600 },
        ]);
        await checkFront();
        assert.deepEqual(screen.getCursorScreenPoint(), center);
        driver.scroll(steps[0].dy, center);
        count++;
      },
    },
    async () => {
      throw Error("No network expected");
    },
  );
  try {
    await client.voiceReady();
    assert.deepEqual(screen.getCursorScreenPoint(), user);
    driver.move(center);
    for (const name of ["A", "A follow-up", "B"]) {
      const audio = name === "A follow-up" ? follow : pcm;
      if (name === "B") target.stdin.write("next\n");
      await wait(500);
      const before = await checkFront();
      if (name === "A") {
        await guard.observe("A");
        await checkOldStep();
      } else if (name === "B") {
        await assert.rejects(checkOldStep(), /target changed/);
        console.log("Stale scroll from A blocked before dispatch to B.");
        guard.reset();
      }
      result = Promise.withResolvers();
      const start = performance.now();
      const play = async () => {
        for (let i = 0; i + 640 <= audio.length; i += 640) {
          client.audio(audio.subarray(i, i + 640));
          await wait(20);
        }
      };
      await Promise.race([
        Promise.all([play(), result.promise]),
        wait(15000, null, { ref: false }).then(() => {
          throw Error("ASR timeout");
        }),
      ]);
      await wait(450);
      const after = await read();
      console.log(
        name,
        "window scroll positions",
        after.scroll,
        "ms",
        Math.round(performance.now() - start),
      );
      assert.deepEqual(before.scroll.slice(0, -1), after.scroll.slice(0, -1));
      if (audio === pcm) assert.equal(before.scroll.at(-1), 0);
      else assert.ok(before.scroll.at(-1) > 0);
      assert.ok(after.scroll.at(-1) > before.scroll.at(-1));
    }
    assert.equal(count, 3);
  } finally {
    const now = screen.getCursorScreenPoint();
    if (now.x === center.x && now.y === center.y) driver.move(user);
    client.close();
    access.close();
    target.stdin.end();
    await exit;
  }
}
app
  .whenReady()
  .then(run)
  .then(
    () => app.exit(0),
    (e) => {
      console.error(e.message);
      app.exit(1);
    },
  );
