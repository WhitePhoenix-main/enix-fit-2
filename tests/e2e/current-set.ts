import { expect, type Page } from "@playwright/test";

// Tap scrolls its target into view. Check the original fold first, including
// the fixed navigation, or a covered button would pass unnoticed.
export async function checkCurrent(page: Page, label: string) {
  const rows = page.locator(".working-set");
  const current = rows.filter({ has: page.locator('[aria-current="step"]') });
  await expect(current).toHaveCount(1);
  const space = await current
    .locator(".check-line")
    .evaluate(async (button) => {
      await document.fonts.ready;
      await new Promise<void>((ready) =>
        requestAnimationFrame(() => requestAnimationFrame(() => ready())),
      );
      const { top, left, width, height, bottom } =
        button.getBoundingClientRect();
      const nav = document
        .querySelector(".account-nav")!
        .getBoundingClientRect();
      return {
        gap: Math.floor(Math.min(innerHeight, nav.top) - bottom),
        hit: button.contains(
          document.elementFromPoint(left + width / 2, top + height / 2),
        ),
        size: Math.min(width, height),
      };
    });
  expect.soft(space.gap, label + " · above the menu").toBeGreaterThanOrEqual(0);
  expect.soft(space.hit, label + " · accessible without scrolling").toBe(true);
  expect.soft(space.size, label + " · tap target").toBeGreaterThanOrEqual(44);
}
