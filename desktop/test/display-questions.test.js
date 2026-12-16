const test = require("node:test");
const assert = require("node:assert/strict");
const { questions } = require("../scripts/display-questions");

test("the display question harness refuses accidental desktop images, stale images and duplicate requests", async () => {
  const sent = [];
  const endpoint = "https://api.deepseek.com/chat/completions";
  const q = questions(
    (url, { body }) => sent.push(JSON.parse(body)),
    () => {},
  );
  let checks = 0;
  const apps = {
    verify(url) {
      assert.equal(url, "private");
      checks++;
    },
    isolatedImage: () => "fixture",
  };
  let serialized;
  const make = (image, history = []) => ({
    body: JSON.stringify({
      messages: [
        { role: "system", content: "test" },
        ...history,
        {
          role: "user",
          content: [
            { type: "text", text: "城市名" },
            { type: "image_url", image_url: { url: image } },
          ],
        },
      ],
    }),
  });
  for (const request of [
    make("private"),
    make("fixture", [
      {
        role: "user",
        content: [{ type: "image_url", image_url: { url: "stale" } }],
      },
    ]),
    make("fixture"),
  ]) {
    const check = async () => {
      assert.equal(await q.frame(apps, "private"), "fixture");
      await q.request(endpoint, request);
      serialized = JSON.stringify(sent);
      await assert.rejects(q.request(endpoint, request));
      return "苏州";
    };
    if (request.body === make("fixture").body) await q.ask(0, check);
    else await assert.rejects(q.ask(0, check));
  }
  assert.equal(sent.length, 1);
  assert.equal(checks, 3);
  assert.ok(!serialized.includes("private") && serialized.includes("fixture"));
  await assert.rejects(q.request(endpoint, make("fixture")));
  assert.throws(() => q.finish());
});
