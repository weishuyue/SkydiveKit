const test = require("node:test");
const assert = require("node:assert/strict");
const { displayPlan } = require("../app/mac-display-plan");
const { DeepSeek } = require("../app/vercel");
const select = "切换到第二个屏幕然后切换到应用文本编辑再全选当前文档内容";
const read = "切换到第二个屏幕，切换到应用文本编辑，然后告诉我文档里的城市名。";
test("explicit targets are local and only the remaining request is passed on", () => {
  assert.deepEqual(displayPlan(select), {
    display: 2,
    name: "文本编辑",
    task: "全选当前文档内容",
  });
  assert.deepEqual(displayPlan(read), {
    display: 2,
    name: "文本编辑",
    task: "告诉我文档里的城市名。",
  });
  assert.deepEqual(
    displayPlan(
      "Switch to monitor 2, then switch to app TextEdit and then select all",
    ),
    { display: 2, name: "TextEdit", task: "select all" },
  );
  assert.deepEqual(displayPlan("切回主屏，切换到应用计算器"), {
    display: 1,
    name: "计算器",
    task: undefined,
  });
  assert.equal(
    displayPlan("切换到副屏再切换到应用Pages然后别关闭页面，告诉我页码").task,
    "别关闭页面，告诉我页码",
  );
  for (const text of [
    "切换到第二个屏幕",
    "不要" + select,
    "请问怎么" + select,
    "全选",
    "切换到应用文本编辑然后全选",
    "switch to monitor 2 if possible",
  ])
    assert.equal(displayPlan(text), undefined);
  assert.ok(displayPlan("切换到副屏然后切换到应用../X再全选").invalid);
});
function setup(t, options = {}) {
  const seen = [];
  class Mac extends DeepSeek {
    static macWindows = true;
  }
  const client = new Mac(
    "",
    {
      language: "zh-Hans",
      arm() {},
      cancel() {},
      status() {},
      switchDisplay(n, more) {
        seen.push(["screen", n, more]);
        return { ready: true };
      },
      focusRunning(name, more) {
        seen.push(["app", name, more]);
        return { message: "focused", verify: () => true };
      },
      act(steps, local) {
        seen.push(["act", steps, local]);
      },
      done(result) {
        seen.push(["done", result]);
      },
      error(e) {
        seen.push(["error", e]);
      },
      frame() {
        seen.push(["frame"]);
        return "image";
      },
      ...options,
    },
    async (_, opts) => {
      const body = JSON.parse(opts.body);
      seen.push(["request", body.messages.at(-1).content]);
      return Response.json({
        choices: [{ message: options.answer || { content: "青岛" } }],
      });
    },
  );
  t.after(() => client.close());
  return { client, seen };
}
test("spoken and typed plans select in the named window with no model call", async (t) => {
  for (const voice of [true, false]) {
    const { client, seen } = setup(t);
    if (voice) client.speech.recognize = async () => select;
    if (voice) await client.ask(null, "clip");
    else await client.ask(select);
    assert.deepEqual(seen.slice(0, 3), [
      ["screen", 2, true],
      ["app", "文本编辑", true],
      ["act", [{ action: "press", text: "primary+a" }], true],
    ]);
    assert.equal(seen[3][0], "done");
    assert.equal(seen.length, 4);
  }
});
test("read after switching receives a fresh frame and no routing instructions or old speech frames", async (t) => {
  const { client, seen } = setup(t);
  client.speechPreview = {
    stop() {},
    frames: ["old"],
    before: ["older", "old"],
  };
  await client.ask(read);
  assert.deepEqual(seen.slice(2), [
    ["frame"],
    [
      "request",
      [
        { type: "text", text: "告诉我文档里的城市名。" },
        { type: "image_url", image_url: { url: "image" } },
      ],
    ],
    ["done", "青岛"],
  ]);
  assert.equal(client.history[0].content, "告诉我文档里的城市名。");
});
test("missing or ambiguous targets and failed final rechecks never receive input or a model call", async (t) => {
  for (const opts of [
    {
      switchDisplay: () => ({ ready: false, message: "missing" }),
      focusRunning: assert.fail,
    },
    { focusRunning: () => ({ message: "ambiguous" }) },
    { focusRunning: () => ({ verify: () => false }) },
    {
      focusRunning: () => {
        let checks = 0;
        return { verify: () => ++checks === 1 };
      },
    },
  ]) {
    for (const phrase of [select, read]) {
      const { client, seen } = setup(t, opts);
      await client.ask(phrase);
      assert.ok(!seen.some(([k]) => ["error", "request", "act"].includes(k)));
      assert.equal(seen.at(-1)[0], "done");
    }
  }
});
test("an interrupted display change cannot start the app, a late tool cannot type into a different app", async (t) => {
  const barrier = Promise.withResolvers();
  const { client, seen } = setup(t, { switchDisplay: () => barrier.promise });
  const pending = client.ask(select);
  client.interrupt();
  barrier.resolve({ ready: true });
  await pending;
  assert.deepEqual(seen, []);
  let checks = 0;
  const late = setup(t, {
    focusRunning: () => ({ verify: () => ++checks < 3 }),
    answer: {
      tool_calls: [
        {
          id: "tool",
          function: {
            name: "desktop",
            arguments: JSON.stringify({
              steps: [{ action: "press", text: "primary+a" }],
            }),
          },
        },
      ],
    },
  });
  await late.client.ask(read);
  assert.equal(checks, 3);
  assert.equal(
    late.seen.some(([k]) => k === "act"),
    false,
  );
  assert.match(late.seen.at(-1)[1], /暂停/);
});
