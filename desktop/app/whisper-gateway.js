const ChatCompletions = require("./chat-completions");
const { ready, transcribe } = require("./local-services");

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
module.exports = { WhisperGateway };
