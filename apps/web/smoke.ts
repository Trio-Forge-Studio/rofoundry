import assert from "node:assert/strict";
import { chromium, type Browser, type Locator, type Page } from "playwright-core";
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
      await axeScan(tab)(route);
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
  page.setDefaultTimeout(15_000);
  const failures = watch(page);
  await page.goto(url);
  assert.equal(page.url(), new URL("/fr-FR", url).href);
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  assert.equal(await page.locator("html").getAttribute("lang"), "fr-FR");
  assert.match(
    await page.getByRole("heading", { level: 1 }).innerText(),
    /^Demandez votre jeu Roblox/,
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
  assert.match(license, /119,99\s€ payés une seule fois, TVA incluse/);
  assert.equal(
    await page.getByRole("link", { name: "Acheter Rofoundry" }).getAttribute("href"),
    "/fr-FR/account",
  );
  await axeScan(page)("fr-FR");
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  if (await menu.isVisible()) await menu.click();
  await page.getByRole("navigation", { name: "Principale" }).waitFor();
  await page.keyboard.press("Escape");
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
      await axeScan(tab)(`fr-FR/${route}`);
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

declare global {
  interface Window {
    /** Lets the game draw one picture, then holds it still. */
    drawPicture?: () => Promise<void>;
    /** Lets the game go on after a picture. */
    resume?: () => void;
  }
}

// Without a GPU, one frame of the moving game takes about 0.3 s, and every wait takes many frames.
// So the game runs in full, but its draw calls reach WebGL only when a picture is taken.
const drawOnDemand = (page: Page) =>
  page.addInitScript(() => {
    let drawing = false;
    let held: FrameRequestCallback[] | undefined;
    const calls = [
      "drawArrays",
      "drawArraysInstanced",
      "drawElements",
      "drawElementsInstanced",
    ] as const;
    const gl = WebGL2RenderingContext.prototype;
    for (const call of calls) {
      const drawn = new Proxy(gl[call], {
        apply: (draw, context, args) => {
          if (drawing) Reflect.apply(draw, context, args);
        },
      });
      Object.assign(gl, { [call]: drawn });
    }
    const request = requestAnimationFrame.bind(window);
    window.requestAnimationFrame = (callback) =>
      request((now) => (held ? held.push(callback) : callback(now)));
    window.drawPicture = async () => {
      drawing = true;
      // The first frame may have started without drawing. The third starts after a whole one.
      await new Promise((done) => request(() => request(() => request(done))));
      held = [];
      drawing = false;
    };
    window.resume = () => {
      const callbacks = held ?? [];
      held = undefined;
      callbacks.forEach((callback) => request(callback));
    };
  });

/** Takes a picture of the page or of one part, with the game drawn in it. */
async function shoot(page: Page, path: string, target: Page | Locator = page) {
  // Only what is in view draws.
  if ("scrollIntoViewIfNeeded" in target) await target.scrollIntoViewIfNeeded();
  await page.evaluate(() => window.drawPicture?.());
  await target.screenshot({ path });
  await page.evaluate(() => window.resume?.());
}

const chip = (page: Page, change: string) =>
  page.getByRole("button", { name: `Remove: ${change}`, exact: true });

/** The page is one game: what a visitor asks for anywhere shows in every section. */
async function checkGame(page: Page, path: string) {
  const press = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await page.locator('[data-picture="live"]').waitFor();
  await page.locator(".view-hero[data-drawn]").waitFor();
  await page.getByRole("textbox", { name: "Ask for a change to the game" }).fill("Make it night");
  await page.keyboard.press("Enter");
  await chip(page, "Night").waitFor();
  await page.locator('html[data-theme="dark"]').waitFor();
  await shoot(page, `${path}-night.png`);
  await axeScan(page)("night");

  // The keys under the second picture change the same game.
  await page.getByRole("button", { name: /Undo$/ }).click();
  await chip(page, "Night").waitFor({ state: "detached" });
  await page.locator("html:not([data-theme])").waitFor();
  await page
    .getByRole("article")
    .filter({ hasText: "Add a dragon." })
    .getByRole("button", { name: "Keep it" })
    .click();
  await chip(page, "A dragon").waitFor();
  await shoot(page, `${path}-ideas.png`, page.locator("#ideas"));

  await press("Put it in my game");
  await chip(page, "A kart").waitFor();
  assert(await page.getByRole("button", { name: "It’s in your game" }).isDisabled());
  await press("thumbnails");
  const picture = page.getByRole("img", { name: /blocky kart race/ });
  await picture.evaluate((image: HTMLImageElement) => image.decode());
  await press("Pizza town");
  await page.getByRole("img", { name: /pizza chef/ }).waitFor();
  await press("animations");
  await press("Dance");
  await shoot(page, `${path}-make.png`, page.locator("#make"));

  // A note changes the control it is pinned to.
  const shop = page.locator("#point").getByRole("button", { name: "Shop", exact: true });
  await press("Tablet");
  await shop.click();
  const small = await shop.boundingBox();
  await press("Bigger");
  await page.getByText("Done.", { exact: true }).waitFor();
  await page.waitForFunction(([element, width]) => element.getBoundingClientRect().width > width, [
    await shop.elementHandle(),
    small?.width ?? 0,
  ] as const);
  await shoot(page, `${path}-point.png`, page.locator("#point"));

  // The test starts on sight and photographs this game, so its captions name what the visitor asked for.
  const film = page.locator("#test");
  await film.scrollIntoViewIfNeeded();
  await film.getByRole("button", { name: "Test it again" }).waitFor({ timeout: 90_000 });
  assert.equal(await film.locator("li[data-done]").count(), 4);
  // A game that draws on demand leaves its photographs empty.
  if (!(await page.evaluate(() => "drawPicture" in window)))
    await film.screenshot({ path: `${path}-test.png` });

  const publish = page.locator("#publish");
  assert.match(await publish.innerText(), /Version 2: .*A dragon.*A kart/);
  await shoot(page, `${path}-publish.png`, publish);
  await press("Approve version 2");
  await publish.getByText("Your players have this version.").waitFor();
  await publish.getByRole("button", { name: "Ask for the next change" }).waitFor();
}

async function checkOffer(page: Page, url: string, path: string) {
  await page.getByRole("banner").getByRole("link", { name: "Get Rofoundry" }).click();
  await page.waitForURL(new URL("#license", url).href);
  const license = page.locator("#license");
  await page.waitForFunction(() => {
    const heading = document.querySelector("#license h2")?.getBoundingClientRect();
    return heading && heading.top >= 0 && heading.bottom <= innerHeight;
  });
  assert.match(await license.innerText(), /Lifetime license/);
  assert.match(await license.innerText(), /€119\.99 paid once, taxes included/);
  assert.equal(
    await page.getByRole("link", { name: "Buy Rofoundry" }).getAttribute("href"),
    "/account",
  );
  await license.locator(".view[data-drawn]").waitFor();
  await shoot(page, `${path}-license.png`, license);
}

/** Collects the page's errors. */
function watch(page: Page, failures: string[] = []) {
  page.on("pageerror", (error) => failures.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") failures.push(message.text());
  });
  return failures;
}

