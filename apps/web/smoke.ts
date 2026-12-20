import assert from "node:assert/strict";
import { chromium, type Browser, type Page } from "playwright-core";
import { preview } from "vite-plus";

import { axeScan, checkAccessibility } from "./checks/a11y.ts";
import { checkSeo } from "./checks/seo.ts";

const LEGAL_PAGES = { "privacy-policy": "Privacy Policy", "terms-of-service": "Terms of Service" };

async function checkLegalPages(
  browser: Browser,
  viewport: { width: number; height: number },
  url: string,
  path: string,
) {
  await Promise.all(
    Object.entries(LEGAL_PAGES).map(async ([route, title]) => {
      await using tab = await browser.newPage({ viewport, reducedMotion: "reduce" });
      await tab.goto(new URL(route, url).href);
      await tab.evaluate(() => document.fonts.ready.then(() => undefined));
      assert.equal(await tab.getByRole("heading", { level: 1 }).innerText(), title);
      assert.equal(
        await tab.locator('link[rel="canonical"]').getAttribute("href"),
        `https://rofoundry.com/${route}`,
      );
      await (
        await axeScan(tab)
      )(route);
      assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await tab.screenshot({ path: `${path}-${route}.png`, fullPage: true });
    }),
  );
}

const FRENCH_LEGAL_PAGES = {
  "privacy-policy": "Politique de confidentialité",
  "terms-of-service": "Conditions générales d’utilisation",
};

// A browser set to French lands on /fr-FR, gets French pages and can switch back to English.
async function checkFrench(
  browser: Browser,
  viewport: { width: number; height: number },
  url: string,
  path: string,
) {
  await using context = await browser.newContext({
    viewport,
    reducedMotion: "reduce",
    locale: "fr-FR",
  });
  const page = await context.newPage();
  page.setDefaultTimeout(5000);
  const failures: string[] = [];
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(message.text());
  });
  await page.goto(url);
  assert.equal(page.url(), new URL("/fr-FR", url).href);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  assert.equal(await page.locator("html").getAttribute("lang"), "fr-FR");
  assert.match(
    await page.getByRole("heading", { level: 1 }).innerText(),
    /Créez votre propre\s+jeu Roblox/i,
  );
  assert.equal(
    await page.locator('link[rel="canonical"]').getAttribute("href"),
    "https://rofoundry.com/fr-FR",
  );
  assert.equal(
    await page.locator('link[rel="alternate"][hreflang="en-US"]').getAttribute("href"),
    "https://rofoundry.com/",
  );
  assert.equal(await page.locator('meta[property="og:locale"]').getAttribute("content"), "fr_FR");
  const license = await page.locator("#license").innerText();
  assert.match(license, /^119,99\s€$/m);
  assert.match(license, /Paiement unique · TVA incluse/);
  assert.equal(
    await page.getByRole("link", { name: "Acheter Rofoundry" }).getAttribute("href"),
    "/fr-FR/account",
  );
  await (
    await axeScan(page)
  )("fr-FR");
  assert.equal(await page.getByRole("navigation", { name: "Principale" }).count(), 1);
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: `${path}-fr.png` });
  await page.screenshot({ path: `${path}-fr-full.png`, fullPage: true });

  await Promise.all(
    Object.entries(FRENCH_LEGAL_PAGES).map(async ([route, title]) => {
      await using tab = await context.newPage();
      await tab.goto(new URL(route, url).href);
      assert.equal(tab.url(), new URL(`/fr-FR/${route}`, url).href);
      assert.equal(await tab.getByRole("heading", { level: 1 }).innerText(), title);
      assert.equal(
        await tab.locator('link[rel="canonical"]').getAttribute("href"),
        `https://rofoundry.com/fr-FR/${route}`,
      );
      await (
        await axeScan(tab)
      )(`fr-FR/${route}`);
      assert(await tab.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await tab.screenshot({ path: `${path}-fr-${route}.png`, fullPage: true });
    }),
  );

  // At the bottom of the page the footer's language list opens upward.
  const footer = page.getByRole("contentinfo").getByRole("combobox", { name: "Langue" });
  await page.evaluate(() => scrollTo({ top: document.body.scrollHeight, behavior: "instant" }));
  await footer.click();
  const list = page.getByRole("listbox");
  await page.getByRole("option", { name: "English" }).waitFor();
  const [trigger, popup] = await Promise.all([footer.boundingBox(), list.boundingBox()]);
  assert(trigger && popup && popup.y + popup.height <= trigger.y);
  await page.screenshot({ path: `${path}-fr-footer-language.png` });
  await page.keyboard.press("Escape");
  await list.waitFor({ state: "hidden" });

  await page.goto(new URL("sign-in", url).href);
  assert.equal(page.url(), new URL("/fr-FR/sign-in", url).href);
  await page.getByRole("heading", { level: 1, name: "Bon retour parmi nous" }).waitFor();
  await page.screenshot({ path: `${path}-fr-sign-in.png` });

  // The switcher picks English for good, though the browser still asks for French.
  const picker = page.getByRole("combobox", { name: "Langue" });
  assert.match(await picker.innerText(), /Français/);
  await picker.click();
  await page.getByRole("option", { name: "Français" }).waitFor();
  await page.screenshot({ path: `${path}-fr-language.png` });
  await page.getByRole("option", { name: "English" }).click();
  await page.waitForURL(new URL("/sign-in", url).href);
  await page.getByRole("heading", { level: 1, name: "Welcome back" }).waitFor();
  await page.goto(url);
  assert.equal(page.url(), url);
  assert.equal(await page.locator("html").getAttribute("lang"), "en-US");
  await page.getByRole("combobox", { name: "Language" }).click();
  await page.getByRole("option", { name: "Français" }).click();
  await page.waitForURL(new URL("/fr-FR", url).href);
  await page.goto(new URL("terms-of-service", url).href);
  assert.equal(page.url(), new URL("/fr-FR/terms-of-service", url).href);
  assert.deepEqual(failures, []);
}

