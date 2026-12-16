const test = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { DeepSeek } = require("../app/vercel");

function setup(t, recallBeforeSpeech = false) {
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
      recallBeforeSpeech,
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

test("a transient change survives identical endpoints in temporal order", async (t) => {
  const { client, state, calls, start, finish } = setup(t);
  state.start = state.end = "blue";
  await start();
  for (const view of ["blue", "orange", "orange", "green", "blue"]) {
    state.start = view;
    for (let i = 0; i < 12; i++) client.audio(Buffer.alloc(640, 10));
    await tick();
  }
  assert.equal(calls.length, 0);
  await finish("刚才屏幕上闪过什么");
  assert.deepEqual(images(calls[0]), ["blue", "orange", "green", "blue"]);
  assert.ok(!calls[0].tools);
  assert.equal(client.speechPreview, null);
});

const { VoiceFrames } = require("../app/voice-frames");

test("thumbnail sampling ignores small flicker, caps memory and preserves endpoints", async () => {
  const pixels = (level) => Buffer.alloc(16 * 4, level);
  const signatures = {
    start: pixels(0),
    flicker: pixels(0),
    flash: pixels(120),
    end: pixels(0),
  };
  signatures.flicker.fill(255, 0, 4);
  const timeline = new VoiceFrames(
    () => "start",
    (url) => signatures[url],
  );
  await tick();
  timeline.add("flicker");
  assert.equal(timeline.frames.length, 1);
  timeline.add("flash");
  timeline.add("end");
  timeline.stop();
  assert.deepEqual(timeline.comparison("start"), ["start", "flash", "start"]);
  const busy = new VoiceFrames(() => "0");
  await tick();
  for (let i = 1; i < 120; i++) {
    busy.add(String(i));
    assert.ok(busy.frames.length <= 4);
  }
  busy.stop();
  const sequence = busy.comparison("120");
  assert.equal(sequence[0], "0");
  assert.equal(sequence.at(-1), "120");
  assert.deepEqual(
    sequence.map(Number),
    sequence.map(Number).sort((a, b) => a - b),
  );
});

test("one read at a time, late samples and oversized images cannot enter a comparison", async () => {
  const slow = Promise.withResolvers();
  let reads = 0;
  const timeline = new VoiceFrames(() =>
    ++reads === 1 ? "first" : slow.promise,
  );
  await tick();
  for (let i = 0; i < 60; i++) {
    timeline.tick();
    await tick();
  }
  assert.equal(reads, 2);
  timeline.stop();
  slow.resolve("stale");
  await tick();
  assert.deepEqual(timeline.comparison("last"), ["first", "last"]);
  assert.equal(timeline.comparison("x".repeat(3000001)), null);
  const large = new VoiceFrames(() => "a".repeat(2200000));
  await tick();
  large.add("b".repeat(2200000));
  large.stop();
  const result = large.comparison("c".repeat(2200000));
  assert.deepEqual(
    result.map((x) => x[0]),
    ["a", "c"],
  );
});

test("ordinary spoken tasks send no intermediate screenshots", async (t) => {
  const { client, state, calls, start, finish } = setup(t);
  await start();
  state.start = "private";
  for (let i = 0; i < 14; i++) client.audio(Buffer.alloc(640, 10));
  await tick();
  await finish("请告诉我当前窗口的标题");
  assert.deepEqual(images(calls[0]), ["last"]);
  assert.ok(!JSON.stringify(calls[0]).includes("private"));
});

const { RecentFrames, earlierFrames } = require("../app/voice-frames");

test("opt-in recent samples expire on the local clock and keep the most recent four changes", async () => {
  let now = 0,
    current = "first";
  const recent = new RecentFrames(
    () => current,
    undefined,
    () => now,
  );
  for (const color of ["first", "red", "blue", "yellow", "green", "yellow"]) {
    current = color;
    await recent.capture();
    now += 240;
  }
  assert.deepEqual(recent.take(), ["blue", "yellow", "green", "yellow"]);
  assert.deepEqual(recent.take(), []);
  current = "still";
  await recent.capture();
  now += 2600;
  await recent.capture();
  now += 800;
  current = "updated";
  await recent.capture();
  now += 2200;
  assert.deepEqual(recent.take(), ["updated"]);
  for (const c of ["a", "b", "c"]) {
    current = c.repeat(2100000);
    await recent.capture();
  }
  assert.deepEqual(
    recent.take().map((url) => url[0]),
    ["b", "c"],
  );
  const labels = earlierFrames(["first", "last"], true).filter(
    (p) => p.type === "text",
  );
  assert.ok(labels.every((p) => /before speech/i.test(p.text)));
});

test("idle sampling uses PCM cadence, ignores late captures and recovers from a missing frame", async () => {
  const late = Promise.withResolvers();
  let n = 0;
  const recent = new RecentFrames(() =>
    ++n === 1 ? late.promise : n === 2 ? "" : "new",
  );
  const feed = async (count) => {
    for (let i = 0; i < count; i++) recent.tick();
    await tick();
  };
  await feed(11);
  assert.equal(n, 0);
  await feed(48);
  assert.equal(n, 1);
  assert.deepEqual(recent.take(), []);
  late.resolve("old");
  await tick();
  await feed(12);
  await feed(12);
  assert.deepEqual(recent.take(), ["new"]);
});

async function silentView({ client, state }, ...views) {
  for (const view of views) {
    state.start = view;
    for (let i = 0; i < 12; i++) client.audio(Buffer.alloc(640));
    await tick();
  }
}
const question = "我开口前屏幕有什么变化请按顺序说出三个颜色";
test("pre-speech comparisons are opt-in, spoken and limited to the idle interval", async (t) => {
  const disabled = setup(t);
  await silentView(disabled, "old", "private");
  assert.deepEqual(disabled.frames, []);
  await disabled.start();
  await disabled.finish(question);
  assert.equal(disabled.calls.length, 0);
  assert.match(disabled.answers[0], /偏好设置/);
  const s = setup(t, true);
  await silentView(s, "blue", "orange", "blue");
  assert.equal(s.calls.length, 0);
  s.state.start = "during";
  s.state.end = "current";
  await s.start();
  await s.finish(question);
  assert.equal(s.calls.length, 1);
  assert.deepEqual(images(s.calls[0]), ["blue", "orange", "blue"]);
  assert.equal(s.calls[0].tools, undefined);
  assert.match(JSON.stringify(s.calls[0]), /Last sample before speech/);
  assert.ok(!JSON.stringify(s.client.history).includes("image_url"));
  assert.deepEqual(s.actions, []);
  await s.start();
  await s.finish(question);
  assert.equal(s.calls.length, 1);
  assert.match(s.answers[1], /再试/);
});
test("an ordinary question, local shortcut, review and Stop never share idle samples", async (t) => {
  const s = setup(t, true);
  for (const text of [
    "请指出计算器按钮",
    "现在看到什么",
    "刚才屏幕有什么变化",
    "向下滚动",
  ]) {
    await silentView(s, "private-a", "private-b");
    s.state.start = "first";
    await s.start();
    await s.finish(text);
    assert.ok(!JSON.stringify(s.calls).includes("private"));
  }
  assert.deepEqual(s.calls.map(images), [
    ["last"],
    ["last"],
    ["first", "last"],
  ]);
  const n = s.frames.length;
  s.client.reviewing = () => true;
  await silentView(s, "review");
  await s.start();
  await s.finish(question);
  assert.equal(s.frames.length, n);
  s.client.reviewing = () => false;
  await silentView(s, "discard");
  s.client.interrupt();
  assert.equal(s.client.recent.frames.length, 0);
  await silentView(s, "discard again");
  s.client.close();
  assert.equal(s.client.recent.frames.length, 0);
  await silentView(s, "closed");
  assert.equal(s.client.recent.frames.length, 0);
  assert.equal(s.calls.length, 3);
});
test("only an explicit before-speech question selects the earlier interval", (t) => {
  const { client } = setup(t, true);
  for (const text of [
    "我开口前屏幕上闪过什么？",
    "我说话之前画面有什么变化",
    "我開口前螢幕有什麼變化",
    "What changed before I spoke?",
    "What flashed on my screen just before I started speaking?",
  ])
    assert.ok(client.asksBeforeSpeech(text), text);
  for (const text of [
    "刚才屏幕上闪过什么",
    "不要告诉我开口前屏幕有什么变化",
    "我开口前屏幕不要显示什么变化",
    "请在文档中输入我开口前屏幕有什么变化",
    "What changed on screen?",
  ])
    assert.ok(!client.asksBeforeSpeech(text), text);
});
