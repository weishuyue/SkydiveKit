const test = require("node:test");
const assert = require("node:assert/strict");
const { raiseByTitle } = require("../app/mac-window-title");
function setup({ status = "found", cancelAt, changed, stale } = {}) {
  const events = [];
  const controller = new AbortController();
  const pid = process.pid + 1;
  const front = pid + 1;
  const bounds = { x: 10, y: 30, width: 100, height: 200 };
  async function inspect(signal, expected, target) {
    assert.equal(signal, controller.signal);
    if (!target) return { front, pids: [pid, front] };
    assert.equal(expected, front);
    assert.equal(target, pid);
    events.push("activate");
    if (cancelAt === "activate") controller.abort();
    return { front: changed ? front : pid, pids: [front, pid] };
  }
  const access = {
    async run(method, opts) {
      events.push(method);
      assert.equal(opts.bounds, bounds);
      assert.equal(opts.query, "山茶");
      if (method === "findWindow") {
        assert.deepEqual(opts.pids, [pid, front]);
        if (cancelAt === "find") controller.abort();
        return { status, pid, window: "token" };
      }
      assert.equal(method, "raiseWindow");
      assert.deepEqual(opts.pids, [front, pid]);
      assert.equal(opts.window, "token");
      return !stale;
    },
  };
  return {
    events,
    pid,
    run: () =>
      raiseByTitle(
        "山茶",
        bounds,
        access,
        controller.signal,
        "zh-Hans",
        inspect,
      ),
  };
}
test("activate only a matched PID, then recheck against the fresh process list", async () => {
  const { run, events, pid } = setup();
  assert.deepEqual(await run(), {
    message: "已切到指定窗口。",
    pid,
    window: "token",
  });
  assert.deepEqual(events, ["findWindow", "activate", "raiseWindow"]);
});
test("no activation for missing or duplicate titles and no retry on stale state", async () => {
  for (const status of ["missing", "ambiguous", "other"]) {
    const { run, events } = setup({ status });
    assert.equal((await run()).pid, undefined);
    assert.deepEqual(events, ["findWindow"]);
  }
  for (const changed of [true, false]) {
    const { run, events } = setup({ changed, stale: true });
    assert.equal((await run()).pid, undefined);
    assert.equal(events.length, changed ? 2 : 3);
  }
});
test("interrupting a title lookup stops before the next action", async () => {
  for (const cancelAt of ["find", "activate"]) {
    const { run, events } = setup({ cancelAt });
    await assert.rejects(run, { name: "AbortError" });
    assert.equal(events.length, cancelAt === "find" ? 1 : 2);
  }
});
test("return waits for a covered window, never retries an action or a focus change", async () => {
  const { waitForWindow } = require("../app/mac-window-title");
  for (const [series, expected, count] of [
    [["covered", "covered", true], true, 3],
    [["covered", false, true], false, 2],
    [["covered", null, true], false, 2],
    [Array(12).fill("covered"), false, 10],
  ]) {
    let reads = 0;
    const access = {
      run(method) {
        assert.equal(method, "presentWindow");
        return series[reads++];
      },
    };
    assert.equal(
      await waitForWindow(
        access,
        {},
        new AbortController().signal,
        async () => {},
      ),
      expected,
    );
    assert.equal(reads, count);
  }
  const stop = new AbortController();
  await assert.rejects(
    waitForWindow({ run: () => "covered" }, {}, stop.signal, () =>
      stop.abort(),
    ),
    { name: "AbortError" },
  );
});