async function checkCrossing(page: Page, path: string) {
  const drift = await page.evaluate(async () => {
    const end = scrollY;
    const stage = document.querySelector("[data-slot=stage]")!;
    const composer = document.querySelector("[data-slot=composer]")!;
    const offset = () => composer.getBoundingClientRect().top - stage.getBoundingClientRect().top;
    const resting = offset();
    const seek = async (position: number) => {
      scrollTo({ top: end * position, behavior: "instant" });
      await new Promise<void>((done) =>
        requestAnimationFrame(() => requestAnimationFrame(() => done())),
      );
      return Math.abs(offset() - resting);
    };
    const max = Math.max(await seek(0.7), await seek(0.95), await seek(1.1), await seek(0.75));
    await seek(0.5);
    return max;
  });
  assert(drift < 1, `Composer moved ${drift}px relative to the bridge while scrolling`);
  const request = page.locator("#request h2");
  const clear = await request.evaluate(
    (heading) =>
      !heading.checkVisibility({ opacityProperty: true }) ||
      heading.getBoundingClientRect().top >= innerHeight,
  );
  assert(clear, "The request must stay out of the way during the jump");
  const frame = await page.screenshot({ path });
  const acrossScreen = await page.evaluate(async (png) => {
    const image = new Image();
    image.src = "data:image/png;base64," + png;
    await image.decode();
    const strip = new OffscreenCanvas(3, 1).getContext("2d");
    if (!strip) return false;
    strip.imageSmoothingQuality = "high";
    strip.drawImage(image, 0, image.height * 0.4, image.width, 1, 0, 0, 3, 1);
    const pixels = strip.getImageData(0, 0, 3, 1).data;
    const reds = pixels.filter((_, i) => i % 4 === 0);
    const blues = pixels.filter((_, i) => i % 4 === 2);
    return Math.min(...reds) > 200 && Math.max(...blues) < 128;
  }, frame.toString("base64"));
  assert(acrossScreen, "Molten metal must cross the full width between the two runners");
}

