const { accessSync, constants } = require("node:fs");
const path = require("node:path");
function available(file) {
  return (process.env.PATH || "").split(path.delimiter).some((dir) => {
    if (!dir) return false;
    try {
      accessSync(path.join(dir, file), constants.X_OK);
      return true;
    } catch {
      return false;
    }
  });
}
function permissions(
  platform,
  system,
  hypr,
  env = process.env,
  has = available,
) {
  if (platform === "darwin") {
    const mic = system.getMediaAccessStatus("microphone");
    return {
      input: system.isTrustedAccessibilityClient(false) ? "ready" : "allow",
      screen:
        system.getMediaAccessStatus("screen") === "granted" ? "ready" : "allow",
      mic:
        mic === "granted"
          ? "ready"
          : mic === "denied"
            ? "settings"
            : mic === "restricted"
              ? "restricted"
              : "allow",
      detail: "Allow Accessibility to click and type.",
    };
  }
  if (platform === "win32")
    return {
      input: "ready",
      screen: "test",
      mic: "test",
      detail: "Standard apps only. Windows protects elevated windows.",
    };
  const missing = (hypr ? ["hyprctl", "wtype", "wlrctl"] : ["xdotool"]).filter(
    (bin) => !has(bin),
  );
  const unsupported = env.WAYLAND_DISPLAY && !hypr;
  return {
    input: unsupported || missing.length ? "help" : "ready",
    screen: hypr && !has("grim") ? "help" : "test",
    mic: "test",
    detail: unsupported
      ? "Use Hyprland or an X11 session."
      : missing.length
        ? "Install " + missing.join(", ") + " and recheck."
        : hypr
          ? "Hyprland tools found. Use one display."
          : "X11 input via xdotool.",
    screenDetail:
      hypr && !has("grim") ? "Install grim to capture your display." : null,
  };
}
// macOS shows the native prompt once per app identity. After a denial
// only the user can change the switch in Privacy & Security.
async function requestMicrophone(system, openSettings) {
  const status = system.getMediaAccessStatus("microphone");
  if (status === "granted") return;
  if (status === "restricted")
    throw Error("Microphone access is restricted by this Mac’s policy.");
  if (status !== "denied" && (await system.askForMediaAccess("microphone")))
    return;
  if (status === "denied" && openSettings) await openSettings();
  throw Error(
    "Turn on Opensky in System Settings → Privacy & Security → Microphone. Then quit and reopen Opensky.",
  );
}
// Called only for an explicit DSH start. Never stack macOS permission sheets.
async function requestDesktopAccess(
  system,
  openSettings,
  capturer,
  { progress, signal, delay = require("node:timers/promises").setTimeout } = {},
) {
  async function waitForGrant(check) {
    // The DSH parent owns the per-prompt deadline and cancels on stop.
    while (signal && !signal.aborted && !check())
      await delay(650, undefined, { signal });
    signal?.throwIfAborted();
  }
  signal?.throwIfAborted();
  const microphone = system.getMediaAccessStatus("microphone");
  if (microphone === "restricted") return;
  if (microphone !== "granted") {
    progress?.("mic");
    if (microphone === "denied") {
      await openSettings("Microphone");
      if (!signal) return;
      await waitForGrant(
        () => system.getMediaAccessStatus("microphone") === "granted",
      );
    } else if (!(await system.askForMediaAccess("microphone"))) return;
    signal?.throwIfAborted();
  }
  if (!system.isTrustedAccessibilityClient(false)) {
    progress?.("input");
    system.isTrustedAccessibilityClient(true);
    if (!signal) return;
    await waitForGrant(() => system.isTrustedAccessibilityClient(false));
  }
  const screen = system.getMediaAccessStatus("screen");
  if (screen === "granted" || screen === "restricted") return;
  progress?.("screen");
  if (screen === "not-determined") {
    // Trigger the native screen recording prompt without requesting thumbnails.
    try {
      await capturer.getSources({
        types: ["screen"],
        thumbnailSize: { width: 0, height: 0 },
      });
    } catch {
      // macOS may reject enumeration while the user is opening Settings.
    }
  } else if (screen === "denied") await openSettings("ScreenCapture");
  await waitForGrant(() => system.getMediaAccessStatus("screen") === "granted");
}
module.exports = { permissions, requestMicrophone, requestDesktopAccess };
