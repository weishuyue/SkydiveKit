// One local timeline per utterance. Sampling follows the existing 20 ms PCM
// stream so pausing or stopping the microphone never leaves a capture timer.
const sampleBlocks = 12;
const maxFrames = 4;
const maxEncoded = 6_000_000;

function change(a, b) {
  if (a.url === b.url) return 0;
  const x = a.pixels,
    y = b.pixels;
  if (!x || !y || x.length !== y.length) return 1;
  let count = 0;
  // Ignore small JPEG differences and a blinking caret. A chromatic change
  // with constant luminance should still register.
  for (let i = 0; i < x.length; i += 4) {
    if (
      Math.abs(x[i] - y[i]) +
        Math.abs(x[i + 1] - y[i + 1]) +
        Math.abs(x[i + 2] - y[i + 2]) >
      54
    )
      count++;
  }
  return count >= 8 ? count : 0;
}

class VoiceFrames {
  constructor(read, thumbnail) {
    this.read = read;
    this.thumbnail = thumbnail;
    this.frames = [];
    this.blocks = 0;
    this.active = true;
    this.capture();
  }

  tick() {
    if (
      ++this.blocks % sampleBlocks === 0 &&
      !this.reading &&
      this.frames.length
    )
      this.capture();
  }

  async capture() {
    this.reading = true;
    try {
      await Promise.resolve();
      if (!this.active) return;
      const url = await this.read(true);
      if (this.active && url) this.add(url);
    } catch {
      // A missed sample must not end the local voice session.
    } finally {
      this.reading = false;
    }
  }

  stop() {
    this.active = false;
  }

  add(url, final = false) {
    const frames = this.frames;
    if (url === frames.at(-1)?.url || url.length > maxEncoded / 2) return;
    const next = { url, pixels: this.thumbnail?.(url) };
    if (frames.length && !change(frames.at(-1), next)) {
      if (!final || frames.length === 1) return;
      frames.pop();
    }
    frames.push(next);
    while (
      frames.length > maxFrames ||
      frames.reduce((n, f) => n + f.url.length, 0) > maxEncoded
    ) {
      // Preserve the start and latest view. Remove the intermediate view
      // most similar to a neighbour, keeping the remaining views in order.
      let least = Infinity,
        index = 1;
      for (let i = 1; i < frames.length - 1; i++) {
        const score = Math.min(
          change(frames[i - 1], frames[i]),
          change(frames[i], frames[i + 1]),
        );
        if (score < least) {
          least = score;
          index = i;
        }
      }
      frames.splice(index, 1);
      if (!change(frames[index - 1], frames[index])) {
        if (frames.length === 2) this.droppedChange = true;
        frames.splice(
          index === frames.length - 1 && index > 1 ? index - 1 : index,
          1,
        );
      }
    }
  }

  comparison(current) {
    if (!this.frames.length || !current || current.length > maxEncoded / 2)
      return null;
    this.add(current, true);
    if (this.droppedChange && this.frames.length === 1) return null;
    const urls = this.frames.map((f) => f.url);
    urls[urls.length - 1] = current;
    return urls;
  }
}

function earlierFrames(urls) {
  const content = [];
  for (const [i, url] of urls.slice(0, -1).entries()) {
    content.push({
      type: "text",
      text:
        i === 0
          ? "At speech onset. Images are chronological samples. Compare only, do not act. Ignore the floating controls."
          : "During speech, sample " + (i + 1) + ".",
    });
    content.push({ type: "image_url", image_url: { url } });
  }
  content.push({ type: "text", text: "At speech end (current)." });
  return content;
}

module.exports = { VoiceFrames, earlierFrames };
