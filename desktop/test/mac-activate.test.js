const test = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { focusTarget, activate } = require("../app/mac-activate");
const { DeepSeek } = require("../app/vercel");
const { validate } = require("../app/commands");

test("only an explicit, complete focus request selects a running application", () => {
  for (const [phrase, name] of [
    ["切换到应用计算器。", "计算器"],
    ["切换到软件 Visual Studio Code", "Visual Studio Code"],
    ["請切換到應用程式文字編輯", "文字編輯"],
    ["Switch to the running app Pages.", "Pages"],
    ["切换到应用 C++", "C++"],
    ["切回应用 App 2", "App 2"],
  ])
    assert.equal(focusTarget(phrase), name);
  for (const phrase of [
    "不要切换到应用计算器",
    "切换到应用计算器然后点击",
    "切换到下一个窗口",
    "Switch to app Pages and type",
    "Open Calculator",
    "切换到应用../X",
    "切换到应用-e",
    "切换到应用A;open B",
    "切换到应用$(id)",
    "切换到应用A\nB",
    "切换到应用",
    "切换到应用程序",
  ]) {
    assert.equal(focusTarget(phrase), undefined, phrase);
  }
  assert.throws(
    () => validate([{ action: "focus", text: "Pages" }], true),
    /Unsupported action/,
  );
  assert.throws(
    () => validate([{ action: "open", text: "Unlisted App" }], true),
    /Unsupported app/,
  );
});

test("focus adapter accepts no source code from names, hides failures and respects abort", async () => {
  const controller = new AbortController();
  const secret = "SENSITIVE_TARGET";
  for (const status of [
    "active",
    "ambiguous",
    "missing",
    "changed",
    "__proto__",
    "invalid",
  ]) {
    const reply = await activate(
      secret,
      "zh-Hans",
      controller.signal,
      async (path, args, options) => {
        assert.equal(path, "/usr/bin/osascript");
        assert.equal(args[4], "--");
        assert.equal(args[5], secret);
        assert.ok(!args[3].includes(secret));
        assert.deepEqual(Object.keys(options.env), ["PATH", "HOME"]);
        assert.equal(options.signal, controller.signal);
        return { stdout: status + "\n" };
      },
    );
    assert.equal(reply.includes("已切到"), status === "active");
    assert.ok(!reply.includes(secret));
  }
  const reply = await activate(secret, "en", controller.signal, () => {
    throw Error(secret);
  });
  assert.ok(!reply.includes(secret));
  await assert.rejects(
    activate(secret, "en", controller.signal, async () => {
      controller.abort();
      return { stdout: "active" };
    }),
    { name: "AbortError" },
  );
  await assert.rejects(activate(secret, "en", controller.signal, assert.fail), {
    name: "AbortError",
  });
});

test("named focus stays local and cannot be approved during a pending review", async (t) => {
  const names = [],
    answers = [];
  let reviewing = false;
  const client = new DeepSeek(
    "",
    {
      language: "zh-Hans",
      status() {},
      arm() {},
      cancel() {},
      reviewing: () => reviewing,
      frame: assert.fail,
      act: assert.fail,
      point: assert.fail,
      error: assert.fail,
      focusRunning(name) {
        names.push(name);
        return "done";
      },
      done(value) {
        answers.push(value);
      },
    },
    assert.fail,
  );
  t.after(() => client.close());
  client.speech.recognize = async () => "切换到应用计算器";
  for (const review of [false, true]) {
    reviewing = review;
    for (let i = 0; i < 32; i++)
      client.audio(Buffer.alloc(640, i < 10 ? 10 : 0));
    await tick();
  }
  assert.deepEqual(names, ["计算器"]);
  assert.deepEqual(answers, ["done", "Listening…"]);
  assert.deepEqual(client.history, []);
});

test("only successful activations with an exact local pid can continue a task", async () => {
  const { activateTarget } = require("../app/mac-activate");
  const signal = new AbortController().signal;
  const result = (stdout) =>
    activateTarget("TextEdit", "zh-Hans", signal, async () => ({ stdout }));
  const pid = process.pid + 1;
  const ok = await result("active:" + pid + "\n");
  assert.equal(ok.pid, pid);
  assert.ok(!ok.message.includes(String(pid)));
  for (const value of [
    "active",
    "failed",
    "active:-1",
    "active:0",
    "active:9999999999",
    "active:" + process.pid,
    "active:2\nextra",
  ])
    assert.equal((await result(value)).pid, undefined);
});
