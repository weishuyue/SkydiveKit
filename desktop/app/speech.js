// The renderer sends 20 ms mono PCM16 blocks at the provider’s native rate.
function wave(data, rate = 24000) {
  const h = Buffer.alloc(44);
  h.write("RIFF");
  h.writeUInt32LE(data.length + 36, 4);
  h.write("WAVEfmt ", 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write("data", 36);
  h.writeUInt32LE(data.length, 40);
  return "data:audio/wav;base64," + Buffer.concat([h, data]).toString("base64");
}
function isLoud(data) {
  let power = 0;
  for (let i = 0; i < data.length; i += 2) power += data.readInt16LE(i) ** 2;
  return power > (data.length / 2) * 380 ** 2;
}
class Speech {
  constructor(start, submit, prepare, rate = 24000) {
    this.rate = rate;
    this.pauseBlocks = 18;
    this.prepare = prepare;
    this.start = start;
    this.submit = submit;
    this.reset();
  }
  useLocalTranscription(recognize, pauseBlocks = 13) {
    this.pauseBlocks = pauseBlocks;
    this.streaming = null;
    this.recognize = recognize;
  }
  useStreamingTranscription(worker, pauseBlocks) {
    this.pauseBlocks = pauseBlocks;
    this.recognize = null;
    this.streaming = worker;
  }
  discardTranscript() {
    this.pending?.controller.abort();
    this.pending = null;
  }
  async transcript(audio, signal, pending) {
    if (pending?.stream) {
      const text = await pending.stream.finish(signal);
      signal.throwIfAborted();
      return text;
    }
    if (pending) {
      const text = await pending.result;
      signal.throwIfAborted();
      if (text) return text;
    }
    return this.recognize(audio, signal);
  }
  reset() {
    this.discardTranscript();
    this.stream?.cancel();
    this.stream = null;
    this.blocks = 0;
    this.attempts = 0;
    this.parts = [];
    this.loud = 0;
    this.quiet = 0;
    this.active = false;
  }
  push(bytes) {
    const data = Buffer.from(bytes);
    if (data.length !== this.rate / 25) return;
    const loud = isLoud(data);
    if (!this.stream) this.parts.push(data);
    if (!this.active) {
      if (this.parts.length > 14) this.parts.shift();
      this.loud = loud ? this.loud + 1 : 0;
      if (this.loud >= 4) {
        const prefix = this.parts;
        this.start();
        this.blocks = prefix.length;
        if (this.streaming) {
          this.stream = this.streaming.begin();
          for (const block of prefix) this.stream.push(block);
          this.parts = [];
        } else this.parts = prefix;
        this.active = true;
      }
    } else {
      this.blocks++;
      this.stream?.push(data);
      if (loud && this.pending) this.discardTranscript();
      this.quiet = loud ? 0 : this.quiet + 1;
      // Hide the bar while waiting for the end of speech. The screenshot itself
      // is still acquired at submission so a resumed sentence gets a fresh view.
      if (this.quiet === this.pauseBlocks - 7) {
        this.prepare?.();
        // Only batch Whisper needs a speculative request. Keep every action, screenshot and
        // remote request behind the normal end-of-speech boundary.
        // Limit repeat work on the local server during longer dictation.
        if (this.recognize && this.parts.length <= 150 && this.attempts < 2) {
          this.attempts++;
          const controller = new AbortController();
          const clip = wave(Buffer.concat(this.parts), this.rate);
          const result = this.recognize(clip, controller.signal).catch(
            () => null,
          );
          this.pending = { controller, result };
        }
      }
      if (this.quiet >= this.pauseBlocks || this.blocks >= 1500) {
        // The submitted turn now owns cancellation of the local request.
        const pending = this.stream
          ? { stream: this.stream, controller: new AbortController() }
          : this.pending;
        this.stream = null;
        this.pending = null;
        const audio = pending?.stream
          ? null
          : wave(Buffer.concat(this.parts), this.rate);
        this.reset();
        this.submit(audio, pending);
      }
    }
  }
}
module.exports = { Speech, wave, isLoud };
