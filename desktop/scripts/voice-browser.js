// Fixture for a continuous Chrome → Calculator session. The page never
// navigates to a network URL. Only the disposable viewport may be shared.
const {
  pointer,
  verify,
  frontmost,
  trusted,
  fixtureActive,
} = require("./check-pointer");
const { setTimeout: wait } = require("node:timers/promises");
const assert = require("node:assert/strict");
const driver = require("../app/native");
async function browserFixture(
  tabs = false,
  windows = false,
  accessible = false,
  titled = false,
) {
  const firstTitle = titled ? "城市计划北京" : "Chrome";
  const second = titled ? "城市计划杭州" : windows ? "Window 2" : "Tab 2";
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
    args: [
      "--window-position=90,90",
      "--window-size=880,680",
      ...(accessible ? ["--force-renderer-accessibility"] : []),
    ],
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
    const context = await browser.newContext({ viewport: null });
    const page = await context.newPage();
    await page.setContent(
      "<title>SkydiveKit · " +
        firstTitle +
        "</title><style>body{margin:0;background:#173857;color:white;font:38px system-ui}section{height:100vh;display:grid;place-items:center}section+section{background:#205840;align-items:start;padding-top:35px;box-sizing:border-box}</style><section>" +
        (titled ? "城市 · 北京" : "第一页 · 山茶") +
        "</section><section>第二页 · 海棠</section>",
    );
    let other,
      active = page;
    if (tabs || windows) {
      other = windows
        ? await browser.newPage({ viewport: null })
        : await context.newPage();
      await other.setContent(
        "<title>SkydiveKit · " +
          second +
          "</title><style>body{margin:0;height:100vh;background:#234732;color:white;font:46px system-ui;display:grid;place-items:center}</style>" +
          (windows ? "第二个窗口 · 城市 · 杭州" : "第二个标签页 · 城市 · 苏州"),
      );
      async function windowId(tab) {
        const session = await tab.context().newCDPSession(tab);
        const { targetInfo } = await session.send("Target.getTargetInfo");
        return (
          await cdp.send("Browser.getWindowForTarget", {
            targetId: targetInfo.targetId,
          })
        ).windowId;
      }
      const firstId = await windowId(page),
        otherId = await windowId(other);
      assert.ok(Number.isInteger(firstId) && Number.isInteger(otherId));
      if (windows)
        assert.notEqual(firstId, otherId, "Expected two separate windows");
      else
        assert.equal(
          firstId,
          otherId,
          "Expected two tabs in one Chrome window",
        );
    }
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
    const area = (tab) =>
      tab.evaluate(() => ({
        x: screenX + Math.round((outerWidth - innerWidth) / 2),
        y: screenY + outerHeight - innerHeight,
        width: innerWidth,
        height: innerHeight,
        monitorWidth: screen.width,
        monitorHeight: screen.height,
      }));
    const bounds = await area(page);
    return {
      async addFields(showFocus = true) {
        assert.ok(!accessible && tabs && active === page);
        await this.before();
        await page.evaluate((highlight) => {
          document.querySelector("section").innerHTML =
            '<div><label>城市<br><textarea id="city" rows="1"></textarea></label><br><label>备注<br><textarea id="extra" rows="1"></textarea></label></div>';
          const style = document.createElement("style");
          style.textContent =
            "textarea{font:36px system-ui;width:320px;resize:none;outline:none;border:2px solid white;background:#173857;color:white}";
          // Hide the cue only in the diversion case, so detection must
          // rely on field identity rather than changed pixels.
          if (highlight)
            style.textContent += "textarea:focus{outline:4px solid #ffd260}";
          document.head.append(style);
          document.getElementById("city").focus();
          window.edits = [];
          document.addEventListener("input", (e) =>
            window.edits.push([e.target.id, e.isTrusted]),
          );
        }, showFocus);
        await wait(220);
      },
      async checkFields(value = "", diverted = false) {
        await this.before();
        const ok = await page.evaluate(
          ({ value, diverted }) => {
            const city = document.getElementById("city"),
              extra = document.getElementById("extra");
            return (
              document.activeElement === (diverted ? extra : city) &&
              city.value === value &&
              !extra.value &&
              (value
                ? window.edits.length > 0 &&
                  window.edits.every(
                    ([id, trusted]) => id === "city" && trusted,
                  )
                : !window.edits.length)
            );
          },
          { value, diverted },
        );
        assert.ok(ok, "Unexpected form input or focus");
      },
      async divertField() {
        await this.checkFields();
        await page.focus("#extra");
        await this.checkFields("", true);
      },
      async addMute(distractors = false) {
        await this.before(null, !!other);
        await active.evaluate((extra) => {
          const button = document.createElement("button");
          button.textContent = "静音";
          button.style.cssText =
            "position:absolute;left:28%;top:70%;width:140px;height:56px;font:24px system-ui";
          window.testClicks = 0;
          document.addEventListener("click", () => window.testClicks++);
          document.body.append(button);
          if (extra) {
            for (const [name, left] of [
              ["打开相机", "8%"],
              ["共享屏幕", "48%"],
              ["离开会议", "68%"],
            ]) {
              const sibling = button.cloneNode();
              sibling.textContent = name;
              sibling.style.left = left;
              document.body.append(sibling);
            }
          }
        }, distractors);
        await wait(400);
      },
      async moveMute() {
        await this.before();
        await active
          .getByRole("button", { name: "静音", exact: true })
          .evaluate((el) => {
            el.style.top = "23%";
          });
      },
      async muteCenter() {
        const rect = await area(active);
        const button = await active
          .getByRole("button", { name: "静音", exact: true })
          .boundingBox();
        return {
          x: rect.x + button.x + button.width / 2,
          y: rect.y + button.y + button.height / 2,
          rect,
          button,
        };
      },
      async verifyMute(overlay, visual = false) {
        const { x, y, button } = await this.muteCenter();
        const tip = await overlay.webContents.executeJavaScript(`(() => {
          const arrow = document.querySelector(".label");
          const {x,y} = arrow.getBoundingClientRect();
          return {x, y, text:arrow.textContent};
        })()`);
        assert.equal(tip.text, "静音按钮");
        const bounds = overlay.getContentBounds();
        const dx = bounds.x + tip.x - x;
        const dy = bounds.y + tip.y - y;
        assert.ok(
          Math.abs(dx) < (visual ? button.width / 2 : 4) &&
            Math.abs(dy) < (visual ? button.height / 2 : 4),
          "Arrow offset " + [dx, dy],
        );
        assert.equal(await active.evaluate(() => window.testClicks), 0);
        await this.before(null, !!other);
        console.log("Mute arrow offset in screen points", dx, dy);
        return [Math.round(dx), Math.round(dy)];
      },
      async showOther(reverse) {
        assert.ok(windows);
        await this.before(null, reverse);
        await (reverse ? page : other).bringToFront();
        await this.after(reverse);
      },
      async checkSelection() {
        assert.ok(titled && active === other);
        assert.equal(
          await active.evaluate(() => getSelection().toString().trim()),
          "第二个窗口 · 城市 · 杭州",
        );
        assert.equal(await page.evaluate(() => getSelection().toString()), "");
      },
      async checkCapture(url) {
        assert.ok(fixtureActive(owner, active === page ? firstTitle : second));
        assert.ok(
          await this.matchesCapture(url, active === page),
          "Test window absent from native capture",
        );
      },
      async matchesCapture(url, first) {
        assert.ok(windows || tabs);
        const { nativeImage } = require("electron");
        const rect = await area(first ? page : other);
        const image = nativeImage.createFromDataURL(url);
        const size = image.getSize();
        assert.ok(size.width > 0 && size.height > 0);
        // Compare only test-page background patches. Never log pixels or titles.
        const expected = first ? [23, 56, 87] : [35, 71, 50];
        const pixels = image.toBitmap();
        let hits = 0;
        for (const dx of [0.2, 0.4, 0.6, 0.8]) {
          for (const dy of [0.35, 0.65, 0.8]) {
            const x = Math.round(
              ((rect.x + rect.width * dx) * size.width) / rect.monitorWidth,
            );
            const y = Math.round(
              ((rect.y + rect.height * dy) * size.height) / rect.monitorHeight,
            );
            const i = 4 * (y * size.width + x);
            if (expected.every((v, k) => Math.abs(v - pixels[i + 2 - k]) < 12))
              hits++;
          }
        }
        return hits >= 8;
      },
      async frame() {
        assert.equal(active.url(), "about:blank");
        assert.equal(
          await active.title(),
          "SkydiveKit · " + (active === page ? firstTitle : second),
        );
        const data = (
          await active.screenshot({ type: "png", scale: "css" })
        ).toString("base64");
        return { ...(windows ? await area(active) : bounds), data };
      },
      async before(step, reverse = false) {
        if (tabs || windows) {
          assert.equal(browser.contexts().flatMap((c) => c.pages()).length, 2);
          assert.equal(active, reverse ? other : page);
          assert.ok(
            fixtureActive(owner, reverse ? second : firstTitle),
            "Wrong test window before shortcut",
          );
        }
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
          await active.evaluate(() => document.hasFocus() && !window.scrollY),
        );
        verify(point, owner);
      },
      async after(reverse = false) {
        if (tabs || windows) {
          const target = reverse ? firstTitle : second;
          for (let n = 0; n < 40 && !fixtureActive(owner, target); n++)
            await wait(50);
          assert.ok(fixtureActive(owner, target), target + " is not active");
          verify(point, owner);
          active = reverse ? page : other;
          offset = 0;
          return;
        }
        await page.waitForFunction(() => scrollY > 0, null, { timeout: 3000 });
        offset = await page.evaluate(() => scrollY);
        console.log("Native Chrome scroll", offset);
      },
      async foreground() {
        assert.ok(windows && active === other);
        await active.bringToFront();
        await wait(400);
        verify(point, owner);
        assert.ok(fixtureActive(owner, second));
      },
      async verifyBackground() {
        assert.equal(frontmost(owner), false);
        assert.equal(await active.evaluate(() => scrollY), offset);
      },
      close,
    };
  } catch (e) {
    await close();
    throw e;
  }
}
module.exports = { browserFixture };
