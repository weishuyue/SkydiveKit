const test = require("node:test");
const assert = require("node:assert/strict");
const { DeepSeek } = require("../app/vercel");
const {
  defaults,
  availableKey,
  readKey,
  saveConfig,
} = require("../app/providers");

test("DeepSeek secrets are isolated and never used for another gateway", () => {
  const env = { DEEPSEEK_API_KEY: "fixture" };
  assert.equal(availableKey({}, env), "deepseek");
  assert.equal(readKey("deepseek", {}, {}, env), "fixture");
  assert.equal(readKey("custom", {}, {}, env), "");
  assert.throws(() =>
    saveConfig({}, { provider: "deepseek", model: "other" }, {}),
  );
});

test("DeepSeek sends only the latest screen and follows a desktop tool reply", async () => {
  const actions = [];
  let answer,
    calls = 0;
  const client = new DeepSeek(
    "fixture",
    {
      model: defaults.deepseek,
      preferences: "",
      arm() {},
      status() {},
      cancel() {},
      frame: () => "data:image/jpeg;base64," + (calls ? "YmI=" : "YWE="),
      act: (steps) => actions.push(...steps),
      done: (text) => {
        answer = text;
      },
      error: assert.fail,
    },
    async (url, init) => {
      assert.equal(url, "https://api.deepseek.com/chat/completions");
      assert.equal(init.redirect, "error");
      assert.equal(init.headers.Authorization, "Bearer fixture");
      const data = JSON.parse(init.body);
      assert.equal(data.model, "deepseek-flash");
      assert.equal(data.thinking.type, "disabled");
      assert.ok(data.stream);
      assert.equal(data.tools[0].function.name, "desktop");
      assert.equal(init.body.split("data:image").length, 2);
      if (calls++) {
        assert.ok(!init.body.includes("YWE="));
        assert.equal(data.messages.at(-2).tool_call_id, "step");
        return Response.json({ choices: [{ message: { content: "完成" } }] });
      }
      return Response.json({
        choices: [
          {
            finish_reason: "tool_calls",
            message: {
              tool_calls: [
                {
                  type: "function",
                  id: "step",
                  function: {
                    name: "desktop",
                    arguments: '{"steps":[{"action":"scroll","dy":200}]}',
                  },
                },
              ],
            },
          },
        ],
      });
    },
  );
  await client.ask("向下翻一点");
  assert.deepEqual(actions, [{ action: "scroll", dy: 200 }]);
  assert.equal(answer, "完成");
});

test("DeepSeek keeps a 300 ms clause pause inside one speech request", () => {
  const client = new DeepSeek("", { cancel() {}, status() {} });
  const voice = Buffer.alloc(640, 63),
    silence = Buffer.alloc(640);
  let submitted = 0;
  client.speech.recognize = async () => "test";
  client.speech.submit = () => submitted++;
  const feed = (pcm, n) => {
    for (let i = 0; i < n; i++) client.audio(pcm);
  };
  feed(voice, 30);
  feed(silence, 15);
  assert.equal(submitted, 0);
  const partial = client.speech.pending.controller;
  feed(voice, 24);
  assert.equal(partial.signal.aborted, true);
  feed(silence, 22);
  assert.equal(submitted, 1);
  client.close();
});

test("voice during a review cancels it and cannot approve or dispatch a replacement", async () => {
  let reviewing = true,
    stops = 0,
    actions = 0,
    frames = 0;
  const client = new DeepSeek(
    "",
    {
      language: "zh-Hans",
      arm() {},
      status() {},
      done() {},
      error: assert.fail,
      reviewing: () => reviewing,
      cancel() {
        reviewing = false;
      },
      endVoice() {
        stops++;
      },
      act() {
        actions++;
      },
      frame() {
        frames++;
      },
    },
    async () => {
      throw Error("No network expected");
    },
  );
  const say = async (text) => {
    client.speech.recognize = async () => text;
    for (let i = 0; i < 36; i++)
      client.audio(Buffer.alloc(640, i < 12 ? 64 : 0));
    await new Promise((resolve) => setImmediate(resolve));
  };
  await say("向下滚动");
  assert.equal(reviewing, false);
  assert.equal(actions, 0);
  await say("向下滚动");
  assert.equal(actions, 1);
  reviewing = true;
  await say("确认");
  assert.equal(reviewing, false);
  assert.equal(actions, 1);
  assert.equal(stops, 0);
  await say("停止。");
  assert.equal(stops, 1);
  assert.equal(frames, 0);
  assert.equal(client.stopPhrase("不要停止"), false);
  client.close();
});

