const test = require("node:test");
const assert = require("node:assert/strict");
const { dictation } = require("../app/mac-dictation");
const { DeepSeek } = require("../app/vercel");
const { needsReview } = require("../app/controls/guard");
function setup(t, overrides = {}) {
  class Mac extends DeepSeek {
    static macWindows = true;
  }
  const events = [];
  const client = new Mac(
    "",
    {
      language: "zh-Hans",
      voiceFrames: true,
      cancel() {},
      status() {},
      arm() {},
      prepareAction() {
        events.push("prepare");
      },
      frame: assert.fail,
      observe: assert.fail,
      pinWindow: assert.fail,
      returnWindow: assert.fail,
      switchDisplay: assert.fail,
      focusRunning: assert.fail,
      focusWindow: assert.fail,
      point: assert.fail,
      act(steps, local) {
        assert.equal(local, false);
        assert.ok(needsReview(steps[0]));
        events.push(steps);
      },
      done(message) {
        events.push(message);
      },
      error(e) {
        events.push(["error", e]);
      },
      ...overrides,
    },
    assert.fail,
  );
  t.after(() => client.close());
  return { client, events };
}
test("only explicit Chinese literal prefixes match and the payload keeps case and punctuation", () => {
  for (const text of [
    "不要听写青岛",
    "怎么听写这几个字",
    "请在文档中输入内容",
    "输入框在哪里",
    "别原样输入",
    "请先选择输入以下文字",
  ])
    assert.equal(dictation(text), undefined);
  assert.equal(dictation("听写青岛", "en"), undefined);
  for (const prefix of [
    "请听写",
    "原样输入：",
    "輸入以下文字，",
    "請聽寫 ",
    "输入以下文字: ",
  ])
    assert.equal(dictation(prefix + "你好,  Mac🌷!").text, "你好,  Mac🌷!");
});
test("dictated actions, comparisons and stop phrases stay local, literal and out of history", async (t) => {
  for (const voice of [false, true]) {
    const { client, events } = setup(t);
    for (const text of [
      "切换到第二个标签页",
      "打开计算器然后点击发送",
      "切回原来的窗口",
      "屏幕有什么变化",
      "停止",
      "A  B!",
      "请指出静音按钮",
    ]) {
      const input = "听写" + text;
      if (voice) {
        client.speech.recognize = async () => input;
        await client.ask(null, "clip");
      } else await client.ask(input);
      assert.deepEqual(events.splice(0, 2), [
        "prepare",
        [{ action: "type", text }],
      ]);
      assert.match(events.shift(), /核对/);
      assert.deepEqual(client.history, []);
    }
  }
});
test("invalid local input cannot launch an app, type or fall back to remote inference", async (t) => {
  const { client, events } = setup(t);
  for (const text of [
    "听写",
    "听写。",
    "听写第一行\n第二行",
    "原样输入a\tb",
    "听写a\u202eb",
    "输入以下文字" + "x".repeat(5001),
  ]) {
    await client.ask("切换到应用文本编辑然后" + text);
    assert.match(events.shift(), /^请/);
    assert.deepEqual(events, []);
  }
});
test("dictation after local switching checks the same fresh frame before input", async (t) => {
  for (const stale of [true, false]) {
    let checks = 0;
    const { client, events } = setup(t, {
      focusRunning(name) {
        events.push(name);
        return { verify: () => ++checks === 1 || !stale };
      },
      frame() {
        events.push("frame");
        return "local";
      },
      observe(image, share) {
        events.push([image, share]);
      },
    });
    await client.ask("切换到应用文本编辑然后听写切回原来的窗口");
    assert.deepEqual(events.splice(0, 4), [
      "文本编辑",
      "prepare",
      "frame",
      ["local", false],
    ]);
    assert.equal(checks, 2);
    if (stale) assert.match(events.shift(), /暂停/);
    else
      assert.deepEqual(events.shift(), [
        { action: "type", text: "切回原来的窗口" },
      ]);
  }
});
test("interrupting before review cancels the old text, and declining does not end voice", async (t) => {
  const gate = Promise.withResolvers();
  const { client, events } = setup(t, { prepareAction: () => gate.promise });
  const first = client.ask("听写旧文字");
  client.interrupt();
  gate.resolve();
  await first;
  assert.deepEqual(events, []);
  const act = client.act;
  client.act = () => {
    throw Object.assign(Error("Action cancelled"), {
      code: "ACTION_CANCELLED",
    });
  };
  await client.ask("听写第二句话");
  assert.match(events.shift(), /取消/);
  client.act = act;
  await client.ask("听写第三句话");
  assert.deepEqual(events.shift(), [{ action: "type", text: "第三句话" }]);
});
