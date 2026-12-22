const { test } = require("node:test");
const assert = require("node:assert/strict");
const { runMetrics } = require("../app/run-metrics");
const { DeepSeek } = require("../app/vercel");
test("phase totals accumulate across repeated requests", () => {
  let time = 0;
  const metrics = runMetrics(() => time);
  time = 10;
  metrics.move("request");
  metrics.request();
  time = 40;
  metrics.move("response");
  time = 60;
  metrics.move("action");
  metrics.action();
  time = 80;
  metrics.move("request");
  metrics.request();
  time = 100;
  const result = metrics.finish("failed", "request");
  assert.equal(result.totalMs, 100);
  assert.equal(result.stages.request, 50);
  assert.equal(result.stages.action, 30);
  assert.equal(result.requests, 2);
  assert.equal(result.actions, 1);
  assert.equal(result.phase, "request");
});
test("model failures report a fixed phase without including raw exception contents", async () => {
  let report;
  const client = new DeepSeek(
    "",
    {
      arm() {},
      cancel() {},
      status() {},
      frame: () => "test",
      error() {},
      onRunReport: (r) => (report = r),
    },
    async () => {
      throw Error("private-token");
    },
  );
  await client.ask("检查当前页面");
  assert.equal(report.outcome, "failed");
  assert.equal(report.reason, "request");
  assert.equal(report.requests, 1);
  assert.equal(report.actions, 0);
  assert.ok(!JSON.stringify(report).includes("private-token"));
  client.close();
});

test("an interrupted request emits one interrupted report", async () => {
  const reports = [];
  let client;
  client = new DeepSeek(
    "",
    {
      arm() {},
      cancel() {},
      status() {},
      frame: () => "fixture",
      error: assert.fail,
      done: assert.fail,
      onRunReport: (r) => reports.push(r),
    },
    async () => {
      client.interrupt();
      throw new DOMException("cancelled", "AbortError");
    },
  );
  await client.ask("继续当前目标");
  assert.equal(reports.length, 1);
  assert.equal(reports[0].outcome, "interrupted");
  assert.equal(reports[0].phase, "request");
  client.close();
});
