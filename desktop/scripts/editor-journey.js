// A single voice turn with two independent sources of evidence. Only a
// disposable tab, a verified TextEdit document and selection are involved.
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { Guard } = require("../app/controls/guard");
const { openEditor } = require("./editor-fixture");

const documentText = "文档城市 · 青岛";
const initialSteps = [
  { action: "press", text: "primary+2" },
  { action: "open", text: "textedit" },
  { action: "press", text: "primary+a" },
];

async function editorJourney(
  nativeScreen = false,
  roundTrip = false,
  transfer = false,
) {
  const steps = roundTrip
    ? [
        ...initialSteps,
        { action: "return_window" },
        { action: "press", text: "primary+1" },
      ]
    : initialSteps;
  if (transfer) steps.push({ action: "type", text: "青岛" });
  const editor = await openEditor(documentText, true);
  let index = 0,
    display;
  if (nativeScreen) {
    try {
      display = await require("./editor-screen").editorScreen(
        editor,
        documentText,
      );
    } catch (e) {
      await editor.close();
      throw e;
    }
  }
  return {
    prompt: transfer
      ? "请切换到第二个标签页记住城市名，再打开文本编辑全选文档并记住城市名，然后切回原来的窗口，切换到第一个标签页，把文档里的城市名输入当前文本框，最后依次告诉我两个城市名。"
      : roundTrip
        ? "请切换到第二个标签页记住城市名，再打开文本编辑全选文档并记住城市名，然后切回原来的窗口，切换到第一个标签页，最后依次告诉我两个城市名和第一页的花名。"
        : "请先用快捷键切换到浏览器的第二个标签页记住城市名，再打开文本编辑应用，用快捷键全选文档内容，最后依次告诉我两个城市名。每次只执行一步。",
    async checkCapture(url, browser) {
      assert.ok(display);
      if (index < 2 || index >= 4) await browser.checkCapture(url);
      else await display.check(url, index === 3);
    },
    async restore(execute, browser, paintBrowser) {
      assert.ok(roundTrip && index === 3);
      await editor.verify(documentText, "selected");
      assert.ok(editor.matches());
      const result = await execute();
      assert.ok(result?.verify, "Missing original window");
      await browser.before(null, true);
      await paintBrowser();
      index++;
      return result;
    },
    async act(actions, local, execute, browser, paintBrowser, run) {
      assert.ok(!local && index < steps.length);
      // Compare the operation the Mac driver will receive, without
      // rejecting irrelevant optional JSON keys or case variations.
      assert.equal(actions.length, 1, "Unexpected editor batch");
      const [action] = actions;
      assert.equal(
        action.action,
        steps[index].action,
        "Unexpected editor " + action.action,
      );
      assert.ok(
        action.x == null && action.y == null,
        "Unexpected editor coordinates",
      );
      assert.equal(
        action.text.toLowerCase().trim(),
        steps[index].text,
        "Unexpected editor shortcut",
      );
      if (transfer && index === 5) {
        assert.equal(action.text, "青岛");
        await browser.checkFields();
      } else if (index < 2 || index === 4)
        await browser.before(null, index !== 0);
      else await editor.verify(documentText, "unselected");
      if (display) {
        // No Guard hook or extra wait before production captures the next frame.
        const result = await execute(actions, local);
        assert.match(
          result,
          /screen changed/i,
          "No visible change after editor action",
        );
        if (index === 5) await browser.checkFields("青岛");
        else if (index === 0 || index === 4) await browser.after(index === 4);
        else {
          await browser.verifyBackground();
          await editor.verify(
            documentText,
            index === 1 ? "unselected" : "selected",
          );
        }
        index++;
        return result;
      }
      // The isolated video stream is only refreshed from a verified source.
      // Let the production post-action check see the new frame, too.
      const after = Guard.prototype.after;
      Guard.prototype.after = async function (...args) {
        if (index === 5) {
          await browser.checkFields("青岛");
          await paintBrowser();
        } else if (index === 0 || index === 4) {
          await browser.after(index === 4);
          await paintBrowser();
        } else {
          if (index === 1) await wait(175);
          await browser.verifyBackground();
          await editor.verify(
            documentText,
            index === 1 ? "unselected" : "selected",
          );
          const png = await editor.capture();
          await run(
            "drawPage(" +
              JSON.stringify({
                data: png.toString("base64"),
                x: 0,
                y: 0,
                width: png.readUInt32BE(16),
                height: png.readUInt32BE(20),
                monitorWidth: png.readUInt32BE(16),
                monitorHeight: png.readUInt32BE(20),
              }) +
              ")",
          );
          await wait(260);
        }
        const feedback = await after.apply(this, args);
        if (index === 1 || index === 2) {
          const img = require("electron").nativeImage.createFromDataURL(
            this.observation.frame,
          );
          assert.ok(img.getSize().height > 140);
          const pixels = img.toBitmap();
          let dark = 0,
            light = 0;
          for (let i = 0; i < pixels.length; i += 4) {
            if (pixels[i] < 90) dark++;
            if (pixels[i] > 190) light++;
          }
          assert.ok(dark > 500 && light > 500, "Blank TextEdit capture");
        }
        return feedback;
      };
      try {
        const result = await execute(actions, local);
        assert.match(result, /screen changed/i);
        index++;
        return result;
      } finally {
        Guard.prototype.after = after;
      }
    },
    answer: roundTrip ? "苏州，青岛，山茶" : "苏州，青岛",
    observation() {
      if (index === 1) return "苏州";
      if (roundTrip) return index === 3 ? "青岛" : "";
    },
    replay() {
      return steps[index];
    },
    async verify(answer, browser) {
      assert.equal(index, steps.length, "Task ended before all actions");
      if (transfer) await browser.checkFields("青岛");
      else if (roundTrip) {
        await browser.before();
        assert.match(
          answer,
          /(?:青岛|青島|Qingdao)[\s\S]*?(?:山茶|camellia)/iu,
          "First tab flower missing",
        );
      } else await editor.verify(documentText, "selected");
      assert.ok(editor.matches(), "Editor file changed");
      assert.ok(/苏州|蘇州|Suzhou/iu.test(answer), "Browser city missing");
      assert.ok(/青岛|青島|Qingdao/iu.test(answer), "Editor city missing");
      assert.match(
        answer,
        /(?:苏州|蘇州|Suzhou)[\s\S]*?(?:青岛|青島|Qingdao)/iu,
        "Wrong city order",
      );
    },
    async close() {
      try {
        await display?.restore();
      } finally {
        await editor.close();
      }
    },
  };
}
module.exports = { editorJourney };
