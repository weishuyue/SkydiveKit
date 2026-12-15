// Fixture for a continuous Chrome → Calculator session. The page never
// navigates to a network URL. Only the disposable viewport may be shared.
const { pointer, verify, frontmost, trusted } = require("./check-pointer");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");
const driver = require("../app/native");
async function browserFixture() {
  assert.ok(trusted());
  const { chromium } = require(
    process.env.SKYDIVEKIT_TEST_PLAYWRIGHT || "playwright",
  );
  const initial = pointer();
  const env = { ...process.env };
  delete env.DEEPSEEK_API_KEY;
  const browser = await chromium.launch({
    headless: false,
    env,
    executablePath: process.env.CHROME_PATH,
    args: ["--window-position=90,90", "--window-size=880,680"],
  });
  let point, owner;
  function running() {
    if (!owner) return false;
    try {
      process.kill(owner, 0);
      return true;
    } catch (e) {
      if (e.code === "ESRCH") return false;
      throw e;
    }
  }
  async function close() {
    const now = pointer();
    if (point && now.x === point.x && now.y === point.y) driver.move(initial);
    // Electron can miss Playwright's pipe closure even after Chrome exits.
    // Verify the actual test browser PID before considering teardown complete.
    const closing = browser.close().catch(() => {});
    if (!owner) return closing;
    for (let i = 0; i < 80 && running(); i++) await wait(100);
    if (running())
      throw Error("Timeout waiting for disposable Chrome to exit.");
  }
  try {
    const cdp = await browser.newBrowserCDPSession();
    const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
    owner = processInfo.find((p) => p.type === "browser").id;
    const page = await browser.newPage({ viewport: null });
    await page.setContent(
      "<title>SkydiveKit · Chrome</title><style>body{margin:0;background:#173857;color:white;font:38px system-ui}section{height:100vh;display:grid;place-items:center}section+section{background:#205840;align-items:start;padding-top:35px;box-sizing:border-box}</style><section>第一页 · 山茶</section><section>第二页 · 海棠</section>",
    );
    await page.bringToFront();
    await wait(450);
    point = await page.evaluate(() => ({
      x: Math.round(screenX + outerWidth / 2),
      y: Math.round(screenY + outerHeight / 2),
    }));
    assert.deepEqual(pointer(), initial);
    driver.move(point);
    await wait(350);
    let offset;
    const bounds = await page.evaluate(() => ({
      x: screenX + Math.round((outerWidth - innerWidth) / 2),
      y: screenY + outerHeight - innerHeight,
      width: innerWidth,
      height: innerHeight,
      monitorWidth: screen.width,
      monitorHeight: screen.height,
    }));
    return {
      async frame() {
        assert.equal(page.url(), "about:blank");
        assert.equal(await page.title(), "SkydiveKit · Chrome");
        const data = (
          await page.screenshot({ type: "png", scale: "css" })
        ).toString("base64");
        return { ...bounds, data };
      },
      async before(step) {
        if (step?.x != null) {
          const x = (step.x * bounds.monitorWidth) / 1000,
            y = (step.y * bounds.monitorHeight) / 1000;
          assert.ok(
            x > bounds.x + 15 &&
              y > bounds.y + 15 &&
              x < bounds.x + bounds.width - 15 &&
              y < bounds.y + bounds.height - 15,
          );
        }
        assert.ok(
          await page.evaluate(() => document.hasFocus() && !window.scrollY),
        );
        verify(point, owner);
      },
      async after() {
        await page.waitForFunction(() => scrollY > 0, null, { timeout: 3000 });
        offset = await page.evaluate(() => scrollY);
        console.log("Native Chrome scroll", offset);
      },
      async verifyBackground() {
        assert.equal(frontmost(owner), false);
        assert.equal(await page.evaluate(() => scrollY), offset);
      },
      close,
    };
  } catch (e) {
    await close();
    throw e;
  }
}
module.exports = { browserFixture };