async function checkComposer(page: Page, path: string, reducedMotion: boolean) {
  const demo = page.getByRole("figure", { name: "Rofoundry composer demo" });
  const typing = demo.getByRole("button", { name: "Show typing" });
  const voice = demo.getByRole("button", { name: "Show voice input" });
  const request = demo.getByText("Make each stone fall one second after I step on it.", {
    exact: true,
  });
  const scope = demo.locator("canvas");
  if (reducedMotion) {
    assert(await request.isVisible());
    assert.equal(await demo.getByRole("button").count(), 2);
    await typing.click();
    assert.equal(await typing.getAttribute("aria-pressed"), "true");
    await voice.click();
    assert(await request.isVisible());
  } else {
    await typing.click();
    await demo.getByText(/^Make each/).waitFor();
    assert(!(await request.isVisible()));
    await voice.click();
    await demo.getByText(/one second/).waitFor();
    await demo.getByRole("button", { name: "Pause" }).click();
  }
  assert.equal(await voice.getAttribute("aria-pressed"), "true");
  assert(
    await scope.evaluate((canvas: HTMLCanvasElement) => {
      const pixels = canvas.getContext("2d")!.getImageData(0, 0, canvas.width, canvas.height);
      return pixels.data.some((value, i) => i % 4 === 3 && value > 0);
    }),
  );
  await page.screenshot({ path: `${path}-bridge.png` });
  if (!reducedMotion) {
    await demo.getByRole("button", { name: "Resume" }).click();
    await request.waitFor();
    await demo.getByRole("button", { name: "Replay demo" }).press("Enter");
    assert.equal(await typing.getAttribute("aria-pressed"), "true");
  }
}

async function checkModel(page: Page, path: string) {
  const demo = page.getByRole("group", { name: "Rofoundry 3D model demo" });
  const model = demo.getByRole("img", { name: /^Rotate Crystal cluster/ });
  await model.scrollIntoViewIfNeeded();
  const home = await model.innerHTML();
  const box = await model.boundingBox();
  assert(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2, { steps: 4 });
  await page.mouse.up();
  assert.notEqual(await model.innerHTML(), home, "Dragging must turn the crystal");
  await demo.getByRole("button", { name: "Reset view" }).click();
  assert.equal(await model.innerHTML(), home);
  const keep = demo.getByRole("button", { name: "Keep Crystal cluster" });
  await keep.click();
  assert.equal(await keep.getAttribute("aria-pressed"), "true");
  assert.equal(await demo.locator(".creator-count").innerText(), "1");
  await demo.getByRole("button", { name: "Generate" }).click();
  await demo.getByRole("status").waitFor();
  await demo.getByText("Batch 2").waitFor();
  assert.equal(await keep.getAttribute("aria-pressed"), "false");
  assert.notEqual(await model.innerHTML(), home, "Each batch must make a new crystal");
  await demo.screenshot({ path: `${path}-model.png` });
}

async function checkMap(page: Page, path: string) {
  const map = page.getByRole("region", { name: "Game map" });
  await map.scrollIntoViewIfNeeded();
  // The page scrolls under the wheel, and the map keeps its zoom.
  const zoom = map.locator("output");
  const scale = await zoom.innerText();
  const top = await page.evaluate(() => scrollY);
  const box = await map.boundingBox();
  assert(box);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.wheel(0, 120);
  await page.waitForFunction((start) => scrollY > start, top);
  assert.equal(await zoom.innerText(), scale);
  await map.scrollIntoViewIfNeeded();
  // The nodes settle under the hub's own force layout, so they are selected from the keyboard.
  await map.getByRole("button", { name: "Score display" }).press("Enter");
  const details = map.getByRole("complementary", { name: "Feature details" });
  await details.getByRole("button", { name: "Saved progress" }).click();
  await details.getByRole("heading", { name: "Saved progress" }).waitFor();
  const links = await details.locator("div button").allInnerTexts();
  assert.deepEqual(links, [
    "Starting score",
    "Score display",
    "Tap to count",
    "Duplicate protection",
  ]);
  await map.screenshot({ path: `${path}-map.png` });
  await details.getByRole("button", { name: "Close details" }).click();
  await details.waitFor({ state: "hidden" });
}

async function checkExamples(page: Page, path: string) {
  await page.getByRole("link", { name: "Explore features" }).click();
  await page.waitForFunction(() => {
    const section = document.getElementById("features")?.getBoundingClientRect();
    const header = document.querySelector("header")?.getBoundingClientRect();
    return section && header && Math.abs(section.top - header.bottom) < 1;
  });
  const pizza = page.getByRole("img", { name: /pizza chef/i });
  await pizza.evaluate((image: HTMLImageElement) => image.decode());
  assert(await pizza.isVisible());
  await page.screenshot({ path: `${path}-features.png` });

  await checkModel(page, path);
  await checkMap(page, path);

  const devices = page.getByRole("group", { name: "Racing interface preview" });
  const kart = devices.getByRole("img");
  await devices.scrollIntoViewIfNeeded();
  await kart.evaluate((image: HTMLImageElement) => image.decode());
  const desktop = await kart.boundingBox();
  assert(desktop && desktop.width > desktop.height);
  const tabletButton = devices.getByRole("button", { name: "Tablet" });
  await tabletButton.click();
  assert.equal(await tabletButton.getAttribute("aria-pressed"), "true");
  const tablet = await kart.boundingBox();
  assert(tablet && tablet.width < desktop.width && tablet.width > tablet.height);
  await devices.screenshot({ path: `${path}-tablet.png` });
  await devices.getByRole("button", { name: "Phone" }).click();
  const phone = await kart.boundingBox();
  assert(phone && phone.width > 2 * phone.height && phone.width < desktop.width);
  await devices.screenshot({ path: `${path}-phone.png` });
  const boost = devices.getByRole("button", { name: /boost/i });
  const pin = devices.getByText(/Make this bigger/);
  await boost.click();
  assert(await pin.isVisible());
  await boost.click();
  assert(!(await pin.isVisible()));
}

