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
