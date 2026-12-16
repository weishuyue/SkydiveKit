// The native frame is used only for a local cross-check. Build model
// attachments independently, including a blank final image for recall.
const assert = require("node:assert/strict");
const prompts = [
  "请只告诉我这个网页里写的城市名。",
  "请只告诉我当前文档里的城市名。",
  "请按顺序重复刚才读到的两个城市名。",
];
function questions(post, progress, titles = false) {
  const first = titles ? "(?:北京|Beijing)" : "(?:苏州|蘇州|Suzhou)",
    second = titles ? "(?:杭州|Hangzhou)" : "(?:青岛|青島|Qingdao)";
  const matches = [
    new RegExp(first, "iu"),
    new RegExp(second, "iu"),
    new RegExp(first + "[\\s\\S]*?" + second, "iu"),
  ];
  const history = [];
  let next = 0,
    active = false,
    image,
    requested = false,
    transcript;
  return {
    async ask(round, ask) {
      assert.equal(round, next);
      active = true;
      requested = false;
      progress("question-" + (round + 1));
      try {
        const answer = await ask(
          titles && round === 1 ? prompts[0] : prompts[round],
        );
        assert.ok(
          requested && matches[round].test(answer),
          "Incorrect city answer",
        );
        history.push(
          { role: "user", content: transcript },
          { role: "assistant", content: answer },
        );
        next++;
        progress("answer-" + next);
      } finally {
        image = undefined;
        active = false;
      }
    },
    async frame(apps, frame) {
      assert.ok(active && !image);
      if (titles) {
        if (next === 1) await apps.after();
        await apps.before(null, next !== 0);
        await apps.checkCapture(frame);
        const { nativeImage } = require("electron");
        const img =
          next === 2
            ? nativeImage.createFromBitmap(Buffer.alloc(128 * 128 * 4, 255), {
                width: 128,
                height: 128,
              })
            : nativeImage.createFromBuffer(
                Buffer.from((await apps.frame()).data, "base64"),
              );
        assert.ok(!img.isEmpty());
        image = "data:image/jpeg;base64," + img.toJPEG(84).toString("base64");
      } else {
        if (next === 2) await apps.finish(frame);
        else await apps.verify(frame);
        image = await apps.isolatedImage(next);
      }
      return image;
    },
    async request(url, { body, signal }) {
      assert.ok(active && !requested && image);
      requested = true;
      const data = JSON.parse(body),
        messages = data.messages;
      assert.equal(url, "https://api.deepseek.com/chat/completions");
      assert.equal(messages[0].role, "system");
      assert.deepEqual(messages.slice(1, -1), history);
      const current = messages.at(-1);
      assert.equal(current.role, "user");
      assert.equal(current.content.length, 2);
      transcript = current.content[0].text;
      assert.ok(
        typeof transcript === "string" &&
          transcript.includes("城市") &&
          !matches[0].test(transcript) &&
          !matches[1].test(transcript),
      );
      if (titles) assert.doesNotMatch(transcript, /标题|切换|窗口|计划/);
      assert.ok(current.content[1].image_url?.url === image);
      // Only known text and a newly constructed fixture attachment cross the pipe.
      data.messages = [
        { role: "system", content: messages[0].content },
        ...history,
        {
          role: "user",
          content: [
            { type: "text", text: transcript },
            { type: "image_url", image_url: { url: image } },
          ],
        },
      ];
      if (!post)
        return Response.json({
          choices: [
            {
              message: {
                role: "assistant",
                content: (titles
                  ? ["北京", "杭州", "北京、杭州"]
                  : ["苏州", "青岛", "苏州、青岛"])[next],
              },
            },
          ],
        });
      return post(url, { body: JSON.stringify(data), signal });
    },
    finish() {
      assert.equal(next, prompts.length);
    },
  };
}
module.exports = { questions };
