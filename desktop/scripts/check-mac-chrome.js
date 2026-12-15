// Chrome is always a new headed process and has a disposable profile.
// Playwright sets up and observes the page. Only the native driver sends input.
const live = process.argv.includes("--live");
const { chromium } = require("playwright");
const ffi = require("koffi");
const assert = require("node:assert/strict");
const { setTimeout: wait } = require("node:timers/promises");
const { DeepSeek } = require("../app/vercel");
const driver = require("../app/native");
const speech = require("./synthetic-speech");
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
function verify(point, owner) {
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
async function exerciseInput(page, owner, point) {
  // Independent driver test. No approval dialog is clicked or suppressed.
  await page.setContent(
    '<title>SkydiveKit · Test input</title><style>body{margin:0}textarea{width:100vw;height:100vh;font:40px system-ui}</style><textarea aria-label="SkydiveKit"></textarea>',
  );
  await page.evaluate(() => {
    window.trusted = false;
    document.querySelector("textarea").onclick = (e) => {
      window.trusted = e.isTrusted;
    };
  });
  await wait(300);
  assert.ok(
    await page.evaluate(
      () =>
        document.hasFocus() && document.querySelector("textarea").value === "",
    ),
  );
  verify(point, owner);
  driver.click(point, "left", 1);
  const check = async (value) => {
    assert.ok(
      await page.evaluate((expected) => {
        const area = document.querySelector("textarea");
        return (
          window.trusted &&
          document.hasFocus() &&
          document.activeElement === area &&
          area.value === expected
        );
      }, value),
      "Unexpected focus or text; stopping.",
    );
    verify(point, owner);
  };
  await wait(350);
  await check("");
  driver.type("北京 Sky");
  await wait(400);
  await check("北京 Sky");
  driver.press("primary+a");
  await wait(300);
  await check("北京 Sky");
  assert.ok(
    await page.evaluate(
      () =>
        document.activeElement.selectionStart === 0 &&
        document.activeElement.selectionEnd === 6,
    ),
  );
  driver.type("海棠");
  await wait(300);
  await check("海棠");
  console.log(
    "Verified native click, Unicode typing, select-all and replacement.",
  );
}

async function run() {
  assert.equal(process.platform, "darwin");
  assert.ok(lib.func("bool AXIsProcessTrusted(void)")());
  if (live) assert.ok(process.env.DEEPSEEK_API_KEY, "Set DEEPSEEK_API_KEY");
  const env = { ...process.env };
  delete env.DEEPSEEK_API_KEY;
  const browser = await chromium.launch({
    headless: false,
    executablePath: process.env.CHROME_PATH,
    env,
    args: ["--window-position=90,90", "--window-size=880,680"],
  });
  const initial = pointer();
  let client, point;
  try {
    const cdp = await browser.newBrowserCDPSession();
    const info = await cdp.send("SystemInfo.getProcessInfo");
    const owner = info.processInfo.find((p) => p.type === "browser").id;
    const page = await browser.newPage({ viewport: null });
    await page.setContent(
      "<title>SkydiveKit · Chrome</title><style>body{margin:0;background:#152443;color:white;font:34px system-ui}section{height:100vh;display:grid;place-items:center}section+section{background:#205840;align-items:start;padding-top:40px;box-sizing:border-box}</style>" +
        "<section>第一页 · 山茶</section><section>第二页 · 海棠</section>",
    );
    await page.bringToFront();
    await page.evaluate(() => {
      window.received = 0;
      window.addEventListener("wheel", (e) => {
        if (e.isTrusted) window.received += e.deltaY;
      });
    });
    const ready = Promise.withResolvers();
    const pcm = Buffer.concat([
      speech(
        16000,
        live ? "请往下滚动一页，然后告诉我第二页的花名。" : "向下滚动。",
        "Tingting",
      ),
      Buffer.alloc(16000),
    ]);
    let frames = 0,
      actions = 0,
      calls = 0;
    client = new DeepSeek(
      live ? process.env.DEEPSEEK_API_KEY : "",
      {
        model: "deepseek-flash",
        preferences: "请用简体中文回答。",
        language: "zh-Hans",
        status() {},
        arm() {},
        cancel() {},
        async frame() {
          assert.ok(live && ++frames <= 2);
          assert.equal(page.url(), "about:blank");
          assert.equal(await page.title(), "SkydiveKit · Chrome");
          return (
            "data:image/jpeg;base64," +
            (await page.screenshot({ type: "jpeg", quality: 82 })).toString(
              "base64",
            )
          );
        },
        done: ready.resolve,
        error: (msg) => ready.reject(Error(msg)),
        async act(steps, local) {
          assert.equal(Boolean(local), !live);
          assert.equal(actions++, 0);
          assert.equal(steps.length, 1);
          assert.equal(steps[0].action, "scroll");
          console.log("Requested scroll", steps[0].dy);
          assert.ok(steps[0].dy > 0 && steps[0].dy <= 3000);
          if (!live) assert.equal(steps[0].dy, 600);
          // Only an in-page scroll at the already verified pointer is permitted.
          assert.ok(steps[0].x == null || Math.abs(steps[0].x - 500) < 240);
          assert.ok(steps[0].y == null || Math.abs(steps[0].y - 500) < 240);
          assert.ok(await page.evaluate(() => document.hasFocus()));
          verify(point, owner);
          driver.scroll(steps[0].dy, point);
          await page.waitForFunction(() => scrollY > 0, null, {
            timeout: 2000,
          });
          await wait(300);
        },
      },
      async (url, init) => {
        assert.ok(live && ++calls <= 2);
        assert.equal(url, DeepSeek.endpoint);
        if (calls === 1)
          console.log(
            "Recognized",
            JSON.parse(init.body).messages.at(-1).content[0].text,
          );
        return fetch(url, init);
      },
    );
    await client.voiceReady();
    point = await page.evaluate(() => ({
      x: Math.round(screenX + outerWidth / 2),
      y: Math.round(screenY + outerHeight / 2),
    }));
    assert.deepEqual(pointer(), initial);
    driver.move(point);
    await wait(450);
    verify(point, owner);
    const play = async () => {
      for (let i = 0; i + 640 <= pcm.length; i += 640) {
        client.audio(pcm.subarray(i, i + 640));
        await wait(20);
      }
    };
    const [, answer] = await Promise.race([
      Promise.all([play(), ready.promise]),
      wait(45000, null, { ref: false }).then(() => {
        throw Error("Speech timeout");
      }),
    ]);
    await wait(700);
    const state = await page.evaluate(() => ({ scrollY, wheel: received }));
    console.log("Chrome scroll", state);
    assert.ok(state.scrollY > 0);
    assert.equal(actions, 1);
    assert.equal(calls, live ? 2 : 0);
    if (live) {
      assert.match(answer, /海棠/);
      console.log("Confirmed second page title after native voice scroll.");
    }
    if (process.argv.includes("--input"))
      await exerciseInput(page, owner, point);
  } finally {
    const now = pointer();
    if (point && point.x === now.x && point.y === now.y) driver.move(initial);
    client?.close();
    await browser.close();
  }
}
run().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
