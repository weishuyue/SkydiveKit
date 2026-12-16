// Direct, opt-in macOS desktop connection. Neither the DSH host nor the
// renderer receives the key. Never redirect an authenticated request.
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const run = promisify(execFile);
const endpoint = "https://api.deepseek.com/chat/completions";

async function officialConnection(signal, execute = run, send = fetch) {
  let key;
  try {
    const { stdout } = await execute(
      "/usr/bin/security",
      [
        "find-generic-password",
        "-s",
        "org.skydivekit.desktop.deepseek",
        "-a",
        "DeepSeek",
        "-w",
      ],
      { signal, timeout: 20000, maxBuffer: 4096, encoding: "utf8" },
    );
    key = stdout.trim();
    if (!/^sk-[A-Za-z0-9_-]{12,256}$/.test(key)) throw Error();
  } catch {
    throw Error("DeepSeek Keychain unavailable.");
  }
  return async (url, options) => {
    signal.throwIfAborted();
    if (url !== endpoint || options.method !== "POST")
      throw Error("Unexpected model endpoint.");
    const requestSignal = AbortSignal.any([signal, options.signal]);
    requestSignal.throwIfAborted();
    let response;
    try {
      response = await send(endpoint, {
        method: "POST",
        redirect: "error",
        signal: requestSignal,
        headers: {
          "Content-Type": "application/json",
          Authorization: "Bearer " + key,
        },
        body: options.body,
      });
    } catch {
      requestSignal.throwIfAborted();
      throw Error("DeepSeek official network failure.");
    }
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      throw Error("DeepSeek official HTTP " + response.status);
    }
    return response;
  };
}
module.exports = { officialConnection };
