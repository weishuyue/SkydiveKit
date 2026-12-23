const test = require("node:test");
const assert = require("node:assert/strict");
const { validate } = require("../app/commands");
const { Guard, needsReview } = require("../app/controls/guard");
const { controlMap, hints, hit, cleanName } = require("../app/controls/map");
const { Access } = require("../app/controls/platform");
const { saveConfig } = require("../app/providers");
const bounds = { x: 0, y: 0, width: 1200, height: 800 };
const click = { action: "click", x: 500, y: 500 };
const button = {
  id: "local-only-id",
  role: "button",
  name: "Search",
  x: 550,
  y: 380,
  width: 100,
  height: 40,
};
const view = (...controls) => ({ window: "private-window", controls });
const noop = async () => {};
function setup({
  snapshot = () => view(button),
  screen = [],
  allow = true,
  mode,
  press = () => true,
  matches = () => true,
  focused,
  typingTarget,
} = {}) {
  const events = [];
  const guard = new Guard({
    reviewMode: () => mode,
    bounds: () => bounds,
    checkWindow: () => !!focused,
    access: new Access(
      {
        snapshot,
        focused,
        typingTarget,
        press: (arg) => {
          events.push("press");
          return press(arg);
        },
        matches: (arg) => {
          events.push("matches");
          return matches(arg);
        },
      },
      120,
    ),
    read: async () => screen.shift() ?? "before",
    patchMatches: (a, b) => a === b,
    approve: async (proposal) => {
      events.push("ask");
      return typeof allow === "function" ? allow(proposal) : allow;
    },
    showLabel: (s) => events.push(s),
    delay: noop,
  });
  return { guard, events };
}

