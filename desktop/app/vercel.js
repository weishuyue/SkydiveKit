const ChatCompletions = require("./chat-completions");
const { ready, transcribe } = require("./local-services");
const { normalizeBaseUrl } = require("./gateway-url");

const base = "https://ai-gateway.vercel.sh/v1";
async function gatewayModels(request = fetch) {
  const response = await request(base + "/models", {
    signal: AbortSignal.timeout(8000),
    redirect: "error",
  });
  if (!response.ok) throw Error("Vercel AI Gateway model list unavailable.");
  const { data } = await response.json();
  return data
    .filter(
      (m) =>
        m.type === "language" &&
        m.modalities?.input?.includes("image") &&
        m.modalities?.output?.includes("text") &&
        (m.supported_parameters?.includes("tools") ??
          m.tags?.includes("tool-use")) &&
        !/(?:-|:|\/)batch$/.test(m.id),
    )
    .map(({ id }) => ({ id }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

class WhisperGateway extends ChatCompletions {
  static rate = 16000;

  constructor(...args) {
    super(...args);
    this.speech.useLocalTranscription(
      (audio, signal) => transcribe(audio, this.request, signal, this.language),
      this.constructor.pauseBlocks,
    );
  }
  voiceReady() {
    return ready("whisper", this.request);
  }
}
class DeepSeek extends WhisperGateway {
  static stream = true;
  static label = "DeepSeek";
  // A Mandarin clause boundary can contain 300 ms of silence. Keep the
  // command and its qualifier in one turn before sending a frame.
  static pauseBlocks = 22;
  static endpoint = "https://api.deepseek.com/chat/completions";

  stopPhrase(text) {
    return /^(?:停止|停止操作|停止监听|停止監聽|停下|停下来|停下來|取消|取消操作|stop|stop listening|cancel)[。.!！,，]*$/iu.test(
      text?.trim(),
    );
  }

  async voiceReady() {
    const { python, startWorker } = require("./local-whisper");
    if (!python() || process.env.OPENSKY_WHISPER_PORT)
      return super.voiceReady();
    this.worker ??= startWorker();
    await this.worker.ready;
    if (!this.closed)
      this.speech.useLocalTranscription(
        (audio, signal) => this.worker.recognize(audio, signal, this.language),
        this.constructor.pauseBlocks,
      );
  }

  close() {
    this.worker?.close();
    super.close();
  }

  options() {
    return { thinking: { type: "disabled" }, max_tokens: 2048 };
  }
}

class Vercel extends WhisperGateway {
  static stream = true;
  static label = "Vercel AI Gateway";
  static endpoint = base + "/chat/completions";
}

class CustomGateway extends WhisperGateway {
  static label = "Custom gateway";

  constructor(key, options, request) {
    super(key, options, request);
    this.endpoint = normalizeBaseUrl(options.baseUrl) + "/chat/completions";
  }
}

module.exports = { DeepSeek, Vercel, CustomGateway, gatewayModels };
