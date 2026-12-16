const test = require("node:test");
const assert = require("node:assert/strict");
const { DeepSeek } = require("../app/vercel");
const { requestsReturn } = require("../app/mac-return");

const prompt = "打开文本编辑然后切回原来的窗口再全选";
const open = { action: "open", text: "textedit" },
  back = { action: "return_window" },
  select = { action: "press", text: "primary+a" };
function setup(t, script, overrides = {}) {
  const events = [],
    requests = [];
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
      frame() {
        return "screen-" + requests.length;
      },
      pinWindow() {
        events.push("pin");
        return true;
      },
      returnWindow() {
        events.push("return");
        return {
          verify() {
            events.push("verify");
            return true;
          },
        };
      },
      act(steps) {
        events.push(steps[0].text);
      },
      error(message) {
        events.push("error " + message);
      },
      done(message) {
        events.push(message);
      },
      ...overrides,
    },
    async (_, opts) => {
      const body = JSON.parse(opts.body);
      requests.push(body);
      const step = script.shift();
      const message = step
        ? {
            role: "assistant",
            tool_calls: [
              {
                id: "id-" + requests.length,
                function: {
                  name: "desktop",
                  arguments: JSON.stringify({ steps: [step] }),
                },
              },
            ],
          }
        : { role: "assistant", content: "完成" };
      return Response.json({ choices: [{ message }] });
    },
  );
  t.after(() => client.close());
  return { client, events, requests };
}
test("only explicit user requests enable a turn-local return", () => {
  for (const input of [
    prompt,
    "最后回到原来的窗口。",
    "请分别记住城市名然后切回原来的窗口",
    "再切回最初的視窗",
    "Then switch back to the original window.",
  ])
    assert.ok(requestsReturn(input));
  for (const input of [
    "回到上一个标签页",
    "不要切回原来的窗口",
    "打开文本编辑",
    "do not return to the original window",
    "if I return to the original window",
  ])
    assert.ok(!requestsReturn(input));
});
test("only the return tool asks for an explicit observation on every action", (t) => {
  const { client } = setup(t, []);
  const { parameters } = client.windowTrip(prompt).tool;
  assert.deepEqual(parameters.required, ["observed", "steps"]);
  assert.equal(parameters.properties.observed.maxLength, 96);
  assert.match(parameters.properties.observed.description, /Use "" if none/);
  assert.deepEqual(client.actionTool("打开文本编辑").parameters.required, [
    "steps",
  ]);
});
test("the original window is reverified before a fresh model frame and the next input", async (t) => {
  const { client, events, requests } = setup(t, [open, back, select]);
  client.speech.recognize = async () => prompt;
  await client.ask(null, "speech");
  assert.deepEqual(events, [
    "pin",
    "textedit",
    "return",
    "verify",
    "verify",
    "verify",
    "primary+a",
    "完成",
  ]);
  assert.equal(requests.length, 4);
  for (const [i, request] of requests.entries()) {
    const { steps } = request.tools[0].function.parameters.properties;
    assert.equal(steps.maxItems, 1);
    assert.match(request.messages[0].content, /exactly one action per call/);
    assert.doesNotMatch(request.messages[0].content, /Batch predictable/);
    assert.match(request.messages[0].content, /press primary\+a directly/);
    assert.ok(steps.items.properties.action.enum.includes("return_window"));
    assert.deepEqual(
      request.messages.flatMap((m) =>
        Array.isArray(m.content)
          ? m.content.filter((p) => p.image_url).map((p) => p.image_url.url)
          : [],
      ),
      ["screen-" + i],
    );
  }
  await client.ask("打开计算器");
  assert.match(requests.at(-1).messages[0].content, /Batch predictable/);
  assert.ok(
    !requests
      .at(-1)
      .tools[0].function.parameters.properties.steps.items.properties.action.enum.includes(
        "return_window",
      ),
  );
});
test("a missing anchor, failed verification, early finish or invented argument cannot release a shortcut", async (t) => {
  for (const fail of [
    "pin",
    "verify",
    "after",
    "before",
    "skipped",
    "argument",
    "repeat",
    "first",
  ]) {
    let checks = 0;
    const { client, events } = setup(
      t,
      fail === "first"
        ? [back]
        : fail === "skipped"
          ? [open]
          : [
              open,
              fail === "argument" ? { ...back, pid: 123 } : back,
              ...(fail === "repeat" ? [back] : []),
              select,
            ],
      {
        pinWindow() {
          return fail !== "pin";
        },
        returnWindow() {
          events.push("return");
          return {
            verify() {
              return ++checks !== { verify: 1, after: 2, before: 3 }[fail];
            },
          };
        },
      },
    );
    await client.ask(prompt);
    assert.match(events.at(-1), /已暂停/, fail);
    assert.equal(events.includes("primary+a"), false);
    assert.ok(events.filter((e) => e === "return").length <= 1);
    if (["first", "pin", "argument", "skipped"].includes(fail))
      assert.ok(!events.includes("return"));
  }
});
test("an unsolicited model request cannot access an earlier turn's window", async (t) => {
  const { client, events } = setup(t, [open, back, null, back]);
  await client.ask(prompt);
  await client.ask("继续");
  assert.deepEqual(events.slice(-2), ["完成", "error Unsupported action"]);
  assert.equal(events.filter((e) => e === "return").length, 1);
});
test("interruption while returning ignores the late window and never sends another frame", async (t) => {
  const { client, events, requests } = setup(t, [open, back, select], {
    returnWindow() {
      client.interrupt();
      return { verify: assert.fail };
    },
  });
  await client.ask(prompt);
  assert.deepEqual(events, ["pin", "textedit"]);
  assert.equal(requests.length, 2);
});

