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
    "切换到应用文本编辑",
    "不要切换到应用文本编辑然后全选",
    "switch to app Notes, if it is open",
    "切换到应用文本编辑，如果方便",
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
test("an exact running app and a task do not require a display prefix", async (t) => {
  for (const [input, name] of [
    ["切换到应用文本编辑然后全选", "文本编辑"],
    ["切回應用程式文字編輯，然後全選。", "文字編輯"],
    ["Switch to app Example Studio, then select all", "Example Studio"],
  ]) {
    for (const voice of [false, true]) {
      const { client, seen } = setup(t);
      client.speech.recognize = async () => input;
      if (voice) await client.ask(null, "clip");
      else await client.ask(input);
      assert.deepEqual(seen.slice(0, 2), [
        ["app", name, true],
        ["act", [{ action: "press", text: "primary+a" }], true],
      ]);
      assert.equal(seen[2][0], "done");
      assert.equal(seen.length, 3);
    }
  }
});
test("the current display never leaks an app name or sends an earlier view", async (t) => {
  const { client, seen } = setup(t);
  await client.ask("切换到应用示例工作室然后告诉我城市名");
  assert.deepEqual(seen, [
    ["app", "示例工作室", true],
    ["frame"],
    [
      "request",
      [
        { type: "text", text: "告诉我城市名" },
        { type: "image_url", image_url: { url: "image" } },
      ],
    ],
    ["done", "青岛"],
  ]);
  const missing = setup(t, {
    focusRunning: () => ({ message: "missing" }),
    frame: assert.fail,
    act: assert.fail,
  });
  await missing.client.ask("切换到应用示例工作室然后全选");
  assert.deepEqual(missing.seen, [["done", "missing"]]);
});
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
test("window title commands accept explicit instructions with an optional display and task", () => {
  assert.deepEqual(displayPlan("切换到标题包含城市计划杭州的窗口。"), {
    title: "城市计划杭州",
    task: undefined,
  });
  assert.deepEqual(
    displayPlan("切換到副螢幕，切回標題為文件的視窗，然後全選"),
    { display: "secondary", title: "文件", task: "全選" },
  );
  assert.deepEqual(
    displayPlan("switch to the window titled Lake View then select all"),
    { title: "Lake View", task: "select all" },
  );
  for (const text of [
    "不要切换到标题包含城市计划的窗口",
    "切换到下一个窗口",
    "please explain how to switch to window titled private",
  ])
    assert.equal(displayPlan(text), undefined);
  assert.ok(displayPlan("切换到标题包含的窗口").invalid);
  assert.ok(displayPlan("切换到标题包含城市计划").invalid);
});
test("a spoken window command runs locally and checks the destination immediately before selection", async (t) => {
  for (const loseFocus of [true, false]) {
    let checks = 0;
    const { client, seen } = setup(t, {
      focusWindow(title) {
        assert.equal(title, "城市计划杭州");
        return { verify: () => ++checks === 1 || !loseFocus };
      },
    });
    client.speech.recognize = async () =>
      "切换到标题包含城市计划杭州的窗口然后全选当前文档内容。";
    await client.ask(null, "clip");
    assert.equal(checks, 2);
    assert.deepEqual(
      seen.map((v) => v[0]),
      loseFocus ? ["done"] : ["act", "done"],
    );
    if (!loseFocus)
      assert.deepEqual(seen[0], [
        "act",
        [{ action: "press", text: "primary+a" }],
        true,
      ]);
  }
});
test("no window search text reaches the model, even when resolution fails", async (t) => {
  for (const success of [true, false]) {
    const { client, seen } = setup(t, {
      focusWindow(title) {
        assert.equal(title, "文档甲");
        return success ? { verify: () => true } : { message: "ambiguous" };
      },
    });
    await client.ask(
      "切换到主屏然后切换到标题包含文档甲的窗口然后告诉我城市名。",
    );
    assert.equal(JSON.stringify(seen).includes("文档甲"), false);
    assert.deepEqual(
      seen.map((v) => v[0]),
      success ? ["screen", "frame", "request", "done"] : ["screen", "done"],
    );
  }
  const { client, seen } = setup(t);
  await client.ask("切换到标题包含的窗口然后全选");
  assert.deepEqual(
    seen.map((v) => v[0]),
    ["done"],
  );
});
