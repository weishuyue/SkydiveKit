// Native driver verification, confined to a newly created document.
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const driver = require("../app/native");
const { openEditor } = require("./editor-fixture");
async function run() {
  const capture = process.argv.includes("--capture");
  const before = capture ? "文档城市 · 青岛" : "SkydiveKit · 测试文档",
    after = "北京 · 海棠";
  const editor = await openEditor(before, capture);
  let expected = before;
  try {
    const first = capture && (await editor.capture());
    await editor.verify(before, "unselected");
    driver.press("primary+a");
    await wait(250);
    await editor.verify(before, "selected");
    if (capture) {
      assert.ok(!first.equals(await editor.capture()));
      assert.ok(editor.matches());
      console.log(
        "Verified two distinct window captures and the selected text in the disposable document.",
      );
      return;
    }
    driver.type(after);
    await wait(400);
    await editor.verify(after);
    expected = after;
    driver.press("primary+s");
    await wait(600);
    assert.ok(editor.matches(Buffer.from(after)), "Saved file did not match.");
    console.log(
      "Verified TextEdit selection, Chinese replacement and disk readback.",
    );
  } finally {
    await editor.close(expected);
  }
}
run().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