/** Without WebGL the pictures stay still and the page still answers. */
async function checkWithoutPicture(plain: Browser, url: string) {
  await using page = await plain.newPage({ viewport: { width: 1440, height: 900 } });
  const failures = watch(page);
  await page.goto(url);
  await page.locator('[data-picture="off"]').waitFor();
  assert.equal(await page.getByRole("button", { name: "Play this obby" }).count(), 0);
  await page.getByRole("textbox", { name: "Ask for a change to the game" }).fill("Add a dragon");
  await page.keyboard.press("Enter");
  await chip(page, "A dragon").waitFor();
  await page.screenshot({ path: "../../.headless/site/no-webgl.png", fullPage: true });
  assert.deepEqual(failures, []);
  process.stdout.write("Web smoke passed without WebGL\n");
}

const MODEL_HEADERS = "application/wasm public, max-age=31536000, immutable";

await using browser = await chromium.launch();
// Without WebGL. Also for the checks that are not about the game.
await using plain = await chromium.launch({ args: ["--disable-gpu", "--disable-3d-apis"] });
// vite.config.ts brings the Cloudflare plugin, which serves the last build in workerd.
const site = await preview({ preview: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
try {
  const url = site.resolvedUrls?.local[0];
  assert(url);
  await checkSeo(browser, url);
  await checkWithoutPicture(plain, url);
  const checkHome = async (
    viewport: { width: number; height: number },
    reducedMotion: "no-preference" | "reduce",
  ) => {
    const failures: string[] = [];
    const open = async (draws: "always" | "on demand") => {
      const page = await browser.newPage({ viewport, reducedMotion });
      page.setDefaultTimeout(15_000);
      watch(page, failures);
      page.on("response", (response) => {
        if (response.status() >= 400) failures.push(response.url());
        // public/_headers gives the models a type that Cloudflare compresses.
        const { "content-type": type, "cache-control": cache } = response.headers();
        if (response.url().endsWith(".glb") && `${type} ${cache}` !== MODEL_HEADERS)
          failures.push(`${response.url()} came with ${type} ${cache}`);
      });
      if (draws === "on demand") await drawOnDemand(page);
      await page.goto(url);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      return page;
    };
    {
      await using page = await open("on demand");
      await checkAccessibility(page);
    }
    // Without motion the game draws only when it changes, so that run keeps every draw.
    await using page = await open(reducedMotion === "reduce" ? "always" : "on demand");
    const title = page.getByRole("heading", { level: 1 });
    assert.equal(await title.innerText(), "Make a Roblox game by asking for it.");
    const path = `../../.headless/site/${viewport.width}-${reducedMotion}`;
    await shoot(page, `${path}.png`);
    await checkGame(page, path);
    if (reducedMotion === "reduce")
      assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
    await checkOffer(page, url, path);
    const question = page.getByText("What does the license cover?");
    const answer = page.getByText(/^One purchase, lifetime access/);
    await question.click();
    await answer.waitFor({ state: "visible" });
    await question.click();
    await answer.waitFor({ state: "hidden" });

    // The last section sends its request to the game at the top.
    await page.getByRole("textbox", { name: "What will you ask for?" }).fill("Make it snow");
    await page.keyboard.press("Enter");
    await page.waitForFunction(() => scrollY === 0);
    await chip(page, "Snow").waitFor();
    assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    if (reducedMotion === "reduce") {
      await checkLegalPages(plain, viewport, url, path);
      await checkFrench(plain, viewport, url, path);
    }
    assert.deepEqual(failures, []);
    process.stdout.write(
      `Web smoke passed at ${viewport.width}x${viewport.height}, motion ${reducedMotion}\n`,
    );
  };
  const desktop = { width: 1440, height: 900 };
  const phone = { width: 390, height: 844 };
  const checkWithoutMotion = async () => {
    await checkHome(desktop, "reduce");
    await checkHome(phone, "reduce");
  };
  // The runs that draw every change go one after the other: each one takes every core.
  await Promise.all([
    checkHome(desktop, "no-preference"),
    checkHome(phone, "no-preference"),
    checkWithoutMotion(),
  ]);
} finally {
  await site.close();
}