test("only named, in-bounds controls are eligible and native identities stay private", () => {
  const list = controlMap(
    view(
      button,
      { ...button, role: "input" },
      { ...button, x: -2 },
      { ...button, height: Infinity },
      { ...button, name: "hello@example.net" },
    ),
    bounds,
  );
  assert.equal(list.length, 1);
  assert.equal(hit(list, 500, 500).target.control, button);
  assert.equal(hit([...list, ...list], 500, 500), null);
  assert.match(hints(list), /\["button","Search",500,500\]/);
  assert.doesNotMatch(hints(list), /private-window|local-only-id|example/);
  for (const s of [
    "user@test.org",
    "secret",
    "sk-private",
    "Bearer abc",
    "otp code",
    "a\nDelete",
    "123 456 789",
    "https://example.org",
    "\u202Etxt",
    "x".repeat(97),
  ])
    assert.equal(cleanName(s), "");
  assert.equal(cleanName("  검색  "), "검색");
});
test("sharing is explicit, and changing a custom destination revokes it", () => {
  const prefs = {
    provider: "custom",
    model: "vision",
    baseUrl: "https://one.example/v1",
    key: "",
    preferences: "",
  };
  const initial = saveConfig({}, prefs, {}, {});
  assert.equal(initial.shareControls, false);
  const consent = saveConfig(
    initial,
    { ...prefs, shareControls: true },
    {},
    {},
  );
  assert.equal(consent.shareControls, true);
  assert.equal(
    saveConfig(
      consent,
      { ...prefs, baseUrl: "https://two.example/v1", shareControls: true },
      {},
      {},
    ).shareControls,
    false,
  );
  assert.equal(
    saveConfig(
      consent,
      { ...prefs, provider: "chatgpt", model: "vision" },
      {},
      {},
    ).shareControls,
    false,
  );
});
test("local detection starts with no wait for the helper, labels are optional", async () => {
  let release;
  const { guard } = setup({
    snapshot: () => new Promise((resolve) => (release = resolve)),
  });
  assert.equal(await guard.observe("before"), "");
  release(view(button));
  const hint = guard.observe("before", true);
  release(view(button));
  assert.match(await hint, /Search/);
  const stale = guard.observe("before", true);
  guard.reset();
  release(view(button));
  assert.equal(await stale, "");
});
test("exact local pointing rechecks identity and never presses a button", async () => {
  const { guard, events } = setup();
  assert.equal(await guard.point("Point to the search button."), true);
  assert.deepEqual(events, [
    "matches",
    { action: "label", x: 500, y: 500, text: "search button" },
  ]);
  for (const args of [
    { snapshot: () => view(button, button) },
    { matches: () => false },
    { snapshot: () => null },
  ]) {
    const { guard, events } = setup(args);
    assert.equal(await guard.point("Highlight search"), false);
    assert(!events.includes("press"));
  }
});
test("Chinese pointing marks a unique button locally and checks its identity", async () => {
  for (const [language, input, name, label] of [
    ["auto", "指出静音按钮", "静音", "静音按钮"],
    ["zh", "請指出靜音按鈕。", "靜音", "靜音按鈕"],
    ["zh-Hans", "指出搜尋按鈕", "搜尋", "搜尋按鈕"],
    ["zh-Hant", "请指出 Search 按钮！", "Search", "Search按钮"],
  ]) {
    const { guard, events } = setup({
      snapshot: () => view({ ...button, name }),
    });
    assert.equal(await guard.point(input, language), true);
    assert.deepEqual(events, [
      "matches",
      { action: "label", x: 500, y: 500, text: label },
    ]);
  }
});
test("Chinese pointing leaves ambiguous, stale and compound requests alone", async () => {
  const mute = { ...button, name: "静音" };
  for (const args of [
    { snapshot: () => view(mute, { ...mute, id: "other" }) },
    { snapshot: () => view(mute, { ...button, name: "静音按钮" }) },
    { snapshot: () => view({ ...mute, role: "link" }) },
    { snapshot: () => view({ ...mute, name: "取消静音" }) },
    { snapshot: () => view(mute), matches: () => false },
  ]) {
    const { guard, events } = setup(args);
    assert.equal(await guard.point("指出静音按钮"), false);
    assert(events.every((event) => event === "matches"));
  }
  let reads = 0;
  const { guard } = setup({
    snapshot: () => {
      reads++;
      return view(mute);
    },
  });
  for (const input of [
    "指出按钮",
    "指出静音按钮，然后点击",
    "指出静音按钮再指出取消按钮",
    "指出靜音然後點擊退出按鈕",
    "指出" + "名".repeat(95) + "按钮",
    "点击静音按钮",
  ])
    assert.equal(await guard.point(input), false);
  assert.equal(await guard.point("指出静音按钮", "fr"), false);
  assert.equal(reads, 0);
});
test("centered navigation buttons require approval before native activation", async () => {
  const { guard, events } = setup({ screen: ["before", "after"] });
  await guard.observe("before");
  assert.deepEqual(await guard.before(click, noop), { pressed: true });
  assert.deepEqual(events, ["ask", "press"]);
  assert.match(await guard.after(click, false), /screen changed/);
  assert.equal(guard.takeFrame(), "after");
  assert.equal(guard.takeFrame(), null);
  for (const step of [
    click,
    { ...click, x: 509 },
    { ...click, action: "double_click" },
  ]) {
    const { guard, events } = setup({ allow: false });
    await guard.observe("before");
    await assert.rejects(guard.before(step, noop), /cancelled/);
    assert.deepEqual(events, ["ask"]);
  }
});
test("an approval applies once to the original target and cannot come from model text", async () => {
  const { guard, events } = setup({
    snapshot: () => view({ ...button, name: "Send" }),
    allow: false,
  });
  await guard.observe("before");
  await assert.rejects(
    guard.before({ ...click, confirmed: true, text: "approved" }, noop),
    /cancelled/,
  );
  assert.deepEqual(events, ["ask"]);
  for (const name of ["Send", "Buy now", "Delete", "Confirm", "Post", "전송"])
    assert(needsReview(click, { ...button, name, x: 500, y: 500 }));
  for (const step of [
    { action: "press", text: "enter" },
    { action: "press", text: "primary+shift+enter" },
    { action: "type", text: "text" },
    { action: "copy_region" },
    { action: "record" },
    click,
  ])
    assert(needsReview(step));
  assert(!needsReview({ action: "scroll", dy: 100 }));
});
test("if an approved target changes, or a native press fails, never retry with the pointer", async () => {
  for (const options of [
    { screen: ["changed"] },
    { press: () => false },
    {
      press: () => {
        throw Error("unavailable");
      },
    },
  ]) {
    const { guard, events } = setup({
      ...options,
      snapshot: () => view({ ...button, name: "Delete" }),
    });
    await guard.observe("before");
    await assert.rejects(guard.before(click, noop), /Paused/);
    assert.deepEqual(events, options.screen ? ["ask"] : ["ask", "press"]);
  }
});
test("a fresh patch is checked at the raw click even if the app lacks controls", async () => {
  const { guard, events } = setup({
    snapshot: () => null,
    screen: ["before", "moved"],
  });
  await guard.observe("before");
  const result = await guard.before(click, noop);
  await assert.rejects(guard.recheck(result, click), /changed/);
  assert.deepEqual(events, ["ask"]);
});
test("no progress stops a dependent batch and blocks even a slightly shifted repeat of a native press", async () => {
  const { guard, events } = setup();
  await guard.observe("before");
  await guard.before(click, noop);
  assert.match(
    await guard.after(click, true),
    /Remaining actions were skipped/,
  );
  assert(guard.unverified);
  await assert.rejects(
    guard.before({ action: "press", text: "enter" }, noop),
    /Waiting/,
  );
  await guard.observe("before");
  await assert.rejects(
    guard.before({ ...click, x: 501 }, noop),
    /no visible effect/,
  );
  assert.deepEqual(events, ["ask", "press"]);
  guard.reset();
  assert.equal(guard.unverified, false);
});
test("a late screen update is sampled once without sending more input", async () => {
  const { guard, events } = setup({
    screen: ["before", "before", "after", "after", "next"],
  });
  await guard.observe("before");
  await guard.before(click, noop);
  assert.match(await guard.after(click, false), /screen changed/);
  await guard.before(click, noop);
  assert.match(await guard.after(click, false), /screen changed/);
  assert.deepEqual(events, ["ask", "press", "ask", "press"]);
});
test("cancellation discards pending approval and verification", async () => {
  const { guard, events } = setup({
    snapshot: () => view({ ...button, name: "Pay" }),
    allow: () => {
      guard.reset();
      return true;
    },
  });
  await guard.observe("before");
  await assert.rejects(guard.before(click, noop), { name: "AbortError" });
  assert.deepEqual(events, ["ask"]);
  await guard.observe("before");
  guard.read = () => {
    guard.reset();
    return "after";
  };
  await assert.rejects(guard.after(click, false), { name: "AbortError" });
  assert.equal(guard.takeFrame(), null);
});
test("timeouts cancel a slow native request and discard its late result", async () => {
  const access = new Access(
    {
      snapshot: ({ signal }) =>
        new Promise((resolve) =>
          signal.addEventListener("abort", () => resolve(view(button))),
        ),
    },
    10,
  );
  assert.equal(await access.run("snapshot"), null);
});

