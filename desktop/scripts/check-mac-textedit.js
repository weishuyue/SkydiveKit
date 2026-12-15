// Test the native driver in an actual macOS editor. Every input requires the
// exact same file, process, foreground window, text area and expected value.
const assert = require("node:assert/strict");
const { execFileSync, spawnSync } = require("node:child_process");
const { mkdtempSync, readFileSync, writeFileSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { setTimeout: wait } = require("node:timers/promises");
const driver = require("../app/native");
const { trusted } = require("./check-pointer");
const env = {
  env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin", TMPDIR: tmpdir() },
};

async function run() {
  assert.equal(process.platform, "darwin");
  assert.ok(trusted());
  assert.equal(
    spawnSync("/usr/bin/pgrep", ["-x", "TextEdit"], env).status,
    1,
    "Quit TextEdit before running this test.",
  );
  const folder = mkdtempSync(join(tmpdir(), "sky-textedit-"));
  const doc = join(folder, "SkydiveKit.txt"),
    check = join(folder, "test");
  let pid = 0,
    opened = false;
  async function verify(text, phase = "check") {
    let code;
    for (let attempt = 0; attempt < (pid ? 8 : 25); attempt++) {
      const result = spawnSync(check, [doc, text, phase, String(pid)], env);
      code = result.status;
      if (code === 0) {
        const owner = Number(result.stdout.toString().trim());
        assert.ok(Number.isInteger(owner) && owner > 0);
        pid = owner;
        assert.ok(!driver.typing());
        return;
      }
      if ((pid && (code === 2 || code === 3)) || phase === "close") break;
      await wait(120);
    }
    throw Error(
      "TextEdit verification failed at " +
        phase +
        " (status " +
        code +
        "). No further input.",
    );
  }
  try {
    execFileSync(
      "/usr/bin/swiftc",
      [join(__dirname, "textedit-check.swift"), "-o", check],
      env,
    );
    const before = "SkydiveKit · 测试文档",
      after = "北京 · 海棠";
    writeFileSync(doc, before, { flag: "wx" });
    execFileSync(
      "/usr/bin/open",
      ["-na", "TextEdit", doc, "--args", "-ApplePersistenceIgnoreState", "YES"],
      env,
    );
    opened = true;
    await verify(before);
    driver.press("primary+a");
    await wait(250);
    await verify(before, "selected");
    driver.type(after);
    await wait(400);
    await verify(after);
    driver.press("primary+s");
    await wait(600);
    assert.ok(readFileSync(doc, "utf8") === after, "Saved file did not match.");
    await verify(after, "close");
    opened = false;
    console.log(
      "TextEdit verified selection, Chinese replacement, save, disk readback and close.",
    );
  } finally {
    if (!opened) rmSync(folder, { recursive: true, force: true });
    else console.error("Left the temporary test document untouched:", doc);
  }
}
run().catch((err) => {
  console.error(err.message);
  process.exitCode = 1;
});
