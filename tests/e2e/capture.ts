import { expect, type Page } from "@playwright/test";
import { mkdir, writeFile } from "node:fs/promises";
import { dirname } from "node:path";

/** Match both the requested CSS viewport and the physical PNG. Keep the two
 * captures separate so sticky controls on a long page cannot pass for a fold. */
export async function capture(
  page: Page,
  path: string,
  expected: { width: number; height: number },
  full = false,
) {
  expect(page.viewportSize(), path).toEqual(expected);
  const { width, height, dpr, contentHeight } = await page.evaluate(
    async () => {
      await document.fonts.ready;
      await new Promise<void>((ready) =>
        requestAnimationFrame(() => requestAnimationFrame(() => ready())),
      );
      return {
        width: innerWidth,
        height: innerHeight,
        dpr: devicePixelRatio,
        contentHeight: Math.max(
          document.documentElement.scrollHeight,
          document.body.scrollHeight,
          innerHeight,
        ),
      };
    },
  );
  expect({ width, height }, path).toEqual(expected);
  if (process.env.ENIX_SHOTS !== "1") return;
  for (const fullPage of full ? [false, true] : [false]) {
    const file = path + (fullPage ? "-full" : "") + ".png";
    const bytes = await page.screenshot({
      animations: "disabled",
      type: "png",
      fullPage,
      scale: "device",
    });
    expect(bytes.readUInt32BE(16), file).toBe(Math.round(width * dpr));
    expect(bytes.readUInt32BE(20), file).toBe(
      Math.round((fullPage ? contentHeight : height) * dpr),
    );
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
}
