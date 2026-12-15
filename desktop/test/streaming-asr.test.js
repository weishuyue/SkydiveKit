const test = require("node:test");
const assert = require("node:assert/strict");
const { setImmediate: tick } = require("node:timers/promises");
const { DeepSeek } = require("../app/vercel");
const { runtime } = require("../app/streaming-asr");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");

function setup(t) {
  const sessions = [],
    actions = [];
  let stopped = 0,
    frames = 0,
    done = 0;
  const client = new DeepSeek(
    "",
    {
      language: "zh-Hans",
      status() {},
      arm() {},
      cancel() {},
      done() {
        done++;
      },
      act(steps) {
        actions.push(...steps);
      },
      endVoice() {
        stopped++;
      },
      frame() {
        frames++;
        throw Error("Unexpected screenshot");
      },
      error: assert.fail,
    },
    assert.fail,
  );
  t.after(() => client.close());
  client.speech.useStreamingTranscription(
    {
      begin() {
        const reply = Promise.withResolvers();
        const session = {
          blocks: [],
          reply,
          push(data) {
            this.blocks.push(data);
          },
          cancel() {
            this.cancelled = true;
          },
          finish(signal) {
            this.signal = signal;
            return reply.promise;
          },
        };
        sessions.push(session);
        return session;
      },
    },
    22,
  );
  function audio(n, loud = true) {
    for (let i = 0; i < n; i++) client.audio(Buffer.alloc(640, loud ? 10 : 0));
  }
  return {
    sessions,
    actions,
    audio,
    client,
    state: () => ({ frames, stopped, done }),
  };
}

test("stream receives pre-roll once and waits through a Mandarin clause boundary", async (t) => {
  const { sessions, audio, actions, state, client } = setup(t);
  audio(18, false);
  audio(4);
  audio(15, false);
  assert.equal(sessions[0].signal, undefined);
  assert.deepEqual(actions, []);
  assert.equal(client.speech.parts.length, 0);
  audio(6);
  audio(22, false);
  assert.equal(sessions.length, 1);
  const [s] = sessions;
  assert.equal(s.blocks.length, 14 + 15 + 6 + 22);
  assert.equal(s.blocks.filter((b) => b[0]).length, 10);
  assert.deepEqual(state(), { frames: 0, stopped: 0, done: 0 });
  s.reply.resolve("向下滚动");
  await tick();
  assert.deepEqual(actions, [{ action: "scroll", dy: 600 }]);
  assert.deepEqual(state(), { frames: 0, stopped: 0, done: 1 });
});

test("new speech aborts a late transcript and final silence never falls back to sending audio", async (t) => {
  const { sessions, audio, actions, state } = setup(t);
  audio(5);
  audio(22, false);
  audio(4);
  assert.equal(sessions[0].signal.aborted, true);
  sessions[0].reply.resolve("打开计算器");
  audio(22, false);
  sessions[1].reply.resolve("");
  await tick();
  assert.deepEqual(actions, []);
  assert.deepEqual(state(), { frames: 0, stopped: 0, done: 1 });
});

test("interrupt cancels a partial stream, review only accepts an explicit stop", async (t) => {
  const { sessions, audio, client, actions, state } = setup(t);
  audio(8);
  client.interrupt();
  assert.equal(sessions[0].cancelled, true);
  client.reviewing = () => true;
  for (const phrase of ["向下滚动", "不要停止", "停止"]) {
    audio(4);
    audio(22, false);
    sessions.at(-1).reply.resolve(phrase);
    await tick();
  }
  assert.deepEqual(actions, []);
  assert.deepEqual(state(), { frames: 0, stopped: 1, done: 2 });
});

test("stream keeps 30-second limit and close discards an outstanding result", async (t) => {
  const { sessions, audio, client, actions } = setup(t);
  audio(1500);
  assert.equal(sessions[0].blocks.length, 1500);
  client.close();
  assert.ok(sessions[0].signal.aborted);
  sessions[0].reply.resolve("向下滚动");
  await tick();
  assert.deepEqual(actions, []);
});

test("only use an installed streaming runtime for Mandarin without explicit Whisper settings", (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "asr-"));
  t.after(() => fs.rmSync(home, { recursive: true, force: true }));
  const dir = path.join(home, ".dsh/local-plugins/skydivekit-asr-v1");
  fs.mkdirSync(path.join(dir, "env/bin"), { recursive: true });
  assert.equal(runtime("zh-Hans", {}, home), undefined);
  for (const name of [
    "env/bin/python",
    "decoder.onnx",
    "joiner.int8.onnx",
    "encoder.int8.onnx",
    "commands.txt",
    "tokens.txt",
  ])
    fs.writeFileSync(path.join(dir, name), "");
  assert.equal(runtime("zh-Hans", {}, home), dir);
  for (const lang of ["en", "auto", "zh-Hant"])
    assert.equal(runtime(lang, {}, home), undefined);
  for (const env of [
    { OPENSKY_WHISPER_PORT: "9000" },
    { SKYDIVEKIT_WHISPER_MODEL: "base" },
    { SKYDIVEKIT_ASR: "whisper" },
  ])
    assert.equal(runtime("zh", env, home), undefined);
});
