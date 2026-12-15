// Real captures never leave the renderer. Return only a marker comparison.
const { app, BrowserWindow, screen, systemPreferences } = require("electron");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { tmpdir } = require("node:os");
const { setTimeout: wait } = require("node:timers/promises");
const dir = fs.mkdtempSync(path.join(tmpdir(), "sky-displays-"));
app.setPath("userData", dir);
fs.writeFileSync(
  path.join(dir, "preferences.json"),
  JSON.stringify({ provider: "deepseek", onboarded: true }),
);
delete process.env.DEEPSEEK_API_KEY;
global.fetch = async () => {
  throw Error("No network expected");
};
require("../app/main");
async function until(check) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await check()) return;
    await wait(50);
  }
  throw Error("Display check timed out.");
}
async function verify() {
  assert.equal(process.platform, "darwin");
  assert.equal(systemPreferences.getMediaAccessStatus("screen"), "granted");
  const displays = screen.getAllDisplays();
  assert.ok(displays.length >= 2, "Connect a second display");
  const windowFor = (file) =>
    BrowserWindow.getAllWindows().find((w) =>
      w.webContents.getURL().endsWith(file + ".html"),
    );
  await until(() => windowFor("bar")?.isVisible());
  const bar = windowFor("bar"),
    overlay = windowFor("overlay");
  const run = (code) => bar.webContents.executeJavaScript(code);
  const marks = displays.map(({ bounds: { x, y, width, height } }, index) => {
    const color = index % 2 ? "#16df41" : "#d419ef";
    const mark = new BrowserWindow({
      width: 160,
      height: 160,
      x: Math.floor(x + width / 2) - 80,
      y: Math.floor(y + height / 2) - 80,
      frame: false,
      backgroundColor: color,
      focusable: false,
      alwaysOnTop: true,
      show: false,
    });
    mark.setIgnoreMouseEvents(true);
    mark.showInactive();
    return mark;
  });
  try {
    for (const [i, d] of displays.entries()) {
      const { x, y } = d.workArea;
      bar.setPosition(x + 80, y + 80);
      await wait(450);
      assert.equal(screen.getDisplayMatching(bar.getBounds()).id, d.id);
      assert.ok(await run("!display && !opening"), "Old stream retained");
      await run("capture()");
      await wait(350);
      const matches = await run(
        "(" + checkMarker.toString() + ")(" + (i % 2) + ")",
      );
      assert.ok(matches, "Wrong display captured");
      await run('sky.send("command","label Display test")');
      await until(() => overlay.isVisible());
      assert.equal(screen.getDisplayMatching(overlay.getBounds()).id, d.id);
      console.log(
        "Verified display",
        i + 1,
        "capture and overlay",
        d.bounds.width,
        d.bounds.height,
      );
      // Leave a capture open to verify the cross-display reset.
      await until(() => run("!busy && !display"));
      await run("capture()");
      assert.ok(await run("!!display && display.active"));
    }
  } finally {
    for (const w of marks) w.destroy();
    await run("release()");
  }
}
async function checkMarker(green) {
  await media("frame");
  const canvas = frameCanvas;
  const [r, g, b] = canvas
    .getContext("2d")
    .getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data;
  return green ? g > 150 && r < 110 && b < 130 : r > 150 && g < 100 && b > 150;
}
app
  .whenReady()
  .then(verify)
  .then(
    () => finish(0),
    (e) => {
      console.error(e.message);
      finish(1);
    },
  );
function finish(code) {
  app.once("will-quit", () => {
    fs.rmSync(dir, { recursive: true, force: true });
    app.exit(code);
  });
  app.quit();
}
