// Verify two independent Mac applications during one local voice session.
// Each action is limited to the verified foreground fixture, in order.
const assert = require("node:assert/strict");
const { openEditor } = require("./editor-fixture");
const { editorScreen } = require("./editor-screen");
const { browserFixture } = require("./voice-browser");
const text = "文档城市 · 青岛";

async function displayApps(secondary, titled = false) {
  const editor = await openEditor(text, true, titled);
  let view,
    browser,
    index = 0;
  async function close() {
    try {
      await browser?.close();
    } finally {
      try {
        await view?.restore();
      } finally {
        await editor.close();
      }
    }
  }
  try {
    view = await editorScreen(editor, text, secondary);
    // A single utterance can select immediately after activating TextEdit.
    await view.baseline();
    browser = await browserFixture(true);
    return {
      close,
      async act(steps, local, execute) {
        assert.equal(local, true);
        assert.ok(index === 0 || index === 2);
        assert.deepEqual(steps, [
          { action: "press", text: index === 0 ? "primary+2" : "primary+a" },
        ]);
        if (index === 0) await browser.before();
        else await editor.verify(text, "unselected");
        const result = await execute(steps, local);
        if (index === 0) await browser.after();
        else await editor.verify(text, "selected");
        index++;
        return result;
      },
      async focus(name, execute) {
        assert.equal(name, titled && index === 1 ? "城市会议记录" : "文本编辑");
        if (index === 3) {
          // The negative case requests this same document on the wrong screen.
          await editor.verify(text, "selected");
          const result = await execute(name);
          await editor.verify(text, "selected");
          return result;
        }
        assert.equal(index, 1);
        await browser.before(null, true);
        const result = await execute(name);
        assert.match(result?.message ?? result, /已切到/);
        await browser.verifyBackground();
        await editor.verify(text, "unselected");
        index++;
        return result;
      },
      answer: "青岛，苏州",
      observation: () => "青岛",
      replay: () => (index === 2 ? { action: "return_window" } : null),
      async verifyReturn() {
        assert.equal(index, 2);
        await browser.before(null, true);
        assert.ok(editor.matches());
      },
      async firstTab(steps, local, execute) {
        assert.equal(index, 1);
        assert.equal(local, true);
        assert.deepEqual(steps, [{ action: "press", text: "primary+1" }]);
        await browser.before(null, true);
        const result = await execute(steps, local);
        await browser.after(true);
        await browser.before();
        index = 0;
        return result;
      },
      async returnToBrowser(execute) {
        assert.equal(index, 2);
        await editor.verify(text, "unselected");
        assert.ok(editor.matches());
        const result = await execute();
        assert.ok(result?.verify, "Missing original window");
        await browser.before(null, true);
        index = 1;
        return result;
      },
      async isolatedImage(round) {
        // Only the isolated CDP viewport or the single verified RTF
        // window can become an attachment. The recall question is blind.
        const { nativeImage } = require("electron");
        let img;
        if (round === 0 && index === 1) {
          await browser.before(null, true);
          const { data } = await browser.frame();
          img = nativeImage.createFromBuffer(Buffer.from(data, "base64"));
        } else if (round === 1 && (index === 2 || index === 3)) {
          const phase = index === 2 ? "unselected" : "selected";
          await editor.verify(text, phase);
          img = nativeImage.createFromBuffer(await editor.capture());
          await editor.verify(text, phase);
        } else if (round === 2 && index === 3) {
          img = nativeImage.createFromBitmap(Buffer.alloc(128 * 128 * 4, 255), {
            width: 128,
            height: 128,
          });
        } else throw Error("Unexpected display question");
        assert.ok(!img.isEmpty());
        return "data:image/jpeg;base64," + img.toJPEG(84).toString("base64");
      },
      async verify(frame) {
        if (index <= 1) await browser.checkCapture(frame);
        else await view.check(frame, index === 3);
      },
      async finish(frame) {
        assert.equal(index, 3);
        assert.ok(await browser.matchesCapture(frame, false));
        await browser.verifyBackground();
        await editor.verify(text, "selected");
        assert.ok(editor.matches());
      },
    };
  } catch (e) {
    await close();
    throw e;
  }
}
module.exports = { displayApps };
