/* Exercise the mobile reader on the public origin with every request intercepted. */
const assert = require("node:assert/strict");
const path = require("node:path");
const { chromium } = require("playwright-core");
const origin = "https://yupu.byebyebryan.com";
const docs = path.resolve(__dirname, "../docs");

async function test(browser) {
  const context = await browser.newContext({
    viewport: {width: 390, height: 844}, colorScheme: "light",
    locale: "zh-CN", reducedMotion: "reduce", serviceWorkers: "block"
  });
  const unexpected = [], letters = [];
  await context.route("**/*", async route => {
    const req = route.request();
    const url = new URL(req.url());
    if (req.method() === "GET" && url.origin === origin) {
      const file = url.pathname.slice(1) || "index.html";
      if (/^(assets\/)?[\w.-]+$/.test(file) && !file.includes("..")) {
        return route.fulfill({path: path.join(docs, file)});
      }
    }
    if (req.method() === "GET" && url.origin === "https://yupu-guestbook.byebyebryan.com" &&
        url.pathname === "/api/letters") {
      letters.push(url.search);
      return route.fulfill({
        headers: {"access-control-allow-origin": origin},
        json: {letters: [], total: 0, page: 1, pages: 1}
      });
    }
    unexpected.push(url.origin + url.pathname);
    await route.abort();
  });

  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => unexpected.push(error.message));
  const open = async pathname => {
    await page.goto(origin + pathname);
    await page.evaluate(async () => {
      await document.fonts.ready;
      if (document.documentElement.scrollWidth > innerWidth + 1) throw Error("mobile overflow");
    });
  };
  await open("/#privacy");
  await page.check("#exclude-stats");
  await open("/");
  assert.equal(await page.getAttribute(".start-reading", "href"), "jiqiren.html#chapter");
  await page.click(".start-reading");
  await page.waitForURL(origin + "/jiqiren.html#chapter");
  await open("/about.html");
  await page.click("#theme");
  await open("/wenquxing.html#story");
  const mark = "yupu.bookmark." + await page.getAttribute("html", "data-edition");
  await page.click('[data-open="options"]');
  await page.click('[data-step="1"]');
  await page.click("#options [data-close]");
  await page.locator("#p41").evaluate(p => p.scrollIntoView({block:"start"}));
  await page.waitForFunction(key => JSON.parse(localStorage.getItem(key))?.anchor === "p41", mark);
  await open("/");
  const resume = page.locator(".cover-nav .resume");
  assert.equal(await resume.getAttribute("href"), "wenquxing.html#p41");
  await resume.click();
  await page.waitForURL(origin + "/wenquxing.html#p41");
  await page.waitForFunction(() => {
    const r = document.querySelector("#p41").getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight;
  });
  assert.equal(await page.getAttribute("html", "data-theme"), "night");
  assert.ok(await page.evaluate(() => JSON.parse(localStorage.getItem("yupu.preferences")).size > 18));
  await page.locator('[data-open="catalog"]').first().click();
  await page.click("#catalog .to-guest");
  await page.waitForURL(origin + "/guestbook.html#s4");
  await page.waitForFunction(() => document.querySelector("#total")?.textContent === "0 则");
  assert.deepEqual(letters, ["?topic=s4&page=1"]);
  assert.equal(await page.getAttribute("#return", "href"), "wenquxing.html#p41");
  await open("/#privacy");
  assert.ok(await page.isChecked("#exclude-stats"));
  assert.deepEqual(unexpected, []);
  console.log("Mobile reading, resume, preferences, guestbook and analytics opt-out passed");
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROME_BIN});
  try { await test(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
