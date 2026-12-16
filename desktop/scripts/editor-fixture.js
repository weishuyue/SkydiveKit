const assert = require("node:assert/strict");
const { execFile, execFileSync, spawnSync } = require("node:child_process");
const run = require("node:util").promisify(execFile);
const { mkdtempSync, readFileSync, writeFileSync, rmSync } = require("node:fs");
const { join } = require("node:path");
const { tmpdir } = require("node:os");
const { setTimeout: wait } = require("node:timers/promises");
const driver = require("../app/native");
const { trusted } = require("./check-pointer");
const env = {
  env: { HOME: process.env.HOME, PATH: "/usr/bin:/bin", TMPDIR: tmpdir() },
};

async function openEditor(before, rich = false, titled = false) {
  assert.equal(process.platform, "darwin");
  assert.ok(trusted());
  assert.equal(
    spawnSync("/usr/bin/pgrep", ["-x", "TextEdit"], env).status,
    1,
    "Quit TextEdit before running this test.",
  );
  const folder = mkdtempSync(join(tmpdir(), "sky-textedit-"));
  const doc = join(
      folder,
      titled && rich
        ? "城市会议记录.rtf"
        : rich
          ? "SkydiveKit.rtf"
          : "SkydiveKit.txt",
    ),
    check = join(folder, "test");
  let pid = 0,
    opened = false;
  async function verify(text, phase = "check", ...args) {
    let code;
    for (let attempt = 0; attempt < (pid ? 8 : 25); attempt++) {
      // Keep the Electron event loop responsive during the independent AX check.
      const result = await run(
        check,
        [doc, text, phase, String(pid), ...args.map(String)],
        { ...env, timeout: 3000 },
      ).catch((e) => {
        if (!Number.isInteger(e.code)) throw e;
        return { status: e.code };
      });
      code = result.status ?? 0;
      if (code === 0) {
        if (phase === "line") return JSON.parse(result.stdout.toString());
        const owner = Number(result.stdout.toString().trim());
        assert.ok(Number.isInteger(owner) && owner > 0);
        if (phase === "window") return owner;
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
    const data = rich
      ? execFileSync(
          "/usr/bin/textutil",
          ["-convert", "rtf", "-fontsize", "36", "-stdin", "-stdout"],
          { ...env, input: before },
        )
      : Buffer.from(before);
    writeFileSync(doc, data, { flag: "wx" });
    execFileSync(
      "/usr/bin/open",
      ["-na", "TextEdit", doc, "--args", "-ApplePersistenceIgnoreState", "YES"],
      env,
    );
    opened = true;
    await verify(before);

    return {
      verify,
      matches(bytes) {
        return readFileSync(doc).equals(bytes ?? data);
      },
      async capture() {
        const id = await verify(before, "window");
        const file = join(folder, "editor.png");
        try {
          await run(
            "/usr/sbin/screencapture",
            ["-x", "-o", "-l" + id, file],
            env,
          );
          assert.equal(await verify(before, "window"), id);
          const png = readFileSync(file);
          assert.equal(png.readUInt32BE(0), 0x89504e47);
          assert.ok(png.length < 8_000_000);
          return png;
        } finally {
          rmSync(file, { force: true });
        }
      },
      async close(text = before) {
        await verify(text, "close");
        rmSync(folder, { recursive: true, force: true });
      },
    };
  } catch (e) {
    if (!opened) rmSync(folder, { recursive: true, force: true });
    else console.error("Left the temporary test document untouched:", doc);
    throw e;
  }
}
module.exports = { openEditor };
