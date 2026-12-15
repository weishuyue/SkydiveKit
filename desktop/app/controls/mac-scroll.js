// Prefer the writable native scrollbar directly under the pointer. Once a
// write is attempted, never synthesize another wheel event for the same step.
function nativeScroll(lib) {
  const bind = (name) => lib.func(name);
  const root = bind("void *AXUIElementCreateSystemWide(void)");
  const hit = bind(
    "int AXUIElementCopyElementAtPosition(void *, float, float, _Out_ void **)",
  );
  const get = bind(
    "int AXUIElementCopyAttributeValue(void *, void *, _Out_ void **)",
  );
  const writable = bind(
    "int AXUIElementIsAttributeSettable(void *, void *, _Out_ bool *)",
  );
  const set = bind("int AXUIElementSetAttributeValue(void *, void *, void *)");
  const timeout = bind("int AXUIElementSetMessagingTimeout(void *, float)");
  const equal = bind("bool CFEqual(void *, void *)");
  const release = bind("void CFRelease(void *)");
  const string = bind(
    "void *CFStringCreateWithCString(void *, const char *, uint32_t)",
  );
  const make = bind("void *CFNumberCreate(void *, int, const double *)");
  const type = bind("unsigned long CFGetTypeID(void *)");
  const number = bind("unsigned long CFNumberGetTypeID(void)")();
  const readNumber = bind("bool CFNumberGetValue(void *, int, _Out_ double *)");
  return (dy, point) => {
    if (!point || !dy) return false;
    const refs = [];
    const own = (ref) => {
      if (ref) refs.push(ref);
      return ref;
    };
    const key = (text) => own(string(null, text, 0x08000100));
    const read = (obj, name) => {
      if (!obj) return null;
      const out = [null];
      return get(obj, key(name), out) === 0 ? own(out[0]) : null;
    };
    const value = (bar) => {
      const n = read(bar, "AXValue"),
        out = [0];
      return n && type(n) === number && readNumber(n, 13, out) ? out[0] : NaN;
    };
    const deadline = performance.now() + 230;
    try {
      const desktop = own(root());
      const atPointer = () => {
        const out = [null];
        return hit(desktop, point.x, point.y, out) === 0 ? own(out[0]) : null;
      };
      const focused = () => {
        const app = read(desktop, "AXFocusedApplication");
        if (!app || timeout(app, 0.05)) return null;
        return read(app, "AXFocusedWindow");
      };
      const start = atPointer();
      if (!start) return false;
      timeout(start, 0.05);
      const window = read(start, "AXWindow");
      const active = focused();
      if (!window || !active || !equal(window, active)) return false;
      let node = start;
      for (
        let depth = 0;
        node && depth < 12 && performance.now() < deadline;
        depth++
      ) {
        if (timeout(node, 0.05)) return false;
        const role = read(node, "AXRole");
        if (!role || equal(role, key("AXWindow"))) return false;
        if (equal(role, key("AXScrollArea"))) {
          const bar = read(node, "AXVerticalScrollBar");
          const can = [false],
            attr = key("AXValue");
          if (
            !bar ||
            timeout(bar, 0.05) ||
            writable(bar, attr, can) !== 0 ||
            !can[0]
          )
            return false;
          const prior = value(bar);
          if (!(prior >= 0 && prior <= 1)) return false;
          const next = Math.max(0, Math.min(1, prior + dy / 2400));
          const current = atPointer(),
            win = focused(),
            owner = read(bar, "AXWindow");
          if (
            !current ||
            !equal(current, start) ||
            !win ||
            !equal(win, window) ||
            !owner ||
            !equal(owner, window) ||
            value(bar) !== prior ||
            performance.now() > deadline
          )
            throw Error("Paused · The target changed. Ask again.");
          if (prior === next) return true;
          const desired = own(make(null, 13, new Float64Array([next])));
          if (
            !desired ||
            set(bar, attr, desired) !== 0 ||
            !((value(bar) - prior) * dy > 0)
          )
            throw Error(
              "No visible change. Check the result before continuing.",
            );
          return true;
        }
        node = read(node, "AXParent");
      }
      return false;
    } finally {
      for (const ref of refs.reverse()) release(ref);
    }
  };
}
module.exports = { nativeScroll };
