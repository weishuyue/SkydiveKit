const { askForAction } = require("./approval");
const { windowChord } = require("../mac-windows");
const { setTimeout: wait } = require("node:timers/promises");
const { controlMap, hints, hit, pointTarget, findLabel } = require("./map");

const uncertain =
  "No visible change. Inspect the next image. Do not repeat this input or assume it worked.";
const changed =
  "The screen changed. Check the result in the new image before continuing.";
const safeKey =
  /^(?:tab|shift\+tab|escape|left|right|up|down|home|end|pageup|pagedown|primary\+[lfta=\-1-9]|ctrl\+(?:shift\+)?tab)$/i;

// A model cannot grant itself permission with a "confirmed" flag or a reply.
// Unknown targets get the same review as explicitly sensitive ones.
function centerButton(step, item) {
  return (
    step.action === "click" &&
    item?.role === "button" &&
    Math.abs(step.x - item.x) <= 1 &&
    Math.abs(step.y - item.y) <= 1
  );
}
function needsReview(step) {
  // A control's name comes from the active app and cannot establish intent.
  if (step.action.includes("click")) return true;
  if (step.action === "press")
    return (
      !safeKey.test(step.text) &&
      !(process.platform === "darwin" && windowChord(step.text))
    );
  return ["record", "copy_region", "type"].includes(step.action);
}
const mutates = (s) =>
  s.action.includes("click") ||
  ["type", "press", "scroll", "open"].includes(s.action);
function signature({ action, x, y, dy, text }, item) {
  if (action.includes("click"))
    return JSON.stringify([
      action,
      ...(item
        ? [item.target.window, item.target.control.id]
        : [Math.round(x / 5), Math.round(y / 5)]),
    ]);
  if (action === "scroll") return JSON.stringify([action, dy]);
  return JSON.stringify([action, text]);
}
const stale = () => {
  throw Error("Paused · The target changed. Ask again.");
};