test("interruption aborts an in-flight model turn before a late desktop action", async () => {
  const pending = Promise.withResolvers();
  const started = Promise.withResolvers();
  let stops = 0;
  const actions = [];
  const client = new DeepSeek(
    "test",
    {
      arm() {},
      status() {},
      cancel() {},
      error: assert.fail,
      done: assert.fail,
      endVoice() {
        stops++;
      },
      frame() {
        return "test";
      },
      act(s) {
        actions.push(s);
      },
    },
    async (_, req) => {
      started.resolve(req.signal);
      return pending.promise;
    },
  );
  const prior = client.ask("first");
  const signal = await started.promise;
  client.speech.recognize = async () => "停止";
  for (let i = 0; i < 4; i++) client.audio(Buffer.alloc(640, 64));
  assert.ok(signal.aborted);
  pending.resolve(
    Response.json({
      choices: [
        {
          message: {
            tool_calls: [
              {
                id: "late",
                type: "function",
                function: {
                  name: "desktop",
                  arguments: '{"steps":[{"action":"click","x":1,"y":1}]}',
                },
              },
            ],
          },
        },
      ],
    }),
  );
  for (let i = 0; i < 22; i++) client.audio(Buffer.alloc(640));
  await prior;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(stops, 1);
  assert.deepEqual(actions, []);
  client.close();
});

test("DeepSeek maps localized application names only inside an open action", () => {
  const { validate } = require("../app/commands");
  const client = new DeepSeek("", {});
  for (const text of ["计算器", "計算機", "計算器"]) {
    assert.deepEqual(
      validate(client.normalizeSteps([{ action: "open", text }])),
      [{ action: "open", text: "calculator" }],
    );
    assert.deepEqual(
      validate(client.normalizeSteps([{ action: "type", text }])),
      [{ action: "type", text }],
    );
  }
  for (const text of [
    "终端",
    "计算器;open",
    "/Applications/Calculator.app",
    "Calculator && Other",
  ]) {
    assert.throws(
      () => validate(client.normalizeSteps([{ action: "open", text }])),
      /Unsupported app/,
    );
  }
  client.close();
});

async function visualPoint(steps, voice = false) {
  const result = { calls: 0, actions: [] };
  const client = new DeepSeek(
    "",
    {
      language: "zh-Hans",
      model: defaults.deepseek,
      arm() {},
      status() {},
      cancel() {},
      frame: () => "data:image/jpeg;base64,YWE=",
      point: async () => false,
      observe: async (_, share) => {
        result.share = share;
        return "untrusted hint";
      },
      act: async (steps) => result.actions.push(...steps),
      error: (message) => (result.error = message),
      done: (text) => (result.text = text),
    },
    async (_, init) => {
      result.calls++;
      result.body = JSON.parse(init.body);
      const message = steps
        ? {
            tool_calls: [
              {
                id: "mark",
                type: "function",
                function: {
                  name: "desktop",
                  arguments: JSON.stringify({ steps }),
                },
              },
            ],
          }
        : { content: "已标记" };
      return Response.json({ choices: [{ message }] });
    },
  );
  const text = "请指出静音按钮。";
  client.speech.transcript = async () => text;
  if (voice) await client.ask(null, "synthetic");
  else await client.ask(text);
  client.close();
  return result;
}

test("DeepSeek voice and typed pointing use a single image and only dispatch a local caption", async () => {
  for (const voice of [false, true]) {
    const result = await visualPoint(
      [{ action: "label", text: "not from the user", x: 370, y: 680, w: 999 }],
      voice,
    );
    assert.equal(result.error, undefined);
    assert.equal(result.text, "Marked");
    assert.equal(result.calls, 1);
    assert.equal(result.share, false);
    assert.equal(result.body.tools.length, 1);
    const steps = result.body.tools[0].function.parameters.properties.steps;
    assert.deepEqual(steps.items.properties.action.enum, ["label"]);
    assert.equal(steps.maxItems, 1);
    assert.deepEqual(
      result.body.messages.at(-1).content.map((c) => c.type),
      ["text", "image_url"],
    );
    assert.deepEqual(result.actions, [
      { action: "label", x: 370, y: 680, text: "静音按钮" },
    ]);
  }
});
test("DeepSeek cannot change a point into input or declare an unrendered mark", async () => {
  const mark = { action: "label", x: 20, y: 60 };
  for (const steps of [
    [{ ...mark, action: "click" }],
    [mark, mark],
    [{ ...mark, x: 1200 }],
    [{ action: "label", y: 90 }],
    [],
  ]) {
    const result = await visualPoint(steps);
    assert.match(result.error, /Unsupported pointing|Invalid position/);
    assert.deepEqual(result.actions, []);
    assert.equal(result.calls, 1);
  }
  const missing = await visualPoint(null);
  assert.deepEqual(missing.actions, []);
  assert.match(missing.text, /未能定位/);
});