await using browser = await chromium.launch();
// vite.config.ts brings the Cloudflare plugin, which serves the last build in workerd.
const site = await preview({ preview: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
try {
  const url = site.resolvedUrls?.local[0];
  assert(url);
  await checkSeo(browser, url);
  const viewports = [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
  ];
  const motion = ["no-preference", "reduce"] as const;
  await Promise.all(
    viewports.flatMap((viewport) =>
      motion.map(async (reducedMotion) => {
        await using page = await browser.newPage({ viewport, reducedMotion });
        page.setDefaultTimeout(5000);
        const failures: string[] = [];
        page.on("pageerror", (error) => failures.push(error.message));
        page.on("console", (message) => {
          if (message.type() === "error") failures.push(message.text());
        });
        page.on("response", (response) => {
          if (response.status() >= 400) failures.push(response.url());
        });
        await page.goto(url);
        await page.evaluate(() => document.fonts.ready.then(() => undefined));
        await checkAccessibility(page);
        const title = page.getByRole("heading", { level: 1 });
        assert.match(await title.innerText(), /Make your own\s+Roblox game/i);
        const path = `../../.headless/site/${viewport.width}-${reducedMotion}`;
        await page.screenshot({ path: `${path}.png` });
        const how = page.getByRole("link", { name: "How it works" });
        if (await how.isVisible()) await how.click();
        else await page.goto(new URL("#request", url).href);
        await page.waitForURL(new URL("#request", url).href);
        await page.waitForFunction(() => {
          const scene = document.getElementById("request")?.getBoundingClientRect();
          return scene && Math.abs(scene.top) < 1;
        });
        await checkComposer(page, path, reducedMotion === "reduce");
        if (reducedMotion === "reduce") {
          assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
        } else {
          await checkCrossing(page, `${path}-crossing.png`);
        }
        await checkExamples(page, path);
        const offer = page.getByRole("link", { name: "Get Rofoundry" }).first();
        await offer.click();
        await page.waitForURL(new URL("#license", url).href);
        await page.waitForFunction(() => {
          const heading = document.querySelector("#license h2")?.getBoundingClientRect();
          return heading && heading.top >= 0 && heading.bottom <= innerHeight;
        });
        const license = await page.locator("#license").innerText();
        assert.match(license, /lifetime/i);
        assert.match(license, /^€119\.99$/m);
        assert.match(license, /Pay once · Taxes included/);
        assert.equal(
          await page.getByRole("link", { name: "Buy Rofoundry" }).getAttribute("href"),
          "/account",
        );
        await page.locator("#license").screenshot({ path: `${path}-license.png` });
        await page.getByRole("link", { name: "Check what you’ll need" }).click();
        await page.waitForURL(new URL("#setup", url).href);
        await page.locator("#setup").waitFor({ state: "visible" });
        const question = page.getByRole("button", { name: "Do I need to know how to code?" });
        const answer = page.getByText(/^No\. Start with a sentence/);
        await question.click();
        await answer.waitFor({ state: "visible" });
        await question.press("Enter");
        await answer.waitFor({ state: "hidden" });
        await page.getByRole("link", { name: "Back to top" }).click();
        await page.waitForFunction(() => scrollY === 0);
        assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (reducedMotion === "reduce") {
          await checkLegalPages(browser, viewport, url, path);
          await checkFrench(browser, viewport, url, path);
        }
        assert.deepEqual(failures, []);
        process.stdout.write(
          `Web smoke passed at ${viewport.width}x${viewport.height}, motion ${reducedMotion}\n`,
        );
      }),
    ),
  );
} finally {
  await site.close();
}
