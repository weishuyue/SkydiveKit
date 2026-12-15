const { spawn } = require("node:child_process");
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const fs = require("node:fs");
const { join, basename } = require("node:path");
const { tmpdir } = require("node:os");
delete env.SKYDIVEKIT_CHECK_TMP;
const test = /^check-mac-(app|displays|voice)\.js$/.test(
  basename(process.argv[2] || ""),
);
if (test)
  env.SKYDIVEKIT_CHECK_TMP = fs.mkdtempSync(join(tmpdir(), "sky-test-"));
const child = spawn(
  require("electron"),
  [process.argv[2] || ".", ...process.argv.slice(3)],
  {
    env,
    stdio: "inherit",
  },
);
child.on("close", (code) => {
  process.exitCode = code ?? 1;
  // Chromium may still write cache entries during will-quit.
  if (test)
    fs.rmSync(env.SKYDIVEKIT_CHECK_TMP, {
      recursive: true,
      force: true,
      maxRetries: 3,
    });
});
