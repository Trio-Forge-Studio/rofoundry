import assert from "node:assert/strict";
import { chromium, type Browser } from "playwright-core";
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
  assert.equal(
    await page.locator('link[rel="canonical"]').getAttribute("href"),
    "https://rofoundry.com/fr-FR",
  );
  assert.equal(
    await page.locator('link[rel="alternate"][hreflang="en-US"]').getAttribute("href"),
    "https://rofoundry.com/",
  );
  assert.equal(await page.locator('meta[property="og:locale"]').getAttribute("content"), "fr_FR");
  assert.match(await page.locator("#license").innerText(), /^119,99\s€ TTC\.$/m);
  await (
    await axeScan(page)
  )("fr-FR");
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await page.screenshot({ path: `${path}-fr.png` });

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

  await page.goto(new URL("sign-in", url).href);
  assert.equal(page.url(), new URL("/fr-FR/sign-in", url).href);
  await page.getByRole("heading", { level: 1, name: "Bon retour parmi nous" }).waitFor();

  // The switcher picks English for good, though the browser still asks for French.
  await page.getByRole("combobox", { name: "Langue" }).click();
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
        const path = `../../.headless/site/${viewport.width}-${reducedMotion}`;
        await page.screenshot({ path: `${path}.png` });
        if (reducedMotion === "reduce") {
          assert.equal(await page.evaluate(() => document.getAnimations().length), 0);
        }
        await page.getByRole("link", { name: "Get Rofoundry" }).first().click();
        await page.waitForURL(new URL("#license", url).href);
        assert.match(await page.locator("#license").innerText(), /^€119\.99, taxes included\.$/m);
        assert.equal(
          await page.getByRole("link", { name: "Buy Rofoundry" }).getAttribute("href"),
          "/account",
        );
        await page.locator("#license").screenshot({ path: `${path}-license.png` });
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
