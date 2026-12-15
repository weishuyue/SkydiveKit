// One opt-in live round trip with two fixture frames. No OS input.
const assert = require("node:assert/strict");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { DeepSeek } = require("../app/vercel");
const { defaults } = require("../app/providers");

async function run() {
  const key = process.env.DEEPSEEK_API_KEY;
  assert.ok(key, "Set DEEPSEEK_API_KEY");
  let clicked = false,
    answer,
    count = 0;
  const client = new DeepSeek(key, {
    model: defaults.deepseek,
    preferences: "",
    arm() {},
    cancel() {},
    status() {},
    frame: async () => {
      assert.ok(++count <= 2);
      const file = clicked ? "circle-green.jpg" : "circle-blue.jpg";
      return (
        "data:image/jpeg;base64," +
        readFileSync(join(__dirname, "../test/fixtures", file), "base64")
      );
    },
    act: async (steps) => {
      assert.equal(steps.length, 1);
      const [{ action, x, y }] = steps;
      assert.equal(action, "click");
      assert.ok(!clicked && Math.abs(x - 500) < 125 && Math.abs(y - 500) < 125);
      clicked = true;
      console.log("Validated click", x, y);
    },
    done: (text) => {
      answer = text;
    },
    error: (message) => {
      throw Error(message);
    },
  });
  await client.ask(
    "只点击蓝色圆形中心一次，然后看新画面。若圆形已变色，只用中文回答新的颜色。",
  );
  assert.ok(clicked && count === 2 && /绿|綠/.test(answer));
  console.log("DeepSeek verified the changed circle in two frames.");
}
run().catch((error) => {
  console.error(error.message);
  process.exitCode = 1;
});
