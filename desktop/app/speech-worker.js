const { spawn } = require("node:child_process");
const { readFileSync } = require("node:fs");
const { join } = require("node:path");
const { createInterface } = require("node:readline");
// Both offline recognizers share the same isolated, private pipe protocol.
function speechWorker(executable, script, args, failure, extraEnv = []) {
  const env = Object.fromEntries(
    ["HOME", "TMPDIR", "PATH", "LANG", ...extraEnv]
      .filter((k) => process.env[k])
      .map((k) => [k, process.env[k]]),
  );
  const code = readFileSync(join(__dirname, script), "utf8");
  const child = spawn(executable, ["-I", "-u", "-c", code, ...args], {
    env,
    stdio: ["pipe", "pipe", "ignore"],
  });
  const lines = createInterface({ input: child.stdout });
  const pending = new Map();
  let stopped = false;
  function close() {
    if (stopped) return;
    stopped = true;
    for (const finish of pending.values()) finish();
    lines.close();
    child.stdin.destroy();
    if (child.exitCode === null && !child.signalCode) child.kill();
  }
  child.once("error", close);
  child.once("exit", close);
  child.stdin.on("error", close);
  lines.on("line", (line) => {
    try {
      const data = JSON.parse(line);
      if (data.error) return close();
      pending.get(data.id)?.(data);
    } catch {
      close();
    }
  });
  function wait(id, signal) {
    return new Promise((resolve, reject) => {
      signal?.throwIfAborted();
      if (stopped || pending.size >= 3)
        return reject(Error("Local speech unavailable."));
      const abort = () => finish();
      const timer = setTimeout(close, 30000);
      function finish(data) {
        clearTimeout(timer);
        signal?.removeEventListener("abort", abort);
        pending.delete(id);
        if (data) resolve(data);
        else reject(signal?.reason ?? Error(failure));
      }
      signal?.addEventListener("abort", abort, { once: true });
      pending.set(id, finish);
    });
  }
  const ready = wait(0).then((data) => {
    if (!data.ready) throw Error("Local speech did not start.");
  });
  function send(message) {
    if (!stopped) child.stdin.write(JSON.stringify(message) + "\n");
  }
  return { ready, wait, send, close };
}
module.exports = { speechWorker };
