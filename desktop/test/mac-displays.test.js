const test = require("node:test");
const assert = require("node:assert/strict");
const { displayTarget, chooseDisplay } = require("../app/mac-displays");
const { validate } = require("../app/commands");

test("only a complete local switch phrase selects a screen", () => {
  for (const [text, target] of [
    ["请切换到第二个屏幕。", 2],
    ["切换到第 2 块显示器", 2],
    ["切回主屏", 1],
    ["切换到副屏幕", "secondary"],
    ["切換到下一個螢幕", "next"],
    ["切到上一个显示器", "previous"],
    ["Switch to monitor 3!", 3],
    ["switch back to the primary display", 1],
    ["switch to the next screen", "next"],
  ])
    assert.equal(displayTarget(text), target, text);
  for (const text of [
    "不要切到副屏",
    "副屏",
    "下一个窗口",
    "切换到应用计算器",
    "切换到第二个标签页",
    "切换到下一块屏幕然后点击",
    "把屏幕截图发给我",
    "Switch to screen 0",
    "Don't switch to the next screen",
    "switch to screen 2 and click",
  ])
    assert.equal(displayTarget(text), undefined, text);
  assert.equal(displayTarget("切回主屏", "de"), undefined);
  assert.throws(
    () => validate([{ action: "display", text: "2" }], true),
    /Unsupported action/,
  );
});

test("primary is first, other monitors follow position, unavailable and ambiguous targets stay put", () => {
  const d = (id, x, y) => ({ id, bounds: { x, y } });
  const a = d(6, 0, 0),
    b = d(12, -2000, 10),
    c = d(5, -2000, -1000);
  const displays = [b, a, c];
  assert.deepEqual(chooseDisplay(displays, 6, 6, 2), {
    display: c,
    number: 2,
    same: false,
  });
  assert.deepEqual(chooseDisplay([c, b, a], 6, 12, "next"), {
    display: a,
    number: 1,
    same: false,
  });
  assert.equal(chooseDisplay(displays, 6, 6, "previous").display, b);
  assert.equal(chooseDisplay([b, a], 6, 12, "secondary").same, true);
  assert.equal(chooseDisplay(displays, 6, 6, "secondary"), undefined);
  assert.equal(chooseDisplay(displays, 6, 6, 4), undefined);
  assert.equal(chooseDisplay([a], 6, 6, "next"), undefined);
  assert.equal(chooseDisplay([a], 6, 12, 1), undefined);
  assert.equal(chooseDisplay([b], 6, 12, 1), undefined);
  assert.equal(chooseDisplay([a, a], 6, 6, 1), undefined);
  assert.deepEqual(displays, [b, a, c]);
});

test("spoken display selection is local, respects review and ignores completion after interruption", async (t) => {
  const { DeepSeek } = require("../app/vercel");
  const { setImmediate: tick } = require("node:timers/promises");
  let reviewing = false,
    pending;
  const answers = [],
    targets = [];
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
      switchDisplay(target) {
        targets.push(target);
        return pending?.promise ?? "switched";
      },
      done(value) {
        answers.push(value);
      },
    },
    assert.fail,
  );
  t.after(() => client.close());
  client.speech.recognize = async () => "切换到第二个屏幕";
  const speak = async () => {
    for (let i = 0; i < 32; i++)
      client.audio(Buffer.alloc(640, i < 10 ? 10 : 0));
    await tick();
  };
  await speak();
  reviewing = true;
  await speak();
  reviewing = false;
  pending = Promise.withResolvers();
  await speak();
  client.interrupt();
  pending.resolve("late");
  await tick();
  assert.deepEqual(targets, [2, 2]);
  assert.deepEqual(answers, ["switched", "Listening…"]);
  assert.deepEqual(client.history, []);
});

test("a pinned display requires the same identity, scale and layout even after reordering", () => {
  const { originalDisplay } = require("../app/mac-displays");
  const display = {
    id: 22,
    scaleFactor: 2,
    bounds: { x: -1200, y: 0, width: 1200, height: 900 },
  };
  const other = { ...display, id: 5 };
  assert.equal(
    originalDisplay([other, display], structuredClone(display)),
    display,
  );
  for (const list of [
    [],
    [other],
    [display, display],
    [{ ...display, scaleFactor: 1 }],
    [{ ...display, bounds: { ...display.bounds, x: 0 } }],
  ])
    assert.equal(originalDisplay(list, display), undefined);
  assert.equal(originalDisplay([display], null), undefined);
});
