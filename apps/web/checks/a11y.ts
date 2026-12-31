import assert from "node:assert/strict";
import axe from "axe-core";
import type { Locator, Page } from "playwright-core";

declare global {
  interface Window {
    axe: typeof axe;
  }
}

async function waitForVisibleFocus(control: Locator) {
  await control
    .page()
    .waitForFunction(
      (element) => {
        const style = getComputedStyle(element);
        return (
          element.matches(":focus-visible") &&
          element.checkVisibility({ opacityProperty: true }) &&
          style.outlineStyle !== "none" &&
          parseFloat(style.outlineWidth) >= 2
        );
      },
      await control.elementHandle(),
      { timeout: 10_000 },
    )
    .catch(() => assert.fail(`Expected visible keyboard focus on ${String(control)}`));
}

/** Returns a scan that fails on any WCAG 2.2 AA violation axe finds in the page as it is then. */
export function axeScan(page: Page) {
  return async (state: string) => {
    await page.addScriptTag({ content: axe.source });
    const issues = await page.evaluate(async () => {
      // A colour on its way to another one has no contrast to judge.
      const moving = document
        .getAnimations()
        .filter(({ effect }) => effect?.getComputedTiming().endTime !== Infinity);
      await Promise.allSettled(moving.map(({ finished }) => finished));
      const result = await window.axe.run({
        runOnly: {
          type: "tag",
          values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22a", "wcag22aa"],
        },
      });
      return result.violations.map(({ id, nodes }) => ({
        id,
        targets: nodes.map((node) => node.target),
      }));
    });
    assert.deepEqual(issues, [], state);
  };
}

export async function checkAccessibility(page: Page) {
  const url = page.url();
  const scan = axeScan(page);
  await scan("load");
  assert.equal(await page.getByRole("banner").count(), 1);
  assert.equal(await page.getByRole("main").count(), 1);
  assert.equal(await page.getByRole("contentinfo").count(), 1);
  // A phone keeps the navigation in a menu.
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  const hasMenu = await menu.isVisible();
  if (hasMenu) {
    await menu.click();
    await scan("menu");
  }
  assert.equal(await page.getByRole("navigation").count(), 1);
  assert.equal(await page.getByRole("navigation", { name: "Main" }).count(), 1);
  if (hasMenu) {
    await page.keyboard.press("Escape");
    await page.getByRole("navigation").waitFor({ state: "hidden" });
    // The page starts the keyboard's way through it again.
    await page.goto(url);
  }
  const levels = await page
    .getByRole("heading")
    .evaluateAll((headings) => headings.map((h) => Number(h.tagName.slice(1))));
  assert.equal(levels.filter((level) => level === 1).length, 1);
  assert(levels.every((level, i) => level <= (levels[i - 1] ?? 0) + 1));
  const key = (name: string) => page.keyboard.press(name);
  await key("Tab");
  await waitForVisibleFocus(page.getByRole("link", { name: "Skip to content" }));
  await key("Enter");
  await page.waitForURL(new URL("#main", url).href);
  await key("Tab");
  await waitForVisibleFocus(page.getByRole("button", { name: "Play this obby" }));

  const talk = page.getByRole("button", { name: /Hold to talk/ });
  await talk.focus();
  await waitForVisibleFocus(talk);
  await page.keyboard.down("Space");
  await page.getByText("Make it sunset", { exact: true }).waitFor();
  await page.keyboard.up("Space");
  await page.getByRole("button", { name: "Remove: Sunset" }).waitFor();

  const icons = page.getByRole("button", { name: "icons", exact: true });
  await icons.press("Enter");
  await waitForVisibleFocus(icons);
  assert.equal(await icons.getAttribute("aria-pressed"), "true");

  const compare = page.getByRole("slider", { name: "Compare the live game with your update" });
  const before = Number(await compare.inputValue());
  await compare.press("ArrowRight");
  // The handle drawn over the invisible slider shows its focus.
  const outline = await page
    .locator(".divider")
    .evaluate((divider) => getComputedStyle(divider, "::after").outlineStyle);
  assert.equal(outline, "solid");
  assert(Number(await compare.inputValue()) > before);

  const question = page.locator("#faq-setup summary");
  await question.press("Space");
  await page.getByText(/^A Windows x64 PC, Roblox Studio/).waitFor();
  await waitForVisibleFocus(question);
  await scan("after the keyboard");
  await key("Enter");
  assert.equal(await page.locator("#faq-setup").getAttribute("open"), null);
  await page.goto(url);
}
