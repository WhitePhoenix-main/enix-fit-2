import { chromium, expect } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdirSync } from "node:fs";

const gallery = pathToFileURL(resolve("docs/qa/index.html")).href;
const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
];
const browser = await chromium.launch();
const out = resolve(".local/review18");
mkdirSync(out, { recursive: true });
try {
  const page = await browser.newPage({ reducedMotion: "reduce" });
  const problems = [];
  page.on("pageerror", (error) => problems.push(error.name));
  page.on("request", (request) => {
    if (!request.url().startsWith("file:")) problems.push("unexpected URL");
  });
  let checked = 0;
  for (const lang of ["ru", "en"]) {
    await page.goto(gallery + (lang === "ru" ? "" : "?en"));
    await expect(page.locator("html")).toHaveAttribute("lang", lang);
    const items = page.getByRole("button");
    await expect(items).toHaveCount(6);
    for (const colorScheme of ["dark", "light"]) {
      await page.emulateMedia({ colorScheme });
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        for (let index = 0; index < 6; index++) {
          const button = items.nth(index);
          await button.focus();
          await page.keyboard.press("Enter");
          await expect(button).toHaveAttribute("aria-pressed", "true");
          const valid = await page.evaluate(async () => {
            const images = [...document.images];
            await Promise.all(images.map((img) => img.decode()));
            return (
              document.documentElement.scrollWidth <= innerWidth &&
              images.length === 2 &&
              images.every(
                (img) =>
                  img.width > 0 &&
                  img.src === img.parentElement.href &&
                  img.alt.length > 0,
              ) &&
              document.querySelectorAll('[aria-pressed="true"]').length === 1
            );
          });
          expect(valid).toBe(true);
          checked++;
          if (index === 0 && (width === 390 || width === 1440))
            await page.screenshot({
              path: resolve(
                out,
                lang + "-" + colorScheme + "-" + width + ".png",
              ),
              fullPage: true,
            });
        }
      }
    }
  }
  expect(problems).toEqual([]);
  console.log(
    JSON.stringify({
      sizes: sizes.length,
      languages: 2,
      themes: 2,
      cases: 6,
      checked,
      externalRequests: 0,
    }),
  );
} finally {
  await browser.close();
}