test("a local app or title switch anchors before activation and permits an immediate return", async (t) => {
  for (const [prefix, target] of [
    ["切换到应用文本编辑", "文本编辑"],
    ["切换到标题包含临时报告的窗口", "临时报告"],
  ]) {
    const focus = (name) => {
      assert.equal(name, target);
      events.push("switch");
      return { verify: () => true };
    };
    const { client, events, requests } = setup(t, [back, select], {
      switchDisplay: assert.fail,
      focusRunning: focus,
      focusWindow: focus,
      pinWindow(beforeSwitch) {
        assert.equal(beforeSwitch, true);
        events.push("early pin");
        return true;
      },
      frame() {
        events.push("frame");
        return "image";
      },
    });
    client.speech.recognize = async () =>
      prefix + "然后记住城市名再切回原来的窗口然后全选";
    await client.ask(null, "clip");
    assert.deepEqual(events, [
      "early pin",
      "switch",
      "frame",
      "return",
      "verify",
      "frame",
      "verify",
      "verify",
      "primary+a",
      "frame",
      "完成",
    ]);
    assert.equal(
      requests[0].messages.at(-1).content[0].text,
      "记住城市名再切回原来的窗口然后全选",
    );
    assert.match(
      requests[0].messages.at(-1).content[1].text,
      /pinned before switching/,
    );
    assert.doesNotMatch(
      JSON.stringify(requests[1].messages),
      /pinned before switching/,
    );
    assert.equal(requests.length, 3);
  }
});
test("a failed or interrupted early pin cannot activate another app", async (t) => {
  for (const cancel of [false, true]) {
    const { client, events, requests } = setup(t, [], {
      switchDisplay: assert.fail,
      focusRunning: assert.fail,
      frame: assert.fail,
      pinWindow() {
        if (cancel) client.interrupt();
        return cancel;
      },
    });
    await client.ask("切换到应用文本编辑然后读出文档再切回原来的窗口");
    assert.equal(requests.length, 0);
    if (cancel) assert.deepEqual(events, []);
    else assert.match(events[0], /暂停/);
  }
});
test("a failed local destination cannot be returned from or sent to the model", async (t) => {
  const { client, events, requests } = setup(t, [back], {
    switchDisplay: assert.fail,
    focusRunning: () => ({ verify: () => false }),
    frame: assert.fail,
  });
  await client.ask("切换到应用文本编辑然后读出文档再切回原来的窗口");
  assert.equal(requests.length, 0);
  assert.equal(events.length, 2);
  assert.equal(events[0], "pin");
  assert.match(events[1], /暂停/);
});

test("a spoken cross-display return pins before the display changes, without exposing a display selector", async (t) => {
  const { client, events, requests } = setup(t, [back, select], {
    switchDisplay(n, more) {
      assert.equal(n, 2);
      assert.ok(more);
      events.push("switch");
      return { ready: true };
    },
    focusRunning(name) {
      assert.equal(name, "文本编辑");
      events.push("focus");
      return { verify: () => true };
    },
  });
  client.speech.recognize = async () =>
    "切换到第二个屏幕然后切换到应用文本编辑然后记住城市名再切回原来的窗口然后全选";
  await client.ask(null, "clip");
  assert.deepEqual(events.slice(0, 4), ["pin", "switch", "focus", "return"]);
  assert.ok(events.includes("primary+a"));
  const params =
    requests[0].tools[0].function.parameters.properties.steps.items.properties;
  assert.ok(params.action.enum.includes("return_window"));
  assert.ok(!params.action.enum.includes("display"));
  assert.ok(!JSON.stringify(requests).includes("第二个屏幕"));
});
test("an interrupted cross-screen plan never activates another application or returns", async (t) => {
  const { client, events, requests } = setup(t, [back], {
    switchDisplay() {
      client.interrupt();
      return { ready: true };
    },
    focusRunning: assert.fail,
    returnWindow: assert.fail,
    frame: assert.fail,
  });
  await client.ask(
    "切换到第二个屏幕然后切换到应用文本编辑然后记住城市名再切回原来的窗口",
  );
  assert.deepEqual(events, ["pin"]);
  assert.equal(requests.length, 0);
});