test("open aliases resolve to listed programs and still run without review", () => {
  for (const text of ["Safari", "Google Chrome", "Finder", "System Settings"]) {
    const [step] = validate([{ action: "open", text }]);
    assert.equal(needsReview(step), false, text);
  }
});

test("a foreground window change rejects stale navigation and text even when the pixels match", async () => {
  for (const step of [
    click,
    { action: "scroll", dy: 600 },
    { action: "press", text: "tab" },
    { action: "type", text: "test" },
  ]) {
    const { guard, events } = setup({
      focused: ({ window }) => window === "other-window",
    });
    assert.equal(await guard.observe("before"), "");
    await assert.rejects(guard.before(step, noop), /target changed/);
    assert.deepEqual(events, []);
  }
});

test("a switch while approving is caught before any native input", async () => {
  let same = true;
  const { guard, events } = setup({
    focused: () => same,
    allow: () => {
      same = false;
      return true;
    },
  });
  await guard.observe("before", true);
  await assert.rejects(guard.before(click, noop), /target changed/);
  assert.deepEqual(events, ["ask"]);
});

test("without AX identity a stale shortcut is stopped by the frame check", async () => {
  const { guard } = setup({
    snapshot: () => null,
    focused: assert.fail,
    screen: ["changed"],
  });
  await guard.observe("before");
  await assert.rejects(
    guard.before({ action: "press", text: "tab" }, noop),
    /target changed/,
  );
});

