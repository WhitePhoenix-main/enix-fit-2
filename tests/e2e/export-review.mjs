import sharp from "sharp";
import { mkdir } from "node:fs/promises";
import { chromium } from "@playwright/test";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import assert from "node:assert/strict";

const output = "docs/review";
await mkdir(output, { recursive: true });
for (const concept of ["carbon", "pulse", "tempo"])
  for (const screen of ["home", "workout", "progress"])
    for (const theme of ["light", "dark"])
      for (const width of [390, 1440]) {
        const key = [concept, screen, theme, "ru", width].join("-");
        const file = sharp("test-results/review/" + key + ".png");
        const { height, width: actual } = await file.metadata();
        assert.equal(width, actual);
        assert.equal(height, width === 390 ? 844 : 900);
        await file
          .webp({ lossless: true })
          .toFile(output + "/" + key + ".webp");
      }
const browser = await chromium.launch();
try {
  const page = await browser.newPage({
    viewport: { width: 1366, height: 1110 },
  });
  await page.goto(pathToFileURL(resolve(output, "index.html")).href);
  for (const width of ["390", "1440"])
    for (const theme of ["dark", "light"])
      for (const screen of ["home", "workout", "progress"]) {
        for (const value of [width, theme, screen])
          await page.locator('button[value="' + value + '"]').click();
        const widths = await page.evaluate(async () =>
          Promise.all(
            Array.from(document.images, async (img) => {
              await img.decode();
              return img.naturalWidth;
            }),
          ),
        );
        assert.deepEqual(widths, Array(3).fill(Number(width)));
        if (width === "390" && theme === "dark")
          await page.screenshot({
            path: output + "/" + screen + ".png",
            fullPage: true,
          });
      }
  console.log("Verified 36 screen images and 12 gallery views");
} finally {
  await browser.close();
}
