// Observe a real renderer, audio worklet and DeepSeek cancellation. Only the
// disposable Chrome page can become a model attachment, even in --live mode.
const assert = require("node:assert/strict");
const { nativeImage } = require("electron");
const { isLoud } = require("../app/speech");

function interruption(post, report) {
  let image, signal, onset, latency, start, preview, streamed, cancelled;
  let requests = 0,
    loud = 0;
  return {
    async frame(browser, capture) {
      assert.ok(requests < 2 && !image);
      await browser.before(null, requests === 1);
      await browser.checkCapture(capture);
      const png = Buffer.from((await browser.frame()).data, "base64");
      const page = nativeImage.createFromBuffer(png);
      assert.ok(!page.isEmpty());
      image = "data:image/jpeg;base64," + page.toJPEG(84).toString("base64");
      return image;
    },
    async request(url, opts) {
      assert.equal(url, "https://api.deepseek.com/chat/completions");
      const data = JSON.parse(opts.body);
      const { messages } = data;
      // An interrupted turn must not survive in the next request.
      assert.equal(messages.length, 2);
      assert.equal(messages[0].role, "system");
      assert.equal(messages[1].role, "user");
      const { content } = messages[1];
      assert.equal(content.length, 2);
      const text = content[0].text;
      assert.match(text, /城市/);
      assert.doesNotMatch(text, /北京|杭州|标题|切换/);
      assert.ok(image && content[1].image_url?.url === image);
      data.messages = [
        { role: "system", content: messages[0].content },
        {
          role: "user",
          content: [
            { type: "text", text },
            { type: "image_url", image_url: { url: image } },
          ],
        },
      ];
      image = undefined;
      if (++requests === 1) {
        start = performance.now();
        signal = opts.signal;
        signal.addEventListener(
          "abort",
          () => {
            latency = Math.round(performance.now() - onset);
          },
          { once: true },
        );
      } else {
        assert.equal(requests, 2);
        assert.ok(signal.aborted);
      }
      if (post)
        return post(url, { body: JSON.stringify(data), signal: opts.signal });
      if (requests === 2)
        return Response.json({ choices: [{ message: { content: "杭州" } }] });
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(
            Buffer.from(
              'data: {"choices":[{"delta":{"content":"北京是一座"}}]}\n\n',
            ),
          );
        },
        cancel() {
          cancelled = true;
        },
      });
      return new Response(body, {
        headers: { "content-type": "text/event-stream" },
      });
    },
    status(text) {
      if (signal && !signal.aborted && requests === 1 && text.trim()) {
        preview ??= text;
        streamed ??= Math.round(performance.now() - start);
      }
    },
    audio(bytes) {
      if (!preview || signal.aborted) return;
      if (!isLoud(Buffer.from(bytes))) {
        loud = 0;
        return;
      }
      if (!loud++) onset = performance.now();
    },
    async waitForReply(bar, run, until, idle) {
      await until(async () => {
        assert.ok(idle(), "Reply ended before speech interruption");
        if (!preview) return false;
        const answer = await run('$("answer").textContent');
        return answer.startsWith(preview);
      }, 500);
      assert.ok(bar.isVisible() && !bar.isFocused());
      assert.ok(
        await run(
          'busy && voice && !$("stop").hidden && !$("response").hidden',
        ),
      );
      assert.ok(!signal.aborted);
      report(
        "first-text-" +
          streamed +
          "ms-visible-" +
          Math.round(performance.now() - start) +
          "ms",
      );
    },
    verifyAbort() {
      assert.equal(requests, 1);
      assert.ok(signal.aborted);
      assert.equal(loud, 4);
      assert.ok(Number.isFinite(latency));
      if (!post) assert.ok(cancelled);
      report("local-abort-" + latency + "ms");
    },
    finish(answer) {
      assert.equal(requests, 2);
      assert.match(answer, /杭州|Hangzhou/iu);
      assert.doesNotMatch(answer, /北京|Beijing/iu);
    },
  };
}
module.exports = { interruption };
