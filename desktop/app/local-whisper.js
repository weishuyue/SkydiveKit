const { spawn } = require("node:child_process");
const { existsSync, readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createInterface } = require("node:readline");
const { whisperLanguage } = require("./languages");

function python(env = process.env) {
  return (
    env.SKYDIVEKIT_VOICE_PYTHON ||
    [
      join(__dirname, "../../.local/voice-env/bin/python"),
      "/opt/anaconda3/bin/python3",
    ].find(existsSync)
  );
}

function startWorker() {
  const executable = python();
  if (!executable)
    throw Error("Configure SKYDIVEKIT_VOICE_PYTHON for local speech.");
  const env = Object.fromEntries(
    [
      "HOME",
      "TMPDIR",
      "PATH",
      "LANG",
      "HF_HOME",
      "HF_HUB_CACHE",
      "SKYDIVEKIT_WHISPER_MODEL",
    ]
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  );
  const code = readFileSync(join(__dirname, "whisper-worker.py"), "utf8");
  const child = spawn(executable, ["-I", "-u", "-c", code], {
    env,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map();
  let seq = 0,
    stopped = false;
  function close() {
    if (stopped) return;
    stopped = true;
    for (const finish of pending.values()) finish();
    lines.close();
    child.stdin.destroy();
    if (child.exitCode === null && !child.signalCode) child.kill();
  }
  child.once("error", close);
  child.once("exit", close);
  child.stdin.on("error", close);
  lines.on("line", (line) => {
    try {
      const data = JSON.parse(line);
      if (data.error) return close();
      pending.get(data.id)?.(data);
    } catch {
      close();
    }
  });
  function wait(id, signal) {
    return new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      if (stopped || pending.size >= 3)
        return reject(Error("Local speech unavailable."));
      const abort = () => finish();
      const timer = setTimeout(close, 30000);
      function finish(data) {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        pending.delete(id);
        if (data) resolve(data);
        else
          reject(
            signal?.reason ??
              Error("Check faster-whisper and the locally cached model."),
          );
      }
      signal?.addEventListener("abort", abort, { once: true });
      pending.set(id, finish);
    });
  }
  const ready = wait(0).then((data) => {
    if (!data.ready) throw Error("Local speech did not start.");
  });
  async function recognize(wav, signal, lang) {
    await ready;
    signal.throwIfAborted();
    const language = whisperLanguage(lang);
    if (!language || stopped) throw Error("Local speech unavailable.");
    const id = ++seq;
    const reply = wait(id, signal);
    child.stdin.write(
      JSON.stringify({ id, language, audio: wav.split(",")[1] }) + "\n",
    );
    const { text } = await reply;
    return /^(?:\[.*\]|\(.*\)|♪.*|you|thank you|thanks for watching)[.!?。]*$/i.test(
      text,
    )
      ? ""
      : text
          .trim()
          .replace(/[.!?。]+$/u, "")
          .trim();
  }
  return { ready, recognize, close };
}
module.exports = { python, startWorker };