test("local pointing refreshes only a missing label in the original Mac window", async () => {
  const mute = { ...button, name: "静音" };
  for (const [first, second, expected, reads] of [
    [view(), view(mute), true, 2],
    [view(), { ...view(mute), window: "other" }, false, 2],
    [view(), view(), false, 2],
    [view(mute, mute), view(mute), false, 1],
    [null, view(mute), false, 1],
    [view(mute), view(mute), true, 1],
  ]) {
    let n = 0;
    const { guard, events } = setup({
      focused: () => true,
      snapshot: () => (n++ ? second : first),
    });
    assert.equal(await guard.point("指出静音按钮"), expected);
    assert.equal(n, reads);
    assert.deepEqual(
      events,
      expected
        ? ["matches", { action: "label", text: "静音按钮", x: 500, y: 500 }]
        : [],
    );
  }
});
test("cancelling while web controls load prevents a second observation", async () => {
  let n = 0;
  const { guard, events } = setup({
    focused: () => true,
    snapshot: () => {
      n++;
      return view();
    },
  });
  guard.delay = async () => guard.reset();
  assert.equal(await guard.point("指出静音按钮"), false);
  assert.equal(n, 1);
  assert.deepEqual(events, []);
});

test("model arrows are discarded if the original Mac window lost focus", async () => {
  const { guard, events } = setup({ focused: () => false });
  await guard.observe("before", false);
  await assert.rejects(
    guard.before({ action: "label", x: 20, y: 30, text: "静音按钮" }, noop),
    /target changed/,
  );
  assert.deepEqual(events, []);
});

test("a Mac visual arrow rechecks the target even if its window stays focused", async () => {
  const step = { action: "label", text: "静音按钮", x: 444, y: 620 };
  for (const same of [true, false]) {
    const { guard, events } = setup({
      focused: () => true,
      screen: [same ? "before" : "moved"],
    });
    await guard.observe("before", false);
    if (same) assert.deepEqual(await guard.before(step, noop), {});
    else await assert.rejects(guard.before(step, noop), /target changed/);
    assert.deepEqual(events, []);
  }
});

test("Mac DeepSeek samples past early tab and window updates without repeating input", async () => {
  for (const step of [
    { action: "open", text: "textedit" },
    ...[
      "primary+2",
      "primary+grave",
      "primary+shift+grave",
      "ctrl+shift+tab",
      "primary+a",
    ].map((text) => ({ action: "press", text })),
  ]) {
    const { guard, events } = setup({
      focused: () => true,
      screen: ["transition", "ready"],
    });
    await guard.observe("before");
    await guard.before(step, noop);
    assert.match(await guard.after(step, false), /screen changed/);
    assert.equal(guard.takeFrame(), "ready");
    assert.deepEqual(events, []);
  }
  const step = { action: "press", text: "primary+2" };
  const { guard } = setup({
    focused: () => true,
    screen: ["transition", "before"],
  });
  await guard.observe("before");
  await guard.before(step, noop);
  assert.match(await guard.after(step, true), /Remaining actions were skipped/);
  assert.ok(guard.unverified);
});

