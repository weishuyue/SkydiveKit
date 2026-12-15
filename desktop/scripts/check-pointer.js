const ffi = require("koffi");
const assert = require("node:assert/strict");
const lib = ffi.load(
  "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
);
const hit = lib.func(
  "int AXUIElementCopyElementAtPosition(void *, float, float, _Out_ void **)",
);
const pid = lib.func("int AXUIElementGetPid(void *, _Out_ int *)");
const root = lib.func("void *AXUIElementCreateSystemWide(void)");
const release = lib.func("void CFRelease(void *)");
const position = ffi.struct("CheckPoint", { x: "double", y: "double" });
const create = lib.func("void *CGEventCreate(void *)");
const locate = lib.func("CGEventGetLocation", position, ["void *"]);
function pointer() {
  const event = create(null);
  try {
    const { x, y } = locate(event);
    return { x: Math.round(x), y: Math.round(y) };
  } finally {
    release(event);
  }
}
// Playwright can emulate document.hasFocus(). Ask macOS independently.
function frontmost(owner) {
  const pid = require("node:child_process").execFileSync(
    "/usr/bin/osascript",
    [
      "-l",
      "JavaScript",
      "-e",
      'ObjC.import("AppKit"); $.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier',
    ],
    {
      encoding: "utf8",
      env: { PATH: "/usr/bin:/bin", HOME: process.env.HOME },
    },
  );
  return Number(pid.trim()) === owner;
}
function verify(point, owner) {
  assert.ok(frontmost(owner), "Chrome lost macOS foreground focus.");
  const desktop = root(),
    target = [null],
    id = [0];
  try {
    assert.equal(hit(desktop, point.x, point.y, target), 0);
    assert.equal(pid(target[0], id), 0);
    assert.equal(id[0], owner, "Not the isolated Chrome window.");
    assert.deepEqual(pointer(), point);
  } finally {
    if (target[0]) release(target[0]);
    release(desktop);
  }
}
const trusted = lib.func("bool AXIsProcessTrusted(void)");
module.exports = { pointer, verify, frontmost, trusted };
