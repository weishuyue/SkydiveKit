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
