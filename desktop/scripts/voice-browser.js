// Fixture for a continuous Chrome → Calculator session. The page never
// navigates to a network URL and its contents never enter the model request.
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
  let point;
  async function close() {
    const now = pointer();
    if (point && now.x === point.x && now.y === point.y) driver.move(initial);
    await browser.close();
  }
  try {
    const cdp = await browser.newBrowserCDPSession();
    const { processInfo } = await cdp.send("SystemInfo.getProcessInfo");
    const owner = processInfo.find((p) => p.type === "browser").id;
    const page = await browser.newPage({ viewport: null });
    await page.setContent(
      '<title>SkydiveKit · Chrome</title><style>body{background:#173857;color:white;font:32px system-ui;padding:30px;min-height:300vh}</style>Chrome · 向下滚动<p style="margin-top:70vh">下一步 · 打开计算器</p>',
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
    return {
      async before() {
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
