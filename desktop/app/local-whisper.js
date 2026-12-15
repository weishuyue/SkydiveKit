const { speechWorker } = require("./speech-worker");
const { existsSync } = require("node:fs");
const { join } = require("node:path");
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
  const { ready, wait, send, close } = speechWorker(
    executable,
    "whisper-worker.py",
    [],
    "Check faster-whisper and the locally cached model.",
    ["HF_HOME", "HF_HUB_CACHE", "SKYDIVEKIT_WHISPER_MODEL"],
  );
  let seq = 0;
  async function recognize(wav, signal, lang) {
    await ready;
    signal.throwIfAborted();
    const language = whisperLanguage(lang);
    if (!language) throw Error("Local speech unavailable.");
    const id = ++seq;
    const reply = wait(id, signal);
    send({ id, language, audio: wav.split(",")[1] });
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