test("recent screen sampling requires an explicit DeepSeek-only preference", () => {
  const save = (provider, recallBeforeSpeech) =>
    saveConfig(
      { recallBeforeSpeech: true },
      {
        provider,
        model: defaults[provider],
        preferences: "",
        recallBeforeSpeech,
      },
      {},
      { DEEPSEEK_API_KEY: "fixture", GEMINI_API_KEY: "fixture" },
    );
  for (const v of [false, undefined, "true", 1])
    assert.equal(save("deepseek", v).recallBeforeSpeech, false);
  assert.equal(save("deepseek", true).recallBeforeSpeech, true);
  assert.equal(save("gemini", true).recallBeforeSpeech, false);
});

test("a short requested fact survives a screen switch only inside its tool loop", async () => {
  const actions = [],
    requests = [],
    answers = [];
  const client = new DeepSeek(
    "fixture",
    {
      model: defaults.deepseek,
      arm() {},
      status() {},
      cancel() {},
      frame: () =>
        "data:image/jpeg;base64," + (requests.length ? "YmI=" : "YWE="),
      act: (steps) => actions.push(...steps),
      done: (text) => answers.push(text),
      error: assert.fail,
    },
    async (_, init) => {
      const body = JSON.parse(init.body);
      requests.push(body);
      const message =
        requests.length === 1
          ? {
              role: "assistant",
              tool_calls: [
                {
                  type: "function",
                  id: "read-one",
                  function: {
                    name: "desktop",
                    arguments: JSON.stringify({
                      observed: "  珠海  ",
                      steps: [{ action: "open", text: "textedit" }],
                    }),
                  },
                },
              ],
            }
          : { content: "已完成" };
      return Response.json({ choices: [{ message }] });
    },
  );
  await client.ask("请记住城市名再打开文本编辑。");
  assert.equal(requests.length, 2);
  assert.deepEqual(actions, [{ action: "open", text: "textedit" }]);
  assert.equal(
    requests[0].tools[0].function.parameters.properties.observed.maxLength,
    96,
  );
  const prior = requests[1].messages.find((m) => m.role === "assistant");
  assert.equal(
    JSON.parse(prior.tool_calls[0].function.arguments).observed,
    "珠海",
  );
  assert.ok(!JSON.stringify(requests[1]).includes("YWE="));
  await client.ask("现在是什么应用");
  assert.ok(!JSON.stringify(requests[2]).includes("珠海"));
  assert.deepEqual(answers, ["已完成", "已完成"]);
  client.close();
});

test("invalid or sensitive observation fields are removed before another tool round", () => {
  const client = new DeepSeek("", {});
  for (const observed of [
    "a".repeat(97),
    "first\nsecond",
    "secret: abc",
    "OTP 123456",
    "person@example.com",
    ["x"],
    { action: "type" },
  ]) {
    const parsed = {
      observed,
      steps: [{ action: "open", text: "calculator" }],
    };
    const call = { function: { arguments: JSON.stringify(parsed) } };
    client.retainObservation(call, parsed);
    assert.deepEqual(JSON.parse(call.function.arguments), {
      steps: parsed.steps,
    });
  }
  client.close();
});

test("explicit one-step requests constrain the schema and reject a batch before input", async () => {
  const client = new DeepSeek(
    "",
    {
      model: defaults.deepseek,
      arm() {},
      cancel() {},
      status() {},
      frame: () => "data:image/jpeg;base64,YWE=",
      act: () => {
        throw Error("unexpected dispatch");
      },
      error: (message) => {
        client.failure = message;
      },
    },
    async (_, init) => {
      const schema = JSON.parse(init.body).tools[0].function.parameters;
      assert.equal(schema.properties.steps.maxItems, 1);
      assert.ok(schema.properties.observed);
      const steps = [
        { action: "press", text: "primary+2" },
        { action: "open", text: "textedit" },
      ];
      return Response.json({
        choices: [
          {
            message: {
              role: "assistant",
              tool_calls: [
                {
                  id: "batch",
                  function: {
                    name: "desktop",
                    arguments: JSON.stringify({ steps }),
                  },
                },
              ],
            },
          },
        ],
      });
    },
  );
  for (const text of ["每次只执行一步", "每次执行一步", "one step at a time"]) {
    assert.equal(
      client.actionTool(text).parameters.properties.steps.maxItems,
      1,
    );
  }
  assert.equal(
    client.actionTool("打开日历").parameters.properties.steps.maxItems,
    8,
  );
  await client.ask("先切换标签页再打开应用，每次只执行一步。");
  assert.match(client.failure, /Expected a single action/);
});
