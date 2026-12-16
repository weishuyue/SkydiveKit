const test = require("node:test");
const assert = require("node:assert/strict");
const { createAdapter } = require("../app/controls/mac");

// Synthetic Core Foundation and AX objects only. Never query the desktop.
function fixture(t) {
  const point = (x, y) => ({ kind: 1, pair: [x, y] });
  const size = (w, h) => ({ kind: 2, pair: [w, h] });
  const pid = process.pid + 1;
  const win = {
    pid,
    AXRole: "AXWindow",
    AXTitle: "private window",
    AXPosition: point(-800, 0),
    AXSize: size(800, 600),
    AXChildren: [],
  };
  const app = { pid, AXFrontmost: true, AXHidden: false, AXFocusedWindow: win };
  const desktop = { AXFocusedApplication: app };
  const state = { trusted: true, app, win, performed: [], reads: [], hits: [] };
  function add(overrides = {}) {
    const el = {
      pid,
      AXRole: "AXButton",
      AXTitle: "Save",
      AXWindow: win,
      AXEnabled: true,
      AXPosition: point(-750 + 100 * win.AXChildren.length, 75.5),
      AXSize: size(80, 30),
      actions: ["AXPress"],
      ...overrides,
    };
    win.AXChildren.push(el);
    return el;
  }
  const button = add();
  const refs = new Map();
  function retain(ref) {
    refs.set(ref, (refs.get(ref) || 0) + 1);
    return ref;
  }
  function put(out, value) {
    if (value == null) return -25205;
    out[0] = retain(value);
    return 0;
  }
  const api = {
    CFGetTypeID: (ref) =>
      Array.isArray(ref) ? "array" : ref.kind ? "value" : typeof ref,
    AXUIElementGetTypeID: () => "object",
    CFArrayGetTypeID: () => "array",
    CFBooleanGetTypeID: () => "boolean",
    CFStringGetTypeID: () => "string",
    AXValueGetTypeID: () => "value",
    CFBooleanGetValue: (flag) => flag.valueOf(),
    CFStringCreateWithCString: (_, name) => retain(name),
    CFStringGetLength: (text) => text.length,
    CFStringGetCString: (text, buf) => buf.write(text) > 0,
    CFArrayCreate: (_, keys) => retain(keys),
    CFArrayGetCount: (list) => list.length,
    CFArrayGetValueAtIndex: (list, i) => list[i],
    CFEqual: (a, b) => a === b,
    CFRetain: retain,
    CFRelease(ref) {
      const n = refs.get(ref);
      if (n === 1) refs.delete(ref);
      else refs.set(ref, n - 1);
    },
    AXValueGetValue(ref, kind, out) {
      if (ref.kind !== kind) return false;
      out.set(ref.pair);
      return true;
    },
    AXIsProcessTrusted: () => state.trusted,
    AXUIElementCreateSystemWide: () => retain(desktop),
    AXUIElementCreateApplication(id) {
      state.created = id;
      return retain(app);
    },
    AXUIElementSetMessagingTimeout(el, seconds) {
      if (el === desktop) return 1;
      if (seconds <= 0.04) return 0;
      if (el.AXRole !== "AXButton" || seconds !== 0.25) return 1;
      state.pressTimeoutFor = el;
      return state.rejectTimeout ? 1 : 0;
    },
    AXUIElementGetPid(el, out) {
      out[0] = el.pid;
      return 0;
    },
    AXUIElementCopyAttributeValue(el, key, out) {
      state.onFocus?.();
      if (state.focusError) return state.focusError;
      if (key === "AXFocusedUIElement" && state.fieldError)
        return state.fieldError;
      return put(out, el[key]);
    },
    AXUIElementCopyMultipleAttributeValues(el, keys, _, out) {
      state.reads.push({ el, keys });
      return put(
        out,
        keys.map((key) => el[key]),
      );
    },
    AXUIElementCopyAttributeValues(el, key, start, limit, out) {
      return put(out, el[key]?.slice(start, start + limit));
    },
    AXUIElementCopyElementAtPosition(_, x, y, out) {
      state.hits.push([x, y]);
      return put(
        out,
        state.overlay ||
          win.AXChildren.find((el) => {
            const [left, top] = el.AXPosition.pair,
              [width, height] = el.AXSize.pair;
            return left + width / 2 === x && top + height / 2 === y;
          }),
      );
    },
    AXUIElementCopyActionNames: (el, out) => put(out, el.actions),
    AXUIElementPerformAction(el, name) {
      state.performed.push([el, name]);
      return state.result || 0;
    },
  };
  const adapter = createAdapter({
    func: (proto) => api[proto.match(/(\w+)\(/)[1]],
  });
  t.after(() => {
    adapter.dispose();
    assert.equal(refs.size, 0, "all copied and retained references released");
  });
  return Object.assign(state, adapter, { button, add });
}

function target(ax) {
  const { window, controls } = ax.snapshot();
  return { window, control: controls[0] };
}

test("macOS returns stable opaque IDs and absolute logical coordinates", (t) => {
  const ax = fixture(t);
  const first = target(ax);
  assert.deepEqual(target(ax), first);
  assert.deepEqual(first.control, {
    id: first.control.id,
    role: "button",
    name: "Save",
    x: -750,
    y: 75.5,
    width: 80,
    height: 30,
  });
  assert.doesNotMatch(JSON.stringify(first), /private window/);
  assert.deepEqual(ax.hits[0], [-710, 90.5]);
  assert.equal(ax.matches(first), true);
  assert.deepEqual(ax.performed, []);
  assert.equal(ax.press(first), true);
  assert.deepEqual(ax.performed, [[ax.button, "AXPress"]]);
  assert.equal(ax.press(first), false);
  assert.deepEqual(target(ax), first);
  ax.dispose();
  assert.equal(ax.press(first), false);
});

test("only a verified native button press has a longer response budget", (t) => {
  const ax = fixture(t);
  const request = target(ax);
  assert(ax.matches(request));
  assert.equal(ax.pressTimeoutFor, undefined);
  ax.rejectTimeout = true;
  assert.equal(ax.press(request), false);
  assert.equal(ax.pressTimeoutFor, ax.button);
  assert.deepEqual(ax.performed, []);
});

test("macOS omits sensitive labels, fields, hidden and off-window controls", (t) => {
  const ax = fixture(t);
  const field = ax.add({
    AXRole: "AXTextField",
    AXValue: "private",
    AXChildren: [ax.button],
  });
  ax.add({ AXHidden: true });
  ax.add({ AXEnabled: false });
  ax.add({ AXTitle: "sk-private" });
  ax.add({ AXTitle: "Bearer abc" });
  ax.add({ AXWindow: { ...ax.win } });
  ax.add({ AXTitle: "Off screen", AXPosition: { kind: 1, pair: [1000, 0] } });
  assert.deepEqual(
    ax.snapshot().controls.map((c) => c.name),
    ["Save"],
  );
  for (const { el, keys } of ax.reads) {
    assert.ok(!keys.includes("AXValue"));
    if (el === field || el === ax.win) assert.ok(!keys.includes("AXTitle"));
  }
});

test("macOS rejects stale data, other windows, overlays and unsupported actions", (t) => {
  const ax = fixture(t);
  const request = target(ax);
  for (const key of Object.keys(request.control)) {
    const control = { ...request.control, [key]: "changed" };
    assert.equal(ax.press({ ...request, control }), false);
  }
  for (const [obj, key, value] of [
    [ax, "trusted", false],
    [ax.app, "pid", process.pid],
    [ax.app, "AXFrontmost", false],
    [ax.app, "AXHidden", true],
    [ax.app, "AXFocusedWindow", { ...ax.win }],
    [ax.win, "AXMinimized", true],
    [ax.button, "AXTitle", "Send"],
    [ax.button, "AXHidden", true],
    [ax.button, "AXEnabled", false],
    [ax.button, "AXRole", "AXLink"],
    [ax.button, "actions", []],
    [ax.button.AXPosition.pair, 0, -749],
    [ax.button.AXSize.pair, 1, 31],
    [ax, "overlay", { ...ax.button }],
  ]) {
    const old = obj[key];
    obj[key] = value;
    assert.equal(ax.matches(request), false, key);
    assert.equal(ax.press(request), false, key);
    obj[key] = old;
  }
  assert.deepEqual(ax.performed, []);
});

test("macOS distinguishes replacement controls and invalidates failed observations", (t) => {
  const ax = fixture(t);
  const first = target(ax);
  ax.win.AXChildren[0] = { ...ax.button };
  const next = target(ax);
  assert.equal(next.window, first.window);
  assert.notEqual(next.control.id, first.control.id);
  assert.equal(ax.press(first), false);
  assert.equal(ax.matches(next), true);
  ax.trusted = false;
  assert.equal(ax.snapshot(), null);
  ax.trusted = true;
  assert.equal(ax.press(next), false);
  assert.deepEqual(ax.performed, []);
});

test("macOS accepts a caption only as a direct child of its control", (t) => {
  const ax = fixture(t);
  const request = target(ax);
  ax.overlay = { pid: ax.app.pid, AXRole: "AXStaticText", AXParent: ax.button };
  assert.equal(ax.matches(request), true);
  ax.overlay.AXRole = "AXLink";
  assert.equal(ax.matches(request), false);
  ax.overlay.AXRole = "AXImage";
  ax.overlay.AXParent = { ...ax.button };
  assert.equal(ax.matches(request), false);
  assert.deepEqual(ax.performed, []);
});

test("macOS stops after cancellation or lost focus at the last check, never retries a timeout", (t) => {
  const ax = fixture(t);
  const request = target(ax);
  const signal = { aborted: false };
  let n = 0;
  ax.onFocus = () => {
    if (++n === 2) signal.aborted = true;
  };
  assert.equal(ax.press({ ...request, signal }), false);
  n = 0;
  ax.onFocus = () => {
    if (++n === 2) ax.app.AXFrontmost = false;
  };
  assert.equal(ax.press(request), false);
  assert.deepEqual(ax.performed, []);
  ax.app.AXFrontmost = true;
  ax.result = -25204;
  assert.equal(ax.press(request), false);
  assert.equal(ax.press(request), false);
  assert.equal(ax.performed.length, 1);
});

test("macOS limits traversal and never presses non-buttons", (t) => {
  const ax = fixture(t);
  ax.button.AXRole = "AXLink";
  for (let i = 0; i < 400; i++) ax.add({ AXRole: "AXStaticText" });
  const request = target(ax);
  assert.equal(request.control.role, "link");
  assert.equal(
    ax.reads.filter(({ keys }) => keys.includes("AXSubrole")).length,
    256,
  );
  assert.equal(ax.matches(request), true);
  assert.equal(ax.press(request), false);
  assert.deepEqual(ax.performed, []);
});

test("macOS accepts a locally verified front PID only when AX returns no value", (t) => {
  const ax = fixture(t);
  const frontPid = ax.app.pid;
  assert.equal(ax.snapshot({ frontPid: frontPid + 1 }), null);
  for (const error of [-25204, -25205, -25211]) {
    ax.focusError = error;
    assert.equal(ax.snapshot({ frontPid }), null);
  }
  ax.focusError = -25212;
  for (const invalid of [undefined, process.pid, 0, -1, "15", 2 ** 32]) {
    assert.equal(ax.snapshot({ frontPid: invalid }), null);
  }
  assert.equal(ax.created, undefined);
  assert.equal(ax.snapshot({ frontPid: frontPid + 1 }), null);
  const { window, controls } = ax.snapshot({ frontPid });
  assert.equal(ax.created, frontPid);
  const request = { window, control: controls[0], frontPid };
  assert.equal(ax.matches(request), true);
  assert.equal(ax.focused({ window, frontPid }), true);
  ax.app.AXFrontmost = false;
  assert.equal(ax.matches(request), false);
  assert.equal(ax.press(request), false);
  ax.app.AXFrontmost = true;
  ax.app.AXFocusedWindow = { ...ax.win };
  assert.equal(ax.press(request), false);
  assert.deepEqual(ax.performed, []);
});

test("a new foreground window gets fresh control IDs and invalidates the old ones", (t) => {
  const ax = fixture(t);
  let old = target(ax);
  for (const changeApp of [false, true]) {
    if (changeApp) ax.app.pid++;
    const nextWindow = { ...ax.win, pid: ax.app.pid };
    ax.app.AXFocusedWindow = nextWindow;
    ax.button.pid = ax.app.pid;
    ax.button.AXWindow = nextWindow;
    const now = target(ax);
    assert.notEqual(now.window, old.window);
    assert.notEqual(now.control.id, old.control.id);
    assert.equal(ax.focused({ window: now.window }), true);
    assert.equal(ax.matches(now), true);
    assert.equal(ax.matches(old), false);
    assert.equal(ax.press(old), false);
    assert.deepEqual(ax.performed, []);
    old = now;
  }
});

test("a named application must own the focused window on the requested display", (t) => {
  const ax = fixture(t),
    frontPid = ax.app.pid;
  const bounds = { x: -1000, y: -50, width: 1000, height: 800 };
  const expected = { pid: frontPid, bounds };
  const result = ax.snapshot({ frontPid, expected });
  assert.ok(result.window);
  assert.deepEqual(Object.keys(result).sort(), ["controls", "window"]);
  assert.equal(ax.focused({ frontPid, window: result.window }), true);
  ax.win.AXPosition.pair[0] += 1;
  assert.equal(ax.focused({ frontPid, window: result.window }), false);
  ax.win.AXPosition.pair[0] = 100;
  assert.equal(ax.snapshot({ frontPid }).window, result.window);
  assert.equal(
    ax.focused({ frontPid, window: result.window, expected }),
    false,
  );
  ax.win.AXPosition.pair[0] = -799;
  assert.equal(ax.snapshot({ expected }), null);
  for (const bad of [
    { ...expected, pid: frontPid + 1 },
    { ...expected, bounds: { ...bounds, x: 0 } },
    { ...expected, bounds: { ...bounds, width: 601 } },
    { ...expected, bounds: { ...bounds, height: 100 } },
    { ...expected, bounds: { ...bounds, width: Infinity } },
  ])
    assert.equal(ax.snapshot({ frontPid, expected: bad }), null);
  assert.equal(ax.focused({ frontPid, window: result.window }), false);
  assert.deepEqual(ax.performed, []);
});

function windowLookup(t) {
  const ax = fixture(t);
  const target = {
    ...ax.win,
    AXTitle: "未公开 · 海棠 Calendar",
    AXChildren: [],
  };
  ax.app.AXWindows = [ax.win, target];
  const args = {
    frontPid: ax.app.pid,
    pids: [ax.app.pid],
    bounds: { x: -900, y: -30, width: 900, height: 800 },
    query: "海棠   calendar",
  };
  return { ax, target, args };
}
test("local title lookup keeps the window private, raises once and requires an independent focus check", (t) => {
  const { ax, target, args } = windowLookup(t);
  const found = ax.findWindow(args);
  assert.equal(found.status, "found");
  assert.equal(found.pid, ax.app.pid);
  assert.deepEqual(Object.keys(found).sort(), ["pid", "status", "window"]);
  assert.ok(!JSON.stringify(found).includes("海棠"));
  const request = { ...args, window: found.window };
  assert.equal(ax.raiseWindow(request), true);
  assert.deepEqual(ax.performed, [[target, "AXRaise"]]);
  assert.equal(ax.focused(request), false);
  ax.app.AXFocusedWindow = target;
  assert.equal(ax.focused(request), true);
  assert.equal(ax.raiseWindow(request), false);
  const expected = { pid: found.pid, bounds: args.bounds, title: args.query };
  assert.ok(ax.focused({ ...request, expected }));
  assert.equal(
    ax.snapshot({ frontPid: args.frontPid, expected }).window,
    found.window,
  );
  assert.ok(ax.focused({ ...request, expected }));
  target.AXTitle += " new tab";
  assert.equal(ax.focused({ ...request, expected }), false);
  assert.equal(ax.performed.length, 1);
});
test("ambiguous, missing, minimized and off-display windows cannot be raised by title", (t) => {
  const { ax, target, args } = windowLookup(t);
  ax.app.AXWindows.push({ ...target });
  assert.equal(ax.findWindow(args).status, "ambiguous");
  ax.app.AXWindows.pop();
  assert.equal(ax.findWindow({ ...args, query: "unknown" }).status, "missing");
  assert.equal(
    ax.findWindow({ ...args, bounds: { ...args.bounds, x: 0 } }).status,
    "missing",
  );
  target.AXMinimized = true;
  assert.equal(ax.findWindow(args).status, "missing");
  assert.equal(ax.findWindow({ ...args, query: " " }), null);
  assert.deepEqual(ax.performed, []);
});
test("replacement, duplicate, title change, cancellation, focus loss and an AX timeout never cause a second raise", (t) => {
  for (const reason of [
    "replacement",
    "duplicate",
    "rename",
    "cancel",
    "focus",
    "timeout",
  ]) {
    const { ax, target, args } = windowLookup(t);
    const request = { ...args, window: ax.findWindow(args).window };
    if (reason === "replacement") ax.app.AXWindows[1] = { ...target };
    if (reason === "duplicate") ax.app.AXWindows.push({ ...target });
    if (reason === "rename") target.AXTitle += " edited";
    if (reason === "cancel") request.signal = AbortSignal.abort();
    if (reason === "focus") request.frontPid++;
    if (reason === "timeout") ax.result = -25204;
    assert.equal(ax.raiseWindow(request), false, reason);
    assert.equal(ax.raiseWindow(request), false, reason);
    assert.equal(ax.performed.length, reason === "timeout" ? 1 : 0);
  }
});
function rememberWindow(t) {
  const { ax, target, args } = windowLookup(t);
  const initial = ax.snapshot(args);
  assert.ok(ax.pinWindow({ ...args, window: initial.window }));
  assert.equal(ax.pinWindow({ ...args, window: initial.window }), false);
  ax.win.AXTitle = target.AXTitle; // Tab switch makes both titles identical.
  ax.app.AXFocusedWindow = target;
  assert.ok(ax.snapshot(args));
  return {
    ax,
    target,
    lookup: {
      ...args,
      source: args.frontPid,
      original: true,
      query: undefined,
    },
  };
}
test("a turn can return once to the exact original window despite a changed or duplicate title", (t) => {
  const { ax, lookup } = rememberWindow(t);
  const match = ax.findWindow(lookup);
  assert.deepEqual(Object.keys(match).sort(), ["pid", "status", "window"]);
  assert.equal(match.status, "found");
  const request = { ...lookup, window: match.window };
  assert.ok(ax.raiseWindow(request));
  assert.deepEqual(ax.performed, [[ax.win, "AXRaise"]]);
  ax.app.AXFocusedWindow = ax.win;
  assert.equal(ax.focused(request), true);
  assert.equal(ax.raiseWindow(request), false);
  assert.equal(ax.findWindow(lookup), null);
});
test("the original window cannot be replaced, redirected to another screen or reused after a reset", (t) => {
  for (const reason of [
    "reset",
    "replacement",
    "source",
    "focus",
    "minimized",
    "offscreen",
    "cancel",
  ]) {
    const { ax, lookup } = rememberWindow(t);
    if (reason === "reset") {
      ax.dispose();
      assert.ok(ax.snapshot(lookup));
    }
    if (reason === "replacement") ax.app.AXWindows[0] = { ...ax.win };
    if (reason === "source") lookup.source++;
    if (reason === "focus") ax.app.AXFocusedWindow = ax.win;
    if (reason === "minimized") ax.win.AXMinimized = true;
    if (reason === "offscreen") lookup.bounds.x = 100;
    if (reason === "cancel") lookup.signal = AbortSignal.abort();
    assert.notEqual(ax.findWindow(lookup)?.status, "found", reason);
    assert.deepEqual(ax.performed, []);
  }
});
test("an original window must still be the same object after activation", (t) => {
  const { ax, lookup } = rememberWindow(t);
  const { window } = ax.findWindow(lookup);
  ax.app.AXWindows[0] = { ...ax.win };
  assert.equal(ax.raiseWindow({ ...lookup, window }), false);
  assert.deepEqual(ax.performed, []);
});
test("a focused window behind a system transition is not ready for another action", (t) => {
  const ax = fixture(t);
  const frontPid = ax.app.pid;
  const { window } = ax.snapshot({ frontPid });
  const opts = {
    window,
    frontPid,
    expected: {
      pid: frontPid,
      bounds: { x: -900, y: -30, width: 900, height: 800 },
    },
  };
  ax.overlay = { pid: frontPid + 1 };
  assert.equal(ax.presentWindow(opts), "covered");
  ax.overlay = { pid: frontPid, AXWindow: { ...ax.win } };
  assert.equal(ax.presentWindow(opts), false);
  ax.overlay = ax.button;
  assert.equal(ax.presentWindow(opts), true);
  ax.app.AXFocusedWindow = { ...ax.win };
  assert.equal(ax.presentWindow(opts), false);
  assert.deepEqual(ax.performed, []);
});
function typingFixture(t) {
  const ax = fixture(t);
  const field = ax.add({
    AXRole: "AXTextField",
    AXSelectedTextRange: { kind: 4, pair: [3n, 2n] },
    AXValue: "never read",
    AXSelectedText: "private",
  });
  ax.app.AXFocusedUIElement = field;
  const frontPid = ax.app.pid;
  const snapshot = () => ax.snapshot({ frontPid, trackInput: true });
  const request = {
    frontPid,
    bounds: { x: -900, y: -30, width: 900, height: 800 },
    offset: 0,
  };
  return { ax, field, snapshot, request };
}
test("Mac text targeting tracks the field and selection across chunks without reading or exporting values", (t) => {
  const { ax, field, snapshot, request } = typingFixture(t);
  const snap = snapshot();
  assert.deepEqual(Object.keys(snap).sort(), ["controls", "window"]);
  request.window = snap.window;
  assert.equal(ax.typingTarget(request), "range");
  assert.equal(ax.typingTarget({ ...request, offset: 3 }), "pending");
  field.AXSelectedTextRange.pair = [6n, 0n];
  assert.equal(ax.typingTarget({ ...request, offset: "中🌷".length }), "range");
  assert.equal(ax.typingTarget(request), false);
  for (const { keys } of ax.reads)
    assert.ok(!keys.includes("AXValue") && !keys.includes("AXSelectedText"));
  assert.ok(!JSON.stringify(snap).includes("private"));
});
test("a different field, moved caret, secure field or loss of access cannot inherit a reviewed target", (t) => {
  for (const reason of [
    "replace",
    "range",
    "secure",
    "protected",
    "disabled",
    "owner",
    "window",
    "missing",
    "timeout",
    "cancel",
    "offscreen",
  ]) {
    const { ax, field, snapshot, request } = typingFixture(t);
    request.window = snapshot().window;
    if (reason === "replace") ax.app.AXFocusedUIElement = { ...field };
    if (reason === "range") field.AXSelectedTextRange.pair = [3n, 0n];
    if (reason === "secure") field.AXSubrole = "AXSecureTextField";
    if (reason === "protected") field.AXProtectedContent = true;
    if (reason === "disabled") field.AXEnabled = false;
    if (reason === "owner") field.pid++;
    if (reason === "window") field.AXWindow = { ...ax.win };
    if (reason === "missing") delete ax.app.AXFocusedUIElement;
    if (reason === "timeout") ax.fieldError = -25204;
    if (reason === "cancel") request.signal = AbortSignal.abort();
    if (reason === "offscreen") request.bounds.x = 0;
    assert.equal(ax.typingTarget(request), false, reason);
    assert.deepEqual(ax.performed, []);
  }
});
test("a browser can expose its focused field on the first application role query", (t) => {
  const { ax, field, snapshot, request } = typingFixture(t);
  let queries = 0;
  delete ax.app.AXFocusedUIElement;
  Object.defineProperty(ax.app, "AXRole", {
    get() {
      queries++;
      ax.app.AXFocusedUIElement = field;
      return "AXApplication";
    },
  });
  ax.snapshot();
  assert.equal(queries, 0);
  request.window = snapshot().window;
  assert.equal(ax.typingTarget(request), "range");
  ax.app.AXFocusedUIElement = { ...field };
  assert.equal(ax.typingTarget(request), false);
  assert.equal(queries, 1);
});
test("only a missing field can be refined at the end of the first scan", (t) => {
  const { ax, field, snapshot, request } = typingFixture(t);
  let reads = 0;
  Object.defineProperty(ax.app, "AXFocusedUIElement", {
    get: () => (++reads === 1 ? undefined : field),
  });
  request.window = snapshot().window;
  assert.equal(reads, 2);
  assert.equal(ax.typingTarget(request), "range");
  request.window = snapshot().window;
  assert.equal(reads, 4);
  ax.fieldError = -25204;
  request.window = snapshot().window;
  ax.fieldError = 0;
  assert.equal(ax.typingTarget(request), false);
  assert.equal(reads, 4);
});
test("a limited app is distinguished from a timeout and must keep the same verification scope", (t) => {
  const { ax, field, snapshot, request } = typingFixture(t);
  delete field.AXSelectedTextRange;
  request.window = snapshot().window;
  assert.equal(ax.typingTarget(request), "field");
  ax.fieldError = -25212;
  assert.equal(ax.typingTarget(request), false);
  request.window = snapshot().window;
  assert.equal(ax.typingTarget(request), "window");
  ax.fieldError = 0;
  assert.equal(ax.typingTarget(request), false);
  ax.fieldError = -25204;
  request.window = snapshot().window;
  assert.equal(ax.typingTarget(request), false);
});

test("leaving a display invalidates the source snapshot without losing the pinned window", (t) => {
  const { ax, target, args } = windowLookup(t);
  const initial = ax.snapshot(args);
  const source = { ...args, window: initial.window };
  assert.ok(ax.pinWindow({ ...source, leave: true }));
  assert.equal(ax.focused(source), false);
  ax.app.AXFocusedWindow = target;
  assert.ok(ax.snapshot(args));
  const match = ax.findWindow({
    ...args,
    source: args.frontPid,
    original: true,
    query: undefined,
  });
  assert.equal(match.status, "found");
});
