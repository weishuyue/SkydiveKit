const test = require("node:test");
const assert = require("node:assert/strict");
const { LocalCommands, validate } = require("../app/commands");
const { DeepSeek } = require("../app/vercel");
const { needsReview } = require("../app/controls/guard");

test("Mac window cycling only matches complete local commands and resets scroll context", () => {
  const shortcuts = new LocalCommands();
  for (const [phrase, text] of [
    ["下一个窗口", "primary+grave"],
    ["请切换到下一个窗口。", "primary+grave"],
    ["上一个窗口", "primary+shift+grave"],
    ["換到上一個視窗", "primary+shift+grave"],
    ["switch to the next window", "primary+grave"],
    ["previous window", "primary+shift+grave"],
  ]) {
    shortcuts.completed({ action: "scroll", dy: 600 });
    assert.deepEqual(shortcuts.match(phrase, "zh-Hans", true), {
      action: "press",
      text,
    });
    assert.equal(shortcuts.match("再滚动一点", "zh-Hans", true), undefined);
    assert.equal(shortcuts.match(phrase, "zh-Hans", false), undefined);
  }
  for (const phrase of [
    "不要切换到下一个窗口",
    "切换到下一个窗口然后点击",
    "上一窗口的标题",
    "关闭下一个窗口",
    "next window and type",
    "don't switch to the next window",
  ])
    assert.equal(shortcuts.match(phrase, "zh-Hans", true), undefined);
  assert.equal(shortcuts.match("下一个窗口", "fr", true), undefined);
});

test("only two explicit Mac window shortcuts pass validation, always alone", () => {
  class Mac extends DeepSeek {
    static macWindows = true;
  }
  const client = new Mac("", {});
  const request = (text) => client.normalizeSteps([{ action: "press", text }]);
  for (const chord of [
    "command + backtick",
    "cmd+grave",
    "primary+backquote",
    "meta+\x60",
    "primary+shift+grave",
  ]) {
    const steps = request(chord);
    const [step] = validate(steps, true);
    assert.equal(
      step.text,
      chord.includes("shift") ? "primary+shift+grave" : "primary+grave",
    );
    assert.equal(needsReview(step), process.platform !== "darwin");
    assert.throws(() => validate(steps), /Unsupported shortcut/);
    assert.throws(
      () => validate([...steps, { action: "click" }], true),
      /separately/,
    );
    assert.throws(
      () => validate([{ action: "type", text: "x" }, ...steps], true),
      /separately/,
    );
  }
  for (const chord of [
    "grave",
    "ctrl+grave",
    "primary+alt+grave",
    "primary+grave+x",
    "cmd+grave then click",
    "backtick",
  ])
    assert.throws(() => validate(request(chord), true), /Unsupported shortcut/);
  for (const text of [
    "primary+tab",
    "primary+w",
    "shift+grave",
    "primary+shift+grave+x",
  ])
    assert.ok(needsReview({ action: "press", text }));
  assert.deepEqual(
    client.normalizeSteps([{ action: "type", text: "cmd+grave" }]),
    [{ action: "type", text: "cmd+grave" }],
  );
});
