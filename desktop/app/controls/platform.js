const { Worker } = require("node:worker_threads");

// Ask AppKit on Electron's main thread. Pass only a candidate process ID
// to the worker. AX must independently confirm the foreground window.
function workspaceReader() {
  try {
    const objc = require("koffi").load("/usr/lib/libobjc.A.dylib");
    const get = objc.func("void *objc_getClass(const char *)");
    const sel = objc.func("void *sel_registerName(const char *)");
    const send = objc.func("void *objc_msgSend(void *, void *)");
    const integer = objc.func("int objc_msgSend(void *, void *)");
    const workspace = send(get("NSWorkspace"), sel("sharedWorkspace"));
    const front = sel("frontmostApplication");
    const pid = sel("processIdentifier");
    return () => integer(send(workspace, front), pid);
  } catch {
    return () => 0;
  }
}

function macAdapter() {
  const foreground = workspaceReader();
  let worker;
  function close() {
    const old = worker;
    if (!old) return;
    worker = null;
    old.postMessage({ method: "close" });
    const timeout = setTimeout(() => old.terminate(), 500);
    timeout.unref();
    old.once("exit", () => clearTimeout(timeout));
  }
  function invoke(method, { signal, check, ...target }) {
    if (
      signal.aborted ||
      (!worker && method !== "snapshot" && method !== "findWindow")
    )
      return null;
    if (!worker) {
      worker = new Worker(require.resolve("./worker"), {
        env: {},
        stdout: true,
        stderr: true,
      });
      const created = worker;
      const reset = () => {
        if (created === worker) worker = null;
      };
      worker.on("error", reset).once("exit", reset);
    }
    const current = worker;
    const aborted = new Int32Array(new SharedArrayBuffer(4));
    return new Promise((resolve) => {
      const finish = (value) => {
        current.off("message", finish).off("error", abort).off("exit", abort);
        signal.removeEventListener("abort", abort);
        resolve(value);
      };
      const abort = () => {
        Atomics.store(aborted, 0, 1);
        if (current === worker) close();
        finish(null);
      };
      signal.addEventListener("abort", abort, { once: true });
      current.once("message", finish).once("error", abort).once("exit", abort);
      current.postMessage({
        method,
        target: { ...target, frontPid: foreground() },
        aborted,
      });
    });
  }
  return {
    close,
    typingTarget: (options) => invoke("typingTarget", options),
    presentWindow: (options) => invoke("presentWindow", options),
    pinWindow: (options) => invoke("pinWindow", options),
    findWindow: (options) => invoke("findWindow", options),
    raiseWindow: (options) => invoke("raiseWindow", options),
    snapshot: (options) => invoke("snapshot", options),
    focused: (options) => invoke("focused", options),
    matches: (options) => invoke("matches", options),
    press: (options) => invoke("press", options),
  };
}

// Exactly one operation can access the active snapshot. A timeout invalidates
// subsequent targeting. Never replay input if the outcome is uncertain.
class Access {
  constructor(adapter, limit) {
    this.adapter = adapter;
    this.limit = limit;
  }
  close() {
    this.pending?.abort();
    this.adapter?.close?.();
  }
  async run(method, target = {}) {
    if (!this.adapter || (this.pending && method !== "snapshot")) return null;
    this.pending?.abort();
    const controller = (this.pending = new AbortController());
    const { signal } = controller;
    const timer = setTimeout(
      () => controller.abort(),
      this.limit ??
        (["findWindow", "raiseWindow"].includes(method)
          ? 1500
          : method === "snapshot"
            ? 310
            : 520),
    );
    try {
      const result = await this.adapter[method]({ ...target, signal });
      return signal.aborted ? null : result;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
      if (this.pending === controller) this.pending = null;
    }
  }
}

function platformAccess() {
  switch (process.platform) {
    case "darwin":
      return new Access(macAdapter());
    case "win32":
      return new Access(require("./windows"), 2000);
    case "linux":
      return new Access(require("./linux"), 900);
    default:
      return new Access(null);
  }
}
module.exports = { Access, platformAccess };
