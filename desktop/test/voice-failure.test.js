const test = require("node:test");
const assert = require("node:assert/strict");
const { DeepSeek } = require("../app/vercel");
const { turnNotice, fatalReason } = require("../app/voice-failure");

test("voice recovery distinguishes turn failures from session failures", () => {
  for (const status of [401, 402, 403, 429]) {
    assert.equal(
      turnNotice("request", Error("DeepSeek official HTTP " + status)),
      undefined,
    );
  }
  assert.equal(
    turnNotice("request", Error("DeepSeek official HTTP 503")).code,
    "network",
  );
  assert.equal(
    turnNotice("request", Error("DeepSeek official network failure.")).code,
    "network",
  );
  assert.equal(
    turnNotice("response", Error("DSH DeepSeek request failed.")),
    undefined,
  );
  for (const phase of ["screen", "asr", "action"]) {
    assert.equal(turnNotice(phase, Error("private")), undefined);
    assert.equal(fatalReason(phase, "private"), phase);
  }
  assert.equal(
    fatalReason("action", "Allow Accessibility in Settings to control apps."),
    "input",
  );
  assert.equal(fatalReason("action", "No current screen. Paused."), "screen");
});

test("a rejected action or failed stream never replays input or contaminates the next request", async () => {
  for (const kind of ["action", "response", "network", "invalid"]) {
    let actions = 0,
      calls = 0,
      cancelled = 0;
    const answers = [];
    const client = new DeepSeek(
      "",
      {
        arm() {},
        status() {},
        error: assert.fail,
        frame: () => "fixture",
        recoverTurn: (phase, error) => turnNotice(phase, error)?.text,
        cancel() {
          cancelled++;
        },
        done: (text) => answers.push(text),
        act() {
          actions++;
          if (kind === "action")
            throw Error("Paused · The target changed. Ask again.");
        },
      },
      async (_, opts) => {
        const { messages } = JSON.parse(opts.body);
        calls++;
        if (messages.at(-1).content[0].text === "next") {
          assert.equal(messages.length, 2);
          return Response.json({
            choices: [{ message: { content: "success" } }],
          });
        }
        if (calls === 1)
          return Response.json({
            choices: [
              {
                finish_reason: "tool_calls",
                message: {
                  tool_calls: [
                    {
                      id: "one",
                      type: "function",
                      function: {
                        name: "desktop",
                        arguments: JSON.stringify({
                          steps: [
                            {
                              action:
                                kind === "invalid" ? "unsupported" : "scroll",
                              dy: 120,
                            },
                          ],
                        }),
                      },
                    },
                  ],
                },
              },
            ],
          });
        if (kind === "network")
          throw Error("DeepSeek official network failure.");
        return new Response("private");
      },
    );
    await client.ask("first");
    assert.equal(client.closed, undefined);
    assert.equal(client.turn, null);
    assert.equal(cancelled, 1);
    assert.deepEqual(client.history, []);
    assert.equal(answers.length, 1);
    assert.doesNotMatch(answers[0], /private/);
    await client.ask("next");
    assert.equal(answers[1], "success");
    assert.equal(actions, kind === "invalid" ? 0 : 1);
    assert.equal(calls, kind === "invalid" || kind === "action" ? 2 : 3);
    client.close();
  }
});

test("DeepSeek follows approval mode and re-plans one unsent click at most once", async () => {
  for (const unattended of [true, false]) {
    let attempts = 0,
      frames = 0,
      result;
    const client = new DeepSeek(
      "",
      {
        unattended,
        arm() {},
        status() {},
        cancel() {},
        error: assert.fail,
        frame: () => "screen" + ++frames,
        recoverTurn: (phase, error) => turnNotice(phase, error)?.text,
        done: (text) => (result = text),
        act(steps) {
          attempts++;
          assert.equal(steps[0].x, frames * 100);
          if (attempts === 1 || !unattended)
            throw Object.assign(
              Error("Paused · The target changed. Ask again."),
              { code: "CLICK_NOT_SENT" },
            );
        },
      },
      async (_, opts) => {
        const { messages } = JSON.parse(opts.body);
        assert.equal(
          messages[0].content.includes("wait for explicit confirmation"),
          !unattended,
        );
        if (frames === 2)
          assert.match(messages.at(-2).content, /No click was sent/);
        const message =
          frames === 3
            ? { content: "done" }
            : {
                tool_calls: [
                  {
                    id: "click" + frames,
                    type: "function",
                    function: {
                      name: "desktop",
                      arguments: JSON.stringify({
                        steps: [{ action: "click", x: 100 * frames, y: 230 }],
                      }),
                    },
                  },
                ],
              };
        return Response.json({ choices: [{ message }] });
      },
    );
    await client.ask("click search");
    assert.equal(attempts, 2);
    assert.equal(frames, unattended ? 3 : 2);
    assert.equal(result, unattended ? "done" : "目标已变化，已停止本次操作。");
    client.close();
  }
});

test("a later unsent click can refresh after a completed action, without replaying it", async () => {
  let attempts = 0,
    frames = 0,
    result;
  const sent = [];
  const client = new DeepSeek(
    "",
    {
      unattended: true,
      arm() {},
      status() {},
      cancel() {},
      error: assert.fail,
      frame: () => "screen" + ++frames,
      recoverTurn: (phase, error) => turnNotice(phase, error)?.text,
      done: (text) => {
        result = text;
      },
      act(steps) {
        attempts++;
        assert.equal(steps[0].x, frames * 100);
        if (attempts === 1 || attempts === 3)
          throw Object.assign(
            Error("Paused · The target changed. Ask again."),
            {
              code: "CLICK_NOT_SENT",
            },
          );
        sent.push(steps[0].x);
      },
    },
    async (_, opts) => {
      const { messages } = JSON.parse(opts.body);
      if (frames === 2 || frames === 4)
        assert.match(messages.at(-2).content, /No click was sent/);
      const message =
        frames === 5
          ? { content: "both done" }
          : {
              tool_calls: [
                {
                  id: "click" + frames,
                  type: "function",
                  function: {
                    name: "desktop",
                    arguments: JSON.stringify({
                      steps: [{ action: "click", x: frames * 100, y: 230 }],
                    }),
                  },
                },
              ],
            };
      return Response.json({ choices: [{ message }] });
    },
  );
  try {
    await client.ask("click first, then second");
    assert.equal(result, "both done");
    assert.equal(attempts, 4);
    assert.deepEqual(sent, [200, 400]);
    assert.equal(frames, 5);
  } finally {
    client.close();
  }
});
