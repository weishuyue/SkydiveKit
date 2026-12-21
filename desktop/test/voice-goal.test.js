const test = require("node:test");
const assert = require("node:assert/strict");
const { goalFor, summary, evaluate } = require("../app/voice-goal");
const { DeepSeek } = require("../app/vercel");
test("a spoken target stays anchored through smaller milestones and high scores", () => {
  const goal = goalFor("请帮我玩2048，合成五百一十二。");
  assert.equal(goal.threshold, 512);
  assert.equal(summary("请帮我玩2048，合成五百一十二。"), "合成 512 方块");
  assert.equal(
    evaluate(goal, "还没到128，现在最大块是**64**，分数812").next,
    "当前 64",
  );
  assert.ok(evaluate(goal, "DONE: 合成128 CURRENT=128").next);
  assert.ok(evaluate(goal, "DONE: 合成了512 CURRENT=512").done);
  assert.equal(goalFor("怎么合成512？"), undefined);
  assert.equal(goalFor("打开计算器"), undefined);
  assert.ok(evaluate(goal, "BLOCKED: 游戏结束").pause);
});
test("a progress-only answer and 20 tool rounds cannot retire a 512 goal", async () => {
  let calls = 0,
    moves = 0,
    answer;
  const client = new DeepSeek(
    "",
    {
      arm() {},
      cancel() {},
      status() {},
      trackGoal() {},
      error: assert.fail,
      frame: () => "fresh" + calls,
      act: () => {
        moves++;
        return "changed";
      },
      done: (t) => (answer = t),
    },
    async (_, options) => {
      const { messages } = JSON.parse(options.body);
      assert.match(messages[0].content, /target is 512/);
      assert.ok(messages.length < 32);
      calls++;
      const message =
        calls === 3
          ? { content: "还没到128，最大块是 **64**" }
          : calls === 24
            ? { content: "DONE: 已合成512 CURRENT=512" }
            : {
                tool_calls: [
                  {
                    id: "step-" + calls,
                    type: "function",
                    function: {
                      name: "desktop",
                      arguments: JSON.stringify({
                        steps: [{ action: "press", text: "down" }],
                      }),
                    },
                  },
                ],
              };
      return Response.json({ choices: [{ message }] });
    },
  );
  await client.ask("玩2048直到合成512");
  assert.equal(moves, 22);
  assert.equal(answer, "已合成512");
  assert.equal(client.history.length, 2);
  client.close();
});
test("the DSH dock never hides while planning and moves aside only when obstructing input", () => {
  const { Visibility } = require("../app/visibility");
  const positions = [];
  const bar = {
    isDestroyed: () => false,
    isVisible: () => true,
    isFocused: () => false,
    hide: assert.fail,
    getBounds: () => ({ x: 220, y: 10, width: 360, height: 100 }),
    setPosition: (x, y) => positions.push([x, y]),
  };
  const visibility = new Visibility(bar, () => ({
    x: 0,
    y: 0,
    width: 800,
    height: 600,
  }));
  assert.equal(visibility.park(), false);
  assert.equal(visibility.park({ x: 10, y: 30 }), false);
  assert.equal(visibility.park({ x: 341, y: 30 }), true);
  assert.deepEqual(positions, [[220, 494]]);
  visibility.restore();
});

test("increasing progress reports keep the original goal active", () => {
  const goal = goalFor("玩2048直到合成512");
  for (const value of [16, 32, 64, 128, 256]) {
    assert.ok(evaluate(goal, "PROGRESS: CURRENT=" + value).next);
    assert.equal(goal.threshold, 512);
  }
  assert.ok(evaluate(goal, "DONE: 合成512 CURRENT=512").done);
});
test("repeated progress eventually pauses without erasing the target", () => {
  const goal = goalFor("玩2048直到合成512");
  assert.ok(evaluate(goal, "PROGRESS: CURRENT=64").next);
  assert.ok(evaluate(goal, "PROGRESS: CURRENT=64").next);
  assert.ok(evaluate(goal, "PROGRESS: CURRENT=64").next);
  assert.ok(evaluate(goal, "PROGRESS: CURRENT=64").pause);
  assert.equal(goal.threshold, 512);
});

test("loading reports wait with a bound and keep the original goal", () => {
  const goal = goalFor("一直查询直到完成");
  for (let i = 0; i < 5; i++)
    assert.ok(evaluate(goal, "WAIT: 页面加载中").wait);
  assert.ok(evaluate(goal, "WAIT: 页面加载中").pause);
  assert.ok(evaluate(goal, "PROGRESS: 列表已出现").next);
  assert.equal(evaluate(goal, "WAIT: 下一页加载中").attempt, 1);
});

test("settling observes a delayed result without issuing another action", async () => {
  const { settle } = require("../app/voice-goal");
  const frames = ["old", "old", "new"],
    delays = [];
  const result = await settle(
    () => frames.shift(),
    "old",
    new AbortController().signal,
    () => {},
    async (ms) => delays.push(ms),
  );
  assert.equal(result, "new");
  assert.deepEqual(delays, [500, 1000]);
});
test("settling stops observing immediately on interruption", async () => {
  const { settle } = require("../app/voice-goal");
  const controller = new AbortController();
  let captures = 0;
  await assert.rejects(
    settle(
      () => {
        captures++;
        return "old";
      },
      "old",
      controller.signal,
      () => {},
      async () => controller.abort(),
    ),
    { name: "AbortError" },
  );
  assert.equal(captures, 1);
});

test("a delayed screen and a loading reply complete without replaying input", async () => {
  let calls = 0,
    actions = 0,
    frames = 0,
    final;
  const client = new DeepSeek(
    "",
    {
      arm() {},
      cancel() {},
      status() {},
      trackGoal() {},
      error: assert.fail,
      onPause: () => assert.fail("paused"),
      frame: () => (++frames < 3 ? "initial" : "updated"),
      act: () => {
        actions++;
        return "submitted";
      },
      done: (value) => (final = value),
    },
    async () => {
      calls++;
      const message =
        calls === 1
          ? {
              tool_calls: [
                {
                  id: "once",
                  type: "function",
                  function: {
                    name: "desktop",
                    arguments: JSON.stringify({
                      steps: [{ action: "press", text: "right" }],
                    }),
                  },
                },
              ],
            }
          : calls <= 5
            ? { content: "WAIT: 页面加载中" }
            : { content: "DONE: 达到512 CURRENT=512" };
      return Response.json({ choices: [{ message }] });
    },
  );
  try {
    await client.ask("持续操作直到达到512");
    assert.equal(actions, 1);
    assert.equal(calls, 6);
    assert.ok(frames >= 4);
    assert.match(final, /达到512/);
  } finally {
    client.close();
  }
});

test("interrupting a loading wait cannot issue a late model request or input", async () => {
  let calls = 0;
  let client;
  client = new DeepSeek(
    "",
    {
      arm() {},
      cancel() {},
      status() {},
      trackGoal() {},
      error: assert.fail,
      done: assert.fail,
      frame: () => "loading",
      act: assert.fail,
      progress: (label) => {
        if (label.startsWith("等待页面更新")) client.interrupt();
      },
    },
    async () => {
      calls++;
      return Response.json({
        choices: [{ message: { content: "WAIT: 页面加载中" } }],
      });
    },
  );
  try {
    await client.ask("持续查询直到完成");
    assert.equal(calls, 1);
  } finally {
    client.close();
  }
});
