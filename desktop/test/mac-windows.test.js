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

test("Mandarin tab requests reuse the browser shortcuts only for complete phrases", () => {
  const shortcuts = new LocalCommands();
  for (const [phrase, chord] of [
    ["上一个标签页", "ctrl+shift+tab"],
    ["請切換到下一個分頁。", "ctrl+tab"],
    ["切换到第二个标签页", "primary+2"],
    ["换到第 3 个标签页", "primary+3"],
    ["第八个标签页", "primary+8"],
    ["最後一個標籤頁", "primary+9"],
    ["最后一个标签页", "primary+9"],
  ]) {
    for (const lang of ["auto", "zh-Hans", "zh-Hant", "zh"]) {
      const step = shortcuts.match(phrase, lang, true);
      assert.deepEqual(step, { action: "press", text: chord });
      assert.equal(needsReview(step), false);
      assert.deepEqual(validate([step]), [step]);
    }
    assert.equal(shortcuts.match(phrase, "zh-Hans", false), undefined);
    assert.equal(shortcuts.match(phrase, "en", true), undefined);
  }
  for (const phrase of [
    "不要切换到第一个标签页",
    "第二个标签页是什么",
    "上一个标签页？",
    "下一个标签页然后点击",
    "打开新标签页",
    "第九个标签页",
    "第9个标签页",
    "第11个标签页",
    "下一页",
    "上一个标签",
    "关闭标签页",
  ])
    assert.equal(shortcuts.match(phrase, "zh-Hans", true), undefined);
});

test("Mandarin select-all is a single local shortcut, never a partial compound request", () => {
  const shortcuts = new LocalCommands();
  for (const phrase of [
    "全选",
    "请全选当前文档内容。",
    "選中全部文字",
    "全選當前文檔內容",
  ]) {
    const step = shortcuts.match(phrase, "zh-Hans", true);
    assert.deepEqual(step, shortcuts.match("select all", "en", true));
    assert.equal(needsReview(step), false);
    assert.equal(shortcuts.match(phrase, "zh-Hans", false), undefined);
    assert.equal(shortcuts.match(phrase, "en", true), undefined);
  }
  for (const phrase of [
    "别全选",
    "全选？",
    "全选然后删除",
    "全选当前",
    "全选文件夹",
    "全选第二个文档",
    "选中全部按钮",
  ])
    assert.equal(shortcuts.match(phrase, "zh-Hans", true), undefined);
});
