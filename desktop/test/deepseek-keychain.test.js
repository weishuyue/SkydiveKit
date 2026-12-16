const test = require("node:test");
const assert = require("node:assert/strict");
const { officialConnection } = require("../app/deepseek-keychain");
const key = "sk-" + "example".repeat(3);
const lookup = async () => ({ stdout: key + "\n" });
const endpoint = "https://api.deepseek.com/chat/completions";
const options = {
  method: "POST",
  signal: new AbortController().signal,
  body: "{}",
  headers: { Authorization: "untrusted" },
};

test("Keychain access stays in the desktop process and pins the DeepSeek endpoint", async () => {
  const lifetime = new AbortController();
  let calls = 0;
  const post = await officialConnection(
    lifetime.signal,
    async (file, argv, opts) => {
      assert.equal(file, "/usr/bin/security");
      assert.deepEqual(argv, [
        "find-generic-password",
        "-s",
        "org.skydivekit.desktop.deepseek",
        "-a",
        "DeepSeek",
        "-w",
      ]);
      assert.equal(opts.signal, lifetime.signal);
      return lookup();
    },
    async (url, init) => {
      calls++;
      assert.equal(url, endpoint);
      assert.equal(init.redirect, "error");
      assert.equal(init.headers.Authorization, "Bearer " + key);
      assert.equal(init.body, options.body);
      return { ok: true };
    },
  );
  for (const bad of [
    endpoint + "?redirect=1",
    endpoint.replace("https:", "http:"),
    endpoint.replace(".com", ".com.invalid"),
  ])
    await assert.rejects(post(bad, options), /endpoint/);
  await assert.rejects(
    post(endpoint, { ...options, method: "GET" }),
    /endpoint/,
  );
  await post(endpoint, options);
  lifetime.abort();
  await assert.rejects(post(endpoint, options), { name: "AbortError" });
  assert.equal(calls, 1);
});
test("missing, malformed and locked Keychain items never fall back to another connection", async () => {
  for (const read of [
    async () => ({ stdout: "" }),
    async () => ({ stdout: key + "\nprivate" }),
    async () => {
      throw Error("private");
    },
  ]) {
    await assert.rejects(
      officialConnection(options.signal, read, assert.fail),
      { message: "DeepSeek Keychain unavailable." },
    );
  }
});
test("official HTTP errors and transport failures never return the response or the secret", async () => {
  for (const status of [401, 402, 429, 503, 0]) {
    const post = await officialConnection(options.signal, lookup, async () => {
      if (!status) throw Error(key);
      return new Response(key, { status });
    });
    await assert.rejects(post(endpoint, options), {
      message: status
        ? "DeepSeek official HTTP " + status
        : "DeepSeek official network failure.",
    });
  }
});