test("cancelling a Mac switch discards the in-between frame and other providers keep the fast path", async () => {
  const step = { action: "press", text: "primary+2" };
  const { guard } = setup({
    focused: () => true,
    screen: ["transition", "ready"],
  });
  await guard.observe("before");
  guard.delay = async () => guard.reset();
  await assert.rejects(guard.after(step, false), { name: "AbortError" });
  assert.equal(guard.takeFrame(), null);
  const plain = setup({ screen: ["first", "second"] }).guard;
  await plain.observe("before");
  await plain.after(step, false);
  assert.equal(plain.takeFrame(), "first");
});
test("review binds the detected scope to each text chunk and waits only for a lagging caret", async () => {
  const offsets = [],
    written = [];
  let pending = true,
    proposed;
  const { guard } = setup({
    focused: () => true,
    snapshot: ({ trackInput }) => {
      assert.ok(trackInput);
      return view();
    },
    typingTarget: ({ offset, window }) => {
      assert.equal(window, "private-window");
      offsets.push(offset);
      if (offset === 61 && pending) {
        pending = false;
        return "pending";
      }
      return "range";
    },
    allow: (proposal) => {
      proposed = proposal;
      return true;
    },
  });
  const text = "中".repeat(59) + "🌷" + "测试";
  await guard.observe("before");
  const before = await guard.before({ action: "type", text }, noop);
  assert.equal(proposed.scope, "range");
  await guard.typeReviewed(before.typing, text, noop, (chunk) =>
    written.push(chunk),
  );
  assert.deepEqual(offsets, [0, 0, 61, 61, 63]);
  assert.deepEqual(written, ["中".repeat(59) + "🌷", "测试"]);
});
test("changed input identity, lost range, timeout or user takeover prevents further keystrokes", async () => {
  for (const reason of [
    "changed",
    "downgrade",
    "timeout",
    "cancel",
    "takeover",
  ]) {
    let reviewed = false;
    const text = "好".repeat(90),
      writes = [];
    const { guard } = setup({
      focused: () => true,
      typingTarget: ({ offset }) => {
        if (reviewed && reason === "changed") return false;
        if (offset && reason === "downgrade") return "window";
        if (offset && reason === "timeout") return "pending";
        return "range";
      },
      allow: () => {
        reviewed = true;
        return true;
      },
    });
    const before = await guard.before({ action: "type", text }, noop);
    await assert.rejects(
      guard.typeReviewed(
        before.typing,
        text,
        () => {
          if (reason === "takeover" && writes.length) throw Error("taken over");
        },
        (chunk) => {
          writes.push(chunk);
          if (reason === "cancel") guard.reset();
        },
      ),
      /target changed|aborted|taken over/i,
    );
    assert.deepEqual(writes, reason === "changed" ? [] : [text.slice(0, 60)]);
  }
});
test("a window-only proposal still requires review and cannot survive an observation change", async () => {
  const { guard, events } = setup({
    focused: () => true,
    typingTarget: () => "window",
  });
  const before = await guard.before({ action: "type", text: "test" }, noop);
  assert.equal(before.typing.scope, "window");
  assert.deepEqual(events, ["ask"]);
  await guard.observe("before");
  await assert.rejects(
    guard.typeReviewed(before.typing, "test", noop, assert.fail),
    /target changed/,
  );
});

test("an explicit display round trip keeps only the pinned origin until stop", async () => {
  const { guard } = setup();
  const signal = guard.signal;
  const pinned = (guard.pinnedDisplay = { id: 2, bounds });
  await guard.observe("first", true);
  guard.cached = { frame: "old", at: performance.now() };
  guard.retry = guard.attempt = "action";
  guard.unverified = true;
  guard.clearObservation();
  assert.equal(guard.signal, signal);
  assert.equal(guard.pinnedDisplay, pinned);
  assert.equal(guard.takeFrame(), null);
  assert.equal(guard.observation, null);
  assert.equal(guard.retry, null);
  assert.equal(guard.attempt, null);
  assert.equal(guard.unverified, false);
  guard.reset();
  assert.ok(signal.aborted);
  assert.equal(guard.pinnedDisplay, null);
});

test("approval modes persist only recognized values and default to asking", () => {
  for (const mode of [
    "all",
    "clicks",
    "smart",
    "never",
    null,
    "NEVER",
    true,
    undefined,
  ]) {
    const prefs = {
      provider: "deepseek",
      model: "deepseek-flash",
      preferences: "",
      reviewMode: mode,
    };
    const next = saveConfig(
      { reviewMode: "never" },
      prefs,
      {},
      { DEEPSEEK_API_KEY: "fixture" },
    );
    assert.equal(
      next.reviewMode,
      ["never", "clicks", "smart"].includes(mode) ? mode : "all",
    );
  }
});

test("smart approval only skips a center click on known local navigation", async () => {
  for (const [name, step, ask] of [
    ["返回", click, false],
    ["Next page", click, false],
    ["首頁", click, false],
    ["下一页", { ...click, x: 515 }, true],
    ["首页", { ...click, action: "double_click" }, true],
    ["发送", click, true],
    ["支付", click, true],
    ["删除", click, true],
    ["Buy now", click, true],
    ["返回并删除", click, true],
    ["下一页\u200b", click, true],
    ["未知", click, true],
    ["提交", { ...click, reviewMode: "never", confirmed: true }, true],
  ]) {
    const { guard, events } = setup({
      mode: "smart",
      snapshot: () => view({ ...button, name }),
    });
    await guard.observe("before");
    await guard.before(step, noop);
    assert.equal(events.includes("ask"), ask, name);
  }
  for (const controls of [
    [],
    [button, button].map((b) => ({ ...b, name: "首页" })),
  ]) {
    const { guard, events } = setup({
      mode: "smart",
      snapshot: () => view(...controls),
    });
    await guard.observe("before");
    await guard.before(click, noop);
    assert.deepEqual(events, ["ask"]);
  }
});

