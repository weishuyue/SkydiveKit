const { existsSync } = require("node:fs");
const { homedir } = require("node:os");
const { join } = require("node:path");
const { speechWorker } = require("./speech-worker");

function runtime(language, env = process.env, home = homedir()) {
  if (
    !["zh", "zh-Hans"].includes(language) ||
    env.OPENSKY_WHISPER_PORT ||
    env.SKYDIVEKIT_WHISPER_MODEL ||
    env.SKYDIVEKIT_ASR === "whisper"
  )
    return;
  const dir = join(home, ".dsh", "local-plugins", "skydivekit-asr-v1");
  if (
    [
      "env/bin/python",
      "encoder.int8.onnx",
      "joiner.int8.onnx",
      "decoder.onnx",
      "commands.txt",
      "tokens.txt",
    ].every((file) => existsSync(join(dir, file)))
  )
    return dir;
}

function startStreaming(dir) {
  const worker = speechWorker(
    join(dir, "env/bin/python"),
    "streaming-asr.py",
    [dir],
    "Check the local X-ASR installation.",
  );
  let seq = 0;
  return {
    ready: worker.ready,
    close: worker.close,
    begin() {
      const id = ++seq;
      worker.send({ op: "begin", id });
      let blocks = [];
      function flush() {
        if (!blocks.length) return;
        worker.send({
          op: "audio",
          id,
          pcm: Buffer.concat(blocks).toString("base64"),
        });
        blocks = [];
      }
      return {
        push(data) {
          blocks.push(data);
          if (blocks.length === 8) flush();
        },
        cancel() {
          blocks = [];
          worker.send({ op: "cancel", id });
        },
        async finish(signal) {
          signal.throwIfAborted();
          flush();
          const reply = worker.wait(id, signal);
          worker.send({ op: "finish", id });
          return (await reply).text;
        },
      };
    },
  };
}
module.exports = { runtime, startStreaming };
