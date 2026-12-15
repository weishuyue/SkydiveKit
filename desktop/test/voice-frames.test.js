const test = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { DeepSeek } = require("../app/vercel");

function setup(t) {
  const calls = [],
    answers = [],
    actions = [],
    errors = [],
    frames = [];
  const state = { start: "first", end: "last" };
  const client = new DeepSeek(
    "",
    {
      language: "zh-Hans",
      voiceFrames: true,
      cancel() {},
      arm() {},
      status() {},
      frame(background) {
        frames.push(!!background);
        return background ? state.start : state.end;
      },
      act(steps) {
        actions.push(...steps);
      },
      error(text) {
        errors.push(text);
      },
      done(text) {
        answers.push(text);
      },
    },
    async (url, init) => {
      calls.push(JSON.parse(init.body));
      return Response.json({
        choices: [{ message: state.reply ?? { content: "绿色" } }],
      });
    },
  );
  t.after(() => client.close());
  async function start() {
    for (let i = 0; i < 5; i++) client.audio(Buffer.alloc(640, 10));
    await tick();
  }
  async function finish(text = "刚才屏幕有什么变化") {
    client.speech.recognize = async () => text;
    for (let i = 0; i < 22; i++) client.audio(Buffer.alloc(640));
    await tick();
  }
  return {
    calls,
    answers,
    actions,
    errors,
    frames,
    state,
    client,
    start,
    finish,
  };
}
const images = (body) =>
  body.messages.flatMap((m) =>
    Array.isArray(m.content)
      ? m.content
          .filter((p) => p.type === "image_url")
          .map((p) => p.image_url.url)
      : [],
  );

test("a spoken comparison receives two ordered frames once with no tools or retained images", async (t) => {
  const { client, calls, answers, frames, start, finish, state } = setup(t);
  await start();
  assert.deepEqual(frames, [true]);
  assert.equal(calls.length, 0);
  await finish();
  assert.deepEqual(answers, ["绿色"]);
  assert.deepEqual(images(calls[0]), ["first", "last"]);
  assert.equal(calls[0].tools, undefined);
  assert.ok(!JSON.stringify(client.history).includes("image_url"));
  state.end = "next";
  await start();
  await finish("现在是什么颜色");
  assert.deepEqual(images(calls[1]), ["next"]);
  assert.equal(calls[1].tools.length, 1);
  await client.ask("what changed?");
  assert.deepEqual(images(calls[2]), ["next"]);
});

test("identical, missing and interrupted previews cannot leak or become a stale comparison", async (t) => {
  const { client, calls, answers, start, finish, state } = setup(t);
  state.start = "last";
  await start();
  await finish();
  assert.match(answers[0], /没有明显变化/);
  const slow = Promise.withResolvers();
  state.start = slow.promise;
  await start();
  client.interrupt();
  state.start = "";
  await start();
  slow.resolve("old");
  await tick();
  await finish();
  assert.match(answers[1], /再试/);
  assert.equal(calls.length, 0);
  state.start = "new";
  await start();
  await finish();
  assert.deepEqual(images(calls[0]), ["new", "last"]);
});

test("a comparison cannot deploy a model action even if returned unsolicited", async (t) => {
  const { start, finish, state, actions, errors } = setup(t);
  state.reply = {
    tool_calls: [
      {
        id: "id",
        type: "function",
        function: {
          name: "desktop",
          arguments: '{"steps":[{"action":"scroll","dy":200}]}',
        },
      },
    ],
  };
  await start();
  await finish("What changed on screen?");
  assert.equal(actions.length, 0);
  assert.match(errors[0], /Unsupported tool/);
});

test("local commands discard their preview, speech during review captures nothing", async (t) => {
  const { client, calls, actions, frames, start, finish } = setup(t);
  await start();
  await finish("向下滚动");
  assert.equal(actions.length, 1);
  assert.equal(client.speechPreview, null);
  client.reviewing = () => true;
  await start();
  await finish();
  assert.equal(calls.length, 0);
  assert.deepEqual(frames, [true]);
});