test("only the prompt changes across modes, never the target checks", async () => {
  for (const mode of ["never", "clicks", "smart", "all", "unknown"]) {
    for (const step of [
      click,
      { action: "type", text: "abc" },
      { action: "press", text: "enter" },
      { action: "record", seconds: 1 },
      { action: "copy_region" },
    ]) {
      const { guard, events } = setup({ mode });
      await guard.observe("before");
      await guard.before(step, noop);
      assert.equal(
        events.includes("ask"),
        mode !== "never" && (mode !== "clicks" || step === click),
      );
      if (step === click) assert.equal(events.at(-1), "press");
    }
    const { guard, events } = setup({
      mode,
      screen: ["changed"],
      snapshot: () => view({ ...button, name: "返回" }),
    });
    await guard.observe("before");
    await assert.rejects(guard.before(click, noop), /target changed/);
    assert(!events.includes("press"));
  }
});

test("unattended typing preserves focus and chunk validation, and Stop cancels a pending click", async () => {
  for (const mode of ["never", "clicks"]) {
    let focus = true;
    const { guard, events } = setup({
      mode,
      focused: () => focus,
      typingTarget: () => (focus ? "field" : null),
    });
    await guard.observe("before");
    const { typing } = await guard.before({ action: "type", text: "x" }, noop);
    assert.equal(typing.scope, "field");
    focus = false;
    await assert.rejects(
      guard.typeReviewed(typing, "x", noop, assert.fail),
      /target changed/,
    );
    await assert.rejects(guard.before(click, noop), /target changed/);
    assert.deepEqual(events, []);
  }
  const { guard, events } = setup({ mode: "never" });
  await guard.observe("before");
  await assert.rejects(
    guard.before(click, async () => guard.reset()),
    { name: "AbortError" },
  );
  assert.deepEqual(events, []);
});

test("only an unsent click may refresh in the same focused window", async () => {
  for (const switched of [true, false]) {
    let id = "A";
    const { guard, events } = setup({
      snapshot: () => ({ ...view(button), window: id }),
      focused: () => true,
      mode: "never",
      screen: ["changed", "changed"],
    });
    await guard.observe("before");
    await assert.rejects(guard.before(click, noop), { code: "CLICK_NOT_SENT" });
    assert.deepEqual(events, []);
    if (switched) {
      id = "B";
      await assert.rejects(guard.observe("changed"), /target changed/);
      assert.deepEqual(events, []);
    } else {
      await guard.observe("changed");
      await guard.before(click, noop);
      assert.deepEqual(events, ["press"]);
    }
  }
});

test("duplicate control hints describe spatial extremes, not traversal order or tied centers", () => {
  const control = (x, y, role = "button") => ({ name: "打开", role, x, y });
  const right = control(700, 200),
    left = control(100, 200),
    middle = control(400, 200);
  const text = hints([right, middle, left, control(900, 200, "link")]);
  assert.match(text, /\["button","打开",700,200,\["rightmost"\]\]/);
  assert.match(text, /\["button","打开",100,200,\["leftmost"\]\]/);
  assert.match(text, /\["button","打开",400,200\]/);
  assert.doesNotMatch(text, /topmost|bottommost/);
  assert.match(
    hints([control(100, 600), control(100, 100)]),
    /600,\["bottommost"\]/,
  );
  assert.doesNotMatch(
    hints([control(100, 100), control(100, 100)]),
    /leftmost|rightmost|topmost|bottommost/,
  );
  // Truncating exported hints must not invent a false rightmost control.
  const many = Array.from({ length: 50 }, (_, x) => control(x * 10, 100));
  assert.doesNotMatch(hints(many), /rightmost/);
});
