// Worker only. AX identities are retained locally. No window titles, field
// contents, AXValue attributes or native pointers leave this adapter.
const { randomUUID } = require("node:crypto");
const { cleanName } = require("./map");

const roles = new Map([
  ["AXButton", "button"],
  ["AXLink", "link"],
  ["AXCheckBox", "checkbox"],
  ["AXTab", "tab"],
  ["AXTabButton", "tab"],
  ["AXRadioButton", "radio"],
  ["AXMenuItem", "menuitem"],
  ["AXSwitch", "switch"],
]);
const containers = new Set([
  "AXGroup",
  "AXToolbar",
  "AXWebArea",
  "AXScrollArea",
  "AXSplitGroup",
  "AXTabGroup",
  "AXRadioGroup",
  "AXSheet",
  "AXDrawer",
  "AXPopover",
  "AXList",
  "AXTable",
  "AXOutline",
  "AXRow",
  "AXCell",
  "AXGrid",
  "AXMenu",
]);
const fields = ["id", "role", "name", "x", "y", "width", "height"];
const same = (a, b) => fields.every((key) => a[key] === b?.[key]);

function createAdapter(lib) {
  const bind = (prototype) => lib.func(prototype);
  const trusted = bind("bool AXIsProcessTrusted(void)");
  const system = bind("void *AXUIElementCreateSystemWide(void)");
  const application = bind("void *AXUIElementCreateApplication(int)");
  const getPid = bind("int AXUIElementGetPid(void *, _Out_ int *)");
  const timeout = bind("int AXUIElementSetMessagingTimeout(void *, float)");
  const attribute = bind(
    "int AXUIElementCopyAttributeValue(void *, void *, _Out_ void **)",
  );
  const multiple = bind(
    "int AXUIElementCopyMultipleAttributeValues(void *, void *, uint32_t, _Out_ void **)",
  );
  const children = bind(
    "int AXUIElementCopyAttributeValues(void *, void *, long, long, _Out_ void **)",
  );
  const hit = bind(
    "int AXUIElementCopyElementAtPosition(void *, float, float, _Out_ void **)",
  );
  const actions = bind("int AXUIElementCopyActionNames(void *, _Out_ void **)");
  const perform = bind("int AXUIElementPerformAction(void *, void *)");
  const unbox = bind("bool AXValueGetValue(void *, uint32_t, void *)");
  const retain = bind("void *CFRetain(void *)");
  const release = bind("void CFRelease(void *)");
  const equal = bind("bool CFEqual(void *, void *)");
  const type = bind("unsigned long CFGetTypeID(void *)");
  const bool = bind("bool CFBooleanGetValue(void *)");
  const length = bind("long CFStringGetLength(void *)");
  const makeString = bind(
    "void *CFStringCreateWithCString(void *, const char *, uint32_t)",
  );
  const getString = bind(
    "bool CFStringGetCString(void *, void *, long, uint32_t)",
  );
  const makeArray = bind("void *CFArrayCreate(void *, void **, long, void *)");
  const count = bind("long CFArrayGetCount(void *)");
  const at = bind("void *CFArrayGetValueAtIndex(void *, long)");
  const elementType = bind("unsigned long AXUIElementGetTypeID(void)")();
  const arrayType = bind("unsigned long CFArrayGetTypeID(void)")();
  const stringType = bind("unsigned long CFStringGetTypeID(void)")();
  const booleanType = bind("unsigned long CFBooleanGetTypeID(void)")();
  const valueType = bind("unsigned long AXValueGetTypeID(void)")();
  const utf8 = 0x08000100;

  function string(ref, limit = 96) {
    if (!ref || type(ref) !== stringType || length(ref) > limit) return "";
    const buf = Buffer.alloc(limit * 4);
    if (!getString(ref, buf, buf.length, utf8)) return "";
    const text = buf.toString("utf8", 0, buf.indexOf(0));
    return text.length === length(ref) ? text : "";
  }
  function flag(ref) {
    return ref != null && type(ref) === booleanType ? bool(ref) : null;
  }
  function pid(el) {
    const out = [0];
    return el && type(el) === elementType && !getPid(el, out) ? out[0] : 0;
  }
  function bounds(position, size) {
    // kAXValueTypeCGPoint and kAXValueTypeCGSize both store two CGFloats.
    const point = new Float64Array(2),
      extent = new Float64Array(2);
    if (
      !position ||
      !size ||
      type(position) !== valueType ||
      type(size) !== valueType ||
      !unbox(position, 1, point) ||
      !unbox(size, 2, extent)
    )
      return null;
    const [x, y] = point,
      [width, height] = extent;
    return [x, y, width, height].every(Number.isFinite) &&
      width > 0 &&
      height > 0
      ? { x, y, width, height }
      : null;
  }

  let saved, origin;
  function discardSnapshot() {
    if (!saved) return;
    for (const { el } of saved.items) release(el);
    if (saved.input?.el) release(saved.input.el);
    release(saved.win);
    saved = undefined;
  }

  function dispose() {
    discardSnapshot();
    if (origin) release(origin.win);
    origin = undefined;
  }
  const normalize = (s) =>
    s.normalize("NFC").toLowerCase().replace(/\s+/gu, " ").trim();
  function onDisplay(rect, b) {
    if (!rect || !b || ![b.x, b.y, b.width, b.height].every(Number.isFinite))
      return false;
    const cx = rect.x + rect.width / 2,
      cy = rect.y + rect.height / 2;
    return cx >= b.x && cx < b.x + b.width && cy >= b.y && cy < b.y + b.height;
  }
  function run(
    target,
    press,
    signal,
    frontPid,
    expected,
    lookup,
    trackInput = false,
  ) {
    const reading = target === null;
    const fail = reading ? null : false;
    const previousSnapshot = saved;
    const deadline = performance.now() + (lookup ? 1100 : reading ? 160 : 240);
    const owned = [],
      keys = new Map();
    function check() {
      if (signal?.aborted || performance.now() >= deadline)
        throw Error("AX cancelled");
    }
    function own(ref) {
      if (!ref) throw Error("Missing AX result");
      owned.push(ref);
      return ref;
    }
    function key(name) {
      if (!keys.has(name)) keys.set(name, own(makeString(null, name, utf8)));
      return keys.get(name);
    }
    function copy(fn, el, ...args) {
      check();
      const out = [null];
      if (fn(el, ...args, out)) return null;
      return own(out[0]);
    }
    function read(el, ...names) {
      const id = names.join();
      if (!keys.has(id))
        keys.set(id, own(makeArray(null, names.map(key), names.length, null)));
      const values = copy(multiple, el, keys.get(id), 0);
      if (
        !values ||
        type(values) !== arrayType ||
        count(values) !== names.length
      )
        return [];
      return names.map((_, i) => at(values, i));
    }

    try {
      check();
      if (!trusted()) return fail;
      const desktop = own(system());
      let queryRole = reading && trackInput;
      function focus() {
        check();
        const out = [null];
        const status = attribute(desktop, key("AXFocusedApplication"), out);
        // kAXErrorNoValue is possible with a focused Chrome window.
        // Never substitute on a denial, timeout or mismatched process.
        if (
          status &&
          (status !== -25212 ||
            !Number.isInteger(frontPid) ||
            frontPid <= 0 ||
            frontPid > 0x7fffffff ||
            frontPid === process.pid)
        )
          return null;
        const app = own(status ? application(frontPid) : out[0]);
        const owner = pid(app);
        if ((status || frontPid > 0) && owner !== frontPid) return null;
        // Setting a timeout on the system-wide object changes the entire
        // process. Limit individual application/element calls instead.
        if (owner <= 0 || owner === process.pid || timeout(app, 0.04))
          return null;
        // Chromium publishes web accessibility on demand after a client
        // reads the application's role. Do this once before sampling focus,
        // without changing preferences or reading a field's contents.
        if (queryRole) {
          queryRole = false;
          copy(attribute, app, key("AXRole"));
        }
        const [front, hidden, win] = read(
          app,
          "AXFrontmost",
          "AXHidden",
          "AXFocusedWindow",
        );
        if (
          flag(front) !== true ||
          flag(hidden) !== false ||
          pid(win) !== owner ||
          timeout(win, 0.04)
        )
          return null;
        const [role, minimized, pos, size] = read(
          win,
          "AXRole",
          "AXMinimized",
          "AXPosition",
          "AXSize",
        );
        const rect = bounds(pos, size);
        if (!rect || string(role) !== "AXWindow" || flag(minimized))
          return null;
        return { win, owner, rect, app };
      }
      if (lookup) {
        const { pids, query, bounds: area, window, original } = lookup;
        if (
          !Array.isArray(pids) ||
          !pids.length ||
          pids.length > 128 ||
          (original
            ? !origin || origin.used || !pids.includes(origin.owner)
            : typeof query !== "string" || !query.trim() || query.length > 128)
        )
          return fail;
        // The original AX reference is local to this worker and turn.
        // Neither a title nor a model-supplied PID can substitute for it.
        if (original && !window) {
          const active = focus();
          if (
            !active ||
            lookup.source !== frontPid ||
            active.owner !== saved?.owner ||
            !equal(active.win, saved.win)
          )
            return fail;
        }
        const needle = original ? null : normalize(query);
        let match;
        for (const owner of original ? [origin.owner] : new Set(pids)) {
          check();
          if (
            !Number.isInteger(owner) ||
            owner <= 0 ||
            owner > 0x7fffffff ||
            owner === process.pid
          )
            continue;
          const app = own(application(owner));
          if (timeout(app, 0.04) || pid(app) !== owner) continue;
          const list = copy(children, app, key("AXWindows"), 0, 129);
          if (!list || type(list) !== arrayType) continue;
          if (count(list) > 128) return fail;
          for (let i = 0; i < count(list); i++) {
            const win = at(list, i);
            if (
              pid(win) !== owner ||
              timeout(win, 0.04) ||
              (original && !equal(win, origin.win))
            )
              continue;
            const [role, minimized, pos, size, title] = read(
              win,
              "AXRole",
              "AXMinimized",
              "AXPosition",
              "AXSize",
              "AXTitle",
            );
            if (string(role) !== "AXWindow" || flag(minimized)) continue;
            const rect = bounds(pos, size);
            if (!onDisplay(rect, area)) continue;
            const label = normalize(string(title, 512));
            if (!original && !label.includes(needle)) continue;
            if (match) return window ? false : { status: "ambiguous" };
            match = { owner, win, rect, label };
          }
        }
        check();
        if (!match) return window ? false : { status: "missing" };
        const { owner, win, rect, label } = match;
        if (!window) {
          const id = randomUUID();
          discardSnapshot();
          saved = {
            owner,
            id,
            win: retain(win),
            rect,
            items: [],
            label,
            original,
          };
          return { status: "found", pid: owner, window: id };
        }
        // Re-enumerate after activation. Never raise by title alone, or retry
        // after a timed-out AXRaise. Focus is verified by the caller.
        if (
          saved?.id !== window ||
          saved.raised ||
          saved.original !== original ||
          saved.label !== label ||
          saved.owner !== owner ||
          !equal(saved.win, win) ||
          frontPid !== owner
        )
          return false;
        const active = focus();
        if (active?.owner !== owner) return false;
        saved.raised = true;
        if (original) origin.used = true;
        if (equal(active.win, win)) return true;
        const action = key("AXRaise");
        check();
        return perform(win, action) === 0;
      }
      const active = focus();
      if (!active) return fail;
      const { win, owner, rect } = active;
      // Match a local activation to the actual frontmost window on this
      // display. Neither process IDs nor desktop geometry leave the adapter.
      if (expected) {
        if (
          owner !== expected.pid ||
          frontPid !== owner ||
          !onDisplay(rect, expected.bounds) ||
          (expected.title &&
            (!saved?.label ||
              !saved.label.includes(normalize(expected.title)) ||
              normalize(string(read(win, "AXTitle")[0], 512)) !== saved.label))
        )
          return fail;
      }
      const current = saved && saved.owner === owner && equal(saved.win, win);
      function stillFocused() {
        const latest = focus();
        return (
          latest?.owner === owner &&
          equal(latest.win, win) &&
          Object.keys(rect).every((key) => rect[key] === latest.rect[key])
        );
      }
      function hitControl(el, x, y) {
        // Some AX providers hit the caption/icon inside a control. Do not
        // follow an interactive child, a different process or an overlay.
        const top = copy(hit, desktop, x, y);
        if (!top) return false;
        if (equal(el, top)) return true;
        if (pid(top) !== owner || timeout(top, 0.04)) return false;
        const [kind, parent] = read(top, "AXRole", "AXParent");
        return (
          ["AXStaticText", "AXImage"].includes(string(kind)) &&
          pid(parent) === owner &&
          equal(el, parent)
        );
      }

      // Compare the focus object and CFRange locally. Never ask for the
      // field value, selected text, placeholder, label or document URL.
      function inputFocus() {
        check();
        const output = [null];
        const status = attribute(active.app, key("AXFocusedUIElement"), output);
        // Some browsers expose only an AXWindow. Never downgrade a field
        // that was available earlier or treat a timeout as no field.
        if (status === -25212 || status === -25205) return { windowOnly: true };
        if (status) return null;
        const el = own(output[0]);
        if (pid(el) !== owner || timeout(el, 0.04)) return null;
        const [parent, role, sub, hidden, enabled, protectedContent] = read(
          el,
          "AXWindow",
          "AXRole",
          "AXSubrole",
          "AXHidden",
          "AXEnabled",
          "AXProtectedContent",
        );
        const kind = string(role);
        if (
          !kind ||
          roles.has(kind) ||
          pid(parent) !== owner ||
          !equal(parent, win) ||
          string(sub) === "AXSecureTextField" ||
          flag(hidden) ||
          flag(enabled) === false ||
          flag(protectedContent)
        )
          return null;
        const [range] = read(el, "AXSelectedTextRange");
        if (!range || type(range) !== valueType) return { el, kind };
        // kAXValueCFRangeType is 4. CFIndex is signed and pointer-sized.
        const pair = new BigInt64Array(2);
        if (!unbox(range, 4, pair)) return null;
        const [start, length] = Array.from(pair, Number);
        if (
          ![start, length, start + length].every(
            (n) => Number.isSafeInteger(n) && n >= 0,
          )
        )
          return null;
        return { el, kind, start, length };
      }
      function inspect(el, enqueue) {
        if (pid(el) !== owner || timeout(el, 0.04)) return null;
        const [kind, sub, hidden, enabled] = read(
          el,
          "AXRole",
          "AXSubrole",
          "AXHidden",
          "AXEnabled",
        );
        const role = string(kind),
          subrole = string(sub);
        if (
          flag(hidden) ||
          flag(enabled) === false ||
          subrole === "AXSecureTextField"
        )
          return null;
        if (containers.has(role)) {
          enqueue?.(el);
          return null;
        }
        if (!roles.has(role) || flag(enabled) !== true) return null;
        // Only request labels on known controls. Never visit a field's children.
        const [parent, pos, size, title, description] = read(
          el,
          "AXWindow",
          "AXPosition",
          "AXSize",
          "AXTitle",
          "AXDescription",
        );
        if (pid(parent) !== owner || !equal(win, parent)) return null;
        const box = bounds(pos, size);
        if (!box) return null;
        if (
          box.x < rect.x ||
          box.x + box.width > rect.x + rect.width ||
          box.y < rect.y ||
          box.y + box.height > rect.y + rect.height
        )
          return null;
        const name = cleanName(string(title) || string(description));
        if (!name) return null;
        // System-wide AX hit testing respects z order, including other apps.
        if (!hitControl(el, box.x + box.width / 2, box.y + box.height / 2))
          return null;
        const canonical =
          subrole === "AXSwitch"
            ? "switch"
            : subrole === "AXTabButton"
              ? "tab"
              : roles.get(role);
        return { role: canonical, name, ...box };
      }

      if (!reading) {
        if (!current || saved.used || target?.window !== saved.id) return false;
        if (!press && target.windowOnly) {
          if (!Object.keys(rect).every((key) => rect[key] === saved.rect[key]))
            return false;
          if (target.typing) {
            const input = saved.input;
            const { offset, bounds: area } = target;
            if (
              !input ||
              !Number.isSafeInteger(offset) ||
              offset < 0 ||
              offset > 5000 ||
              frontPid !== owner ||
              !onDisplay(rect, area)
            )
              return false;
            const now = inputFocus();
            if (!now || !stillFocused()) return false;
            if (input.windowOnly || now.windowOnly)
              return input.windowOnly && now.windowOnly ? "window" : false;
            if (!equal(input.el, now.el) || input.kind !== now.kind)
              return false;
            if (input.start === undefined)
              return now.start === undefined ? "field" : false;
            if (now.start === undefined) return false;
            if (!offset)
              return now.start === input.start && now.length === input.length
                ? "range"
                : false;
            if (now.start === input.start + offset && now.length === 0)
              return "range";
            // An app can publish a caret change just after the key event.
            // Never post the text a second time while waiting.
            return now.start >= input.start && now.start < input.start + offset
              ? "pending"
              : false;
          }
          if (target.present) {
            // AppKit can report focus while WindowManager still covers the
            // window during an animation. Check the actual frontmost element.
            const top = copy(
              hit,
              desktop,
              rect.x + rect.width / 2,
              rect.y + rect.height / 2,
            );
            if (pid(top) !== owner) return "covered";
            if (equal(top, win)) return true;
            if (timeout(top, 0.04)) return false;
            const [parent] = read(top, "AXWindow");
            return !!parent && equal(parent, win);
          }
          if (target.pin) {
            if (origin || frontPid !== owner || !onDisplay(rect, target.bounds))
              return false;
            check();
            origin = { owner, win: retain(win) };
            if (target.leave) discardSnapshot();
          }
          return true;
        }
        const item = saved.items.find(({ control }) =>
          same(control, target.control),
        );
        if (!item || (press && item.control.role !== "button")) return false;
        const { el, control } = item;
        const action = key("AXPress");
        if (control.role === "button") {
          const list = copy(actions, el);
          if (!list || type(list) !== arrayType || count(list) > 64)
            return false;
          let supported = false;
          for (let i = 0; i < count(list); i++)
            if (equal(at(list, i), action)) supported = true;
          if (!supported) return false;
        }
        const live = inspect(el);
        if (
          !live ||
          !same({ id: control.id, ...live }, control) ||
          !stillFocused()
        )
          return false;
        // Preserve identity across a fresh snapshot, but never replay an
        // activation, including when the application fails to acknowledge it.
        check();
        if (!press) return true;
        // AppKit can animate a button for longer than the 40 ms read timeout.
        // Budget only the final AXPress separately within the worker deadline.
        if (timeout(el, 0.25)) return false;
        check();
        saved.used = true;
        return perform(el, action) === 0;
      }

      let input = trackInput ? inputFocus() : null;
      const queue = [],
        items = [];
      function enqueue(el) {
        const room = 256 - queue.length;
        if (!room) return;
        const list =
          copy(children, el, key("AXVisibleChildren"), 0, room) ||
          copy(children, el, key("AXChildren"), 0, room);
        if (!list || type(list) !== arrayType) return;
        for (let i = 0; i < Math.min(room, count(list)); i++)
          queue.push(at(list, i));
      }
      enqueue(win);
      for (const el of queue) {
        if (items.length >= 64 || performance.now() > deadline - 30) break;
        const data = inspect(el, enqueue);
        if (!data || items.some((item) => equal(item.el, el))) continue;
        const previous = current
          ? saved.items.find((item) => equal(item.el, el))
          : undefined;
        items.push({
          el,
          control: { id: previous?.control.id ?? randomUUID(), ...data },
        });
      }
      // A renderer may finish publishing focus during the control scan.
      // Only refine a missing field, never replace an initial identity or
      // retry a timeout, hidden field or protected input.
      if (input?.windowOnly) input = inputFocus();
      if (!stillFocused()) return null;
      check();
      const id = current ? saved.id : randomUUID();
      const label = current ? saved.label : undefined;
      discardSnapshot();
      saved = { owner, id, win: retain(win), rect, items, label, raised: true };
      if (input)
        saved.input = input.windowOnly
          ? input
          : { ...input, el: retain(input.el) };
      for (const item of items) retain(item.el);
      return {
        window: id,
        controls: items.map(({ control }) => ({ ...control })),
      };
    } catch {
      return fail;
    } finally {
      if (reading && saved === previousSnapshot) discardSnapshot();
      while (owned.length) release(owned.pop());
    }
  }
  return {
    presentWindow: ({ signal, frontPid, window, expected }) =>
      run(
        { window, windowOnly: true, present: true },
        false,
        signal,
        frontPid,
        expected,
      ),
    pinWindow: ({ signal, frontPid, window, bounds, leave }) =>
      run(
        { window, windowOnly: true, pin: true, bounds, leave },
        false,
        signal,
        frontPid,
      ),
    findWindow: ({
      signal,
      frontPid,
      pids,
      query,
      bounds,
      original = false,
      source,
    }) =>
      run(null, false, signal, frontPid, null, {
        pids,
        query,
        bounds,
        original,
        source,
      }),
    raiseWindow: ({
      signal,
      frontPid,
      pids,
      query,
      bounds,
      window,
      original = false,
    }) =>
      !!window &&
      run({}, false, signal, frontPid, null, {
        pids,
        query,
        bounds,
        window,
        original,
      }),
    snapshot: ({ signal, frontPid, expected, trackInput } = {}) =>
      run(null, false, signal, frontPid, expected, null, trackInput),
    typingTarget: ({ window, signal, frontPid, offset, bounds }) =>
      run(
        { window, windowOnly: true, typing: true, offset, bounds },
        false,
        signal,
        frontPid,
      ),
    focused: ({ window, signal, frontPid, expected }) =>
      run({ window, windowOnly: true }, false, signal, frontPid, expected),
    matches: (target) =>
      run(target ?? {}, false, target?.signal, target?.frontPid),
    press: (target) =>
      run(target ?? {}, true, target?.signal, target?.frontPid),
    dispose,
  };
}

module.exports = { createAdapter };
if (process.platform === "darwin") {
  const lib = require("koffi").load(
    "/System/Library/Frameworks/ApplicationServices.framework/ApplicationServices",
  );
  const adapter = createAdapter(lib);
  process.once("exit", adapter.dispose);
  Object.assign(module.exports, adapter);
}