class Guard {
  constructor({
    access,
    bounds,
    read,
    approve,
    patchMatches,
    showLabel,
    checkWindow,
    reviewMode = () => "all",
    delay = wait,
  }) {
    Object.assign(this, {
      access,
      bounds,
      read,
      approve,
      patchMatches,
      showLabel,
      checkWindow,
      reviewMode,
      delay,
    });
    this.reset();
  }
  reset() {
    this.controller?.abort();
    this.controller = new AbortController();
    this.access.close();
    this.pinnedDisplay = null;
    this.clearObservation();
  }
  clearObservation() {
    this.observation = this.retry = this.cached = this.attempt = null;
    this.unverified = false;
    this.refreshWindow = null;
  }
  get signal() {
    return this.controller.signal;
  }
  map(observation) {
    const bounds = this.bounds();
    if (!bounds) return Promise.resolve([]);
    return this.access
      .run("snapshot", { trackInput: !!observation && !!this.checkWindow?.() })
      .then((s) => {
        if (observation) observation.window = s?.window;
        return controlMap(s, bounds);
      });
  }
  async point(text, language) {
    const target = pointTarget(text, language);
    if (!target) return false;
    const { signal } = this;
    const first = {};
    let item = findLabel(await this.map(first), target);
    // Chrome may publish web controls just after the first AX query. Only
    // refresh an absent label, once, in the same window. Never retry input.
    if (
      item === undefined &&
      first.window &&
      this.checkWindow?.() &&
      !signal.aborted
    ) {
      await this.delay(90);
      if (signal.aborted) return false;
      const next = {};
      item = findLabel(await this.map(next), target);
      if (first.window !== next.window) return false;
    }
    if (
      !item ||
      signal.aborted ||
      !(await this.access.run("matches", item.target)) ||
      signal.aborted
    )
      return false;
    this.showLabel({
      action: "label",
      text: target.label,
      x: item.x,
      y: item.y,
    });
    return true;
  }
  // Start a read only for a command, never for idle live video. Without
  // permission to share labels, model inference starts without waiting for it.
  async observe(frame, share = false) {
    if (!frame) {
      this.observation = null;
      this.access.close();
      return "";
    }
    const current = (this.observation = { frame });
    current.map = this.map(current);
    if (this.refreshWindow) {
      const expected = this.refreshWindow;
      this.refreshWindow = null;
      await current.map;
      if (this.observation !== current || current.window !== expected) stale();
      await this.verifyWindow(current, this.signal);
    }
    if (!share) return "";
    const controls = await current.map;
    return this.observation === current ? hints(controls) : "";
  }
  takeFrame() {
    const cached = this.cached;
    this.cached = null;
    return cached && performance.now() - cached.at < 180 ? cached.frame : null;
  }
  async verifyWindow(observation, signal) {
    await observation.map;
    signal.throwIfAborted();
    // Never export window identities in model hints. Use a local frame
    // comparison if the app supplies no accessibility identity.
    if (observation.window) {
      if (!(await this.access.run("focused", { window: observation.window })))
        stale();
    } else if (
      !this.patchMatches(observation.frame, await this.read(), {
        action: "press",
      })
    )
      stale();
    signal.throwIfAborted();
  }
  async typingTarget(observation, signal, offset) {
    await observation.map;
    for (let attempt = 0; attempt < 7; attempt++) {
      signal.throwIfAborted();
      if (!observation.window || this.observation !== observation) stale();
      const scope = await this.access.run("typingTarget", {
        window: observation.window,
        offset,
        bounds: this.bounds(),
      });
      signal.throwIfAborted();
      if (this.observation !== observation) stale();
      if (["range", "field", "window"].includes(scope)) return scope;
      if (!offset || scope !== "pending" || attempt === 6) stale();
      await this.delay(30);
    }
  }
  async typeReviewed(typing, text, check, write) {
    const { observation, scope, signal } = typing;
    let offset = 0;
    for (const chunk of text.match(/.{1,60}/gsu)) {
      if ((await this.typingTarget(observation, signal, offset)) !== scope)
        stale();
      await check();
      signal.throwIfAborted();
      await write(chunk);
      offset += chunk.length;
      await this.delay(12);
    }
    // Wait for an asynchronous caret update, never replay previously sent input.
    if ((await this.typingTarget(observation, signal, offset)) !== scope)
      stale();
  }
  async before(step, check) {
    const { signal } = this;
    const typing = step.action === "type" && this.checkWindow?.();
    if (typing && !this.observation) {
      const frame = await this.read();
      signal.throwIfAborted();
      if (!frame) stale();
      await this.observe(frame);
    }
    const { observation } = this;
    this.cached = null;
    signal.throwIfAborted();
    if (this.unverified && !observation?.map && mutates(step))
      throw Error("Paused · Waiting for a new screen.");
    const click = step.action.includes("click");
    const verify =
      observation &&
      this.checkWindow?.() &&
      (click || ["type", "scroll", "press", "label"].includes(step.action));
    if (verify) {
      await this.verifyWindow(observation, signal);
      // A web app may rearrange the toolbar while the same window remains
      // focused. A missing window ID already triggered a full-frame check.
      if (step.action === "label" && observation.window) {
        const current = await this.read();
        signal.throwIfAborted();
        if (!this.patchMatches(observation.frame, current, step)) stale();
      }
      await check();
    }
    const item =
      click && step.x != null && observation
        ? hit(await (observation.map ??= this.map()), step.x, step.y)
        : null;
    signal.throwIfAborted();
    if (mutates(step)) {
      this.attempt = signature(step, item);
      if (this.attempt === this.retry)
        throw Error("Paused · That action had no visible effect.");
    }
    // Approval only gates the dialog. Even unattended steps must keep all
    // frame, focus, cancellation and input-target checks.
    if (!needsReview(step)) return {};
    await check();
    const frame = observation?.frame ?? (await this.read());
    if (!observation) this.observation = { frame, map: null };
    signal.throwIfAborted();
    if (!frame) stale();
    const scope = typing
      ? await this.typingTarget(observation, signal, 0)
      : undefined;
    const ask = askForAction(this.reviewMode(), step, item);
    if (ask) {
      if (!(await this.approve({ step, item, frame, signal, scope })))
        throw Object.assign(Error("Action cancelled"), {
          code: "ACTION_CANCELLED",
        });
      signal.throwIfAborted();
      await this.delay(85);
      signal.throwIfAborted();
      await check(true);
      if (verify) await this.verifyWindow(observation, signal);
    }
    // A target must still look as it did in the proposal after confirmation.
    // This also protects unlabelled controls and apps with no accessibility API.
    {
      const now = await this.read();
      signal.throwIfAborted();
      if (!this.patchMatches(frame, now, step)) {
        // Only a changed patch in the same window, before any input or
        // approval, can be re-observed. Never retry a native press.
        if (
          now &&
          verify &&
          observation.window &&
          click &&
          !ask &&
          !this.unverified
        ) {
          await this.verifyWindow(observation, signal);
          await check();
          signal.throwIfAborted();
          this.refreshWindow = observation.window;
          throw Object.assign(
            Error("Paused · The target changed. Ask again."),
            { code: "CLICK_NOT_SENT" },
          );
        }
        stale();
      }
    }
    await check();
    if (typing) return { frame, typing: { observation, scope, signal } };
    if (!item) return { frame };
    if (centerButton(step, item)) {
      // Native activation can await a slow app. Preserve takeover while it runs.
      let paused;
      const poll = setInterval(
        () =>
          Promise.resolve()
            .then(() => check())
            .catch((error) => {
              if (!signal.aborted && !paused) {
                paused = error;
                this.access.close();
              }
            }),
        35,
      );
      let ok;
      try {
        ok = await this.access.run("press", { ...item.target, check });
      } finally {
        clearInterval(poll);
      }
      if (paused) throw paused;
      signal.throwIfAborted();
      // A timed-out activation may have succeeded. Never send a second click.
      if (!ok)
        throw Error(
          "Paused · Couldn’t confirm this button. No second click was sent.",
        );
      return { pressed: true };
    }
    return { frame, target: item.target };
  }
  async recheck({ target, frame }, step) {
    const { signal } = this;
    if (target && !(await this.access.run("matches", target))) stale();
    signal.throwIfAborted();
    const now = await this.read();
    signal.throwIfAborted();
    if (!this.patchMatches(frame, now, step)) stale();
  }
  async after(step, more) {
    if (!mutates(step)) return "";
    const { signal, observation } = this;
    if (!observation) return "";
    const next = async () => {
      signal.throwIfAborted();
      const frame = await this.read();
      signal.throwIfAborted();
      if (!frame) throw Error("No current screen. Paused.");
      return frame;
    };
    let frame = await next();
    // A tab strip or focus ring can redraw before its content on macOS.
    // Use one more frame for DeepSeek after a view change, never repeat input.
    const switching =
      this.checkWindow?.() &&
      (step.action === "open" ||
        (step.action === "press" &&
          (windowChord(step.text) ||
            /^(?:primary\+[1-9a]|ctrl\+(?:shift\+)?tab)$/i.test(step.text))));
    if (switching || frame === observation.frame) {
      await this.delay(120);
      frame = await next();
    }
    this.unverified = frame === observation.frame;
    this.retry = this.unverified ? this.attempt : null;
    this.cached = { frame, at: performance.now() };
    // Another complete call can arrive in this same model response.
    // Keep its baseline, but never reuse the previous control identities.
    const observed = (this.observation = { frame, map: null });
    if (more && !this.unverified && this.checkWindow?.())
      observed.map = this.map(observed);
    return this.unverified
      ? uncertain + (more ? " Remaining actions were skipped." : "")
      : changed;
  }
}
module.exports = { Guard, needsReview, mutates };
