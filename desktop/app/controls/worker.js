// AX calls can block on an unresponsive application. Keep them off the UI
// thread. Closing the worker releases the snapshot and any turn-local window.
const { parentPort } = require("node:worker_threads");
const adapter = require("./mac");
parentPort.on("message", async ({ method, target, aborted }) => {
  if (method === "close") {
    adapter.dispose?.();
    parentPort.close();
    return;
  }
  try {
    const signal = {
      get aborted() {
        return Atomics.load(aborted, 0) !== 0;
      },
    };
    const result =
      !signal.aborted && (await adapter[method]({ ...target, signal }));
    parentPort.postMessage(result);
  } catch {
    parentPort.postMessage(null);
  }
});
