import { expect, test, type TestInfo } from "@playwright/test";
import { resolve } from "node:path";
import sharp from "sharp";

// Master Reference was captured with the lockfile's Chromium headless shell
// on Windows at DPR 1. Browser and OS font rasterizers are not interchangeable.
test.skip(
  process.platform !== "win32",
  "Carbon references require Windows Chromium",
);
test.use({
  browserName: "chromium",
  deviceScaleFactor: 1,
  reducedMotion: "reduce",
});

const decode = (input: string | Buffer) =>
  sharp(input)
    .removeAlpha()
    .toColourspace("srgb")
    .raw()
    .toBuffer({ resolveWithObject: true });

async function compare(key: string, screenshot: Buffer, info: TestInfo) {
  // Read the approved lossless WebP directly. Even --update-snapshots must
  // never turn a failed screenshot into a new reference.
  const source = resolve("docs/review", key + ".webp");
  const [expected, actual] = await Promise.all([
    decode(source),
    decode(screenshot),
  ]);
  const { width, height, channels } = expected.info;
  const size = { width, height, channels };
  expect(actual.info).toMatchObject(size);
  const pixels = width * height;
  const diff = Buffer.from(expected.data);
  let changed = 0;
  let totalDelta = 0;
  // Permit small antialiasing differences. Also bound the average change so
  // even a low-contrast shift across the whole screen is caught.
  for (let i = 0; i < diff.length; i += 3) {
    const red = Math.abs(expected.data[i]! - actual.data[i]!);
    const green = Math.abs(expected.data[i + 1]! - actual.data[i + 1]!);
    const blue = Math.abs(expected.data[i + 2]! - actual.data[i + 2]!);
    totalDelta += red + green + blue;
    if (Math.max(red, green, blue) > 12) {
      changed++;
      diff[i] = 255;
      diff[i + 1] = 0;
      diff[i + 2] = 100;
    }
  }
  const maxChanged = Math.floor(pixels * 0.0005);
  const meanDelta = totalDelta / diff.length;
  if (changed > maxChanged || meanDelta > 0.5) {
    await info.attach("reference", { path: source, contentType: "image/webp" });
    await info.attach("actual", { body: screenshot, contentType: "image/png" });
    await info.attach("diff", {
      body: await sharp(diff, { raw: size }).png().toBuffer(),
      contentType: "image/png",
    });
    throw new Error(
      `${key}: ${changed} changed pixels (limit ${maxChanged}), mean RGB delta ${meanDelta.toFixed(3)} (limit 0.5)`,
    );
  }
}

for (const [width, height] of [
  [390, 844],
  [1440, 900],
] as const) {
  for (const theme of ["dark", "light"]) {
    for (const screen of ["home", "workout", "progress"]) {
      const key = `carbon-${screen}-${theme}-ru-${width}`;
      test(key, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        const query = new URLSearchParams({
          concept: "carbon",
          theme,
          screen,
          lang: "ru",
          unit: "kg",
          freeze: "1",
        });
        await page.goto(`/demo?${query}`);
        const app = page.locator('[data-concept="carbon"][data-ready="true"]');
        await expect(app).toHaveAttribute("data-screen", screen);
        await expect(app).toHaveAttribute("data-theme", theme);
        await expect(app).toHaveAttribute("lang", "ru");
        // The gallery captures the active navigation item under the pointer.
        await page.locator(`[data-nav="${screen}"]:visible`).hover();
        if (screen !== "workout") {
          await expect(app.locator(".plot .recharts-area-dot")).toHaveCount(8);
        }
        await page.evaluate(async (home) => {
          if (home) {
            const cover = new Image();
            cover.src = "/carbon.webp";
            await cover.decode();
          }
          await document.fonts.ready;
          window.scrollTo({ top: 0, behavior: "instant" });
          await new Promise<void>((done) =>
            requestAnimationFrame(() => requestAnimationFrame(() => done())),
          );
        }, screen === "home");
        const screenshot = await page.screenshot({
          animations: "disabled",
          scale: "css",
        });
        await compare(key, screenshot, info);
      });
    }
  }
}
