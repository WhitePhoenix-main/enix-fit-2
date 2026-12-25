import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { programText } from "@enix/i18n";
import { homeExample } from "../fixtures/home";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";
import { reviewMatrix, styles, type Style } from "./review-layout";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 8000,
  viewport: { width: 390, height: 844 },
});
test.describe.configure({ mode: "parallel", timeout: 110000 });
async function open(page: Page, style: Style, hash: string, legacy = false) {
  const { profile, library } = homeExample(style.locale, style.theme);
  const userId = profile.id;
  const primary = randomUUID(),
    reserve = randomUUID();
  const bench = catalog.find((c) => c.media === "bench")!;
  const dumbbell = catalog.find((c) => c.media === "dumbbellBench")!;
  const name = style.locale === "ru" ? "Мой вариант жима" : "My bench press";
  if (legacy) library.exercises = library.exercises.slice(0, 8);
  const text = (n: number) => ({
    name: name + " " + n,
    steps: [],
    mistakes: [],
  });
  for (const [idx, id] of [primary, reserve].entries())
    library.exercises.push({
      ...bench,
      custom: true,
      id,
      media: "",
      source: "",
      alternatives: [],
      ru: text(idx + 1),
      en: text(idx + 1),
    });
  const reply = new Map<string, unknown>([
    ["profile", profile],
    ["library", library],
    ["training", { userId, active: null, history: [] }],
    ["programs", { userId, programs: [] }],
    ["engine", { userId, mode: "manual", revision: 0, cards: [] }],
  ]);
  const writes: string[] = [];
  await page.route("**/api/**", (route) => {
    const req = route.request(),
      key = new URL(req.url()).pathname.slice("/api/v1/".length);
    if (req.method() !== "GET") writes.push(key);
    return route.fulfill(
      reply.has(key) ? { json: reply.get(key) } : { status: 404 },
    );
  });
  await page.goto("/#" + hash);
  return { primary, reserve, bench, dumbbell, writes };
}

for (const style of styles) {
  const suffix = [style.locale, style.theme].join(" · ");
  test(
    "R04 · opening the Free example leaves private choices local and highlights both roles · " +
      suffix,
    async ({ page }, info) => {
      const { primary, reserve, bench, dumbbell, writes } = await open(
        page,
        style,
        "plans",
      );
      const matrix = reviewMatrix({ page, info, group: "catalog", style });
      const card = page.locator('[data-template="threeDays"]');
      await expect(card).toBeEnabled();
      await expect(card).toHaveCount(1);
      await matrix("example", {
        root: page.locator(".program-screen"),
        controls: "[data-template],[data-new-program]",
        onSize: async () => {
          await expect(card).toBeInViewport({ ratio: 0.98, timeout: 600 });
          const clear = await card.evaluate((button) => {
            const hero = button.closest(".book-empty")!;
            const art = hero.querySelector("svg")!.getBoundingClientRect();
            const copy = hero
              .querySelector("p:not(.kicker)")!
              .getBoundingClientRect();
            const rect = button.getBoundingClientRect();
            return (
              (art.right <= copy.left ||
                art.left >= copy.right ||
                art.bottom <= copy.top) &&
              button.contains(
                document.elementFromPoint(rect.left + 10, rect.bottom - 4),
              )
            );
          });
          expect
            .soft(clear, "Illustration or navigation obscures the template")
            .toBe(true);
        },
      });
      await card.click();
      await expect(page.locator("[data-builder-day]")).toHaveCount(3);
      await page.locator('[data-builder-day="0"]').click();
      const sheet = page.getByRole("dialog");
      const first = page.locator('[data-builder-item="0"]');
      const fields = first.locator('[data-goal="weight"]');
      await fields.first().fill(style.unit === "kg" ? "52,5" : "115");
      await first.locator("[data-builder-copy-weight]").click();
      const pick = async (key: string, id: string) => {
        await first.locator("[data-builder-" + key + "]").click();
        const entry = sheet.locator('[data-builder-pick="' + id + '"]');
        await expect(entry.locator("[data-builder-personal]")).toHaveCount(1);
        await entry.click();
      };
      await pick("replace", primary);
      await pick("alternative", reserve);
      await expect(first.locator("[data-builder-private]")).toHaveCount(2);
      await expect(fields.last()).toHaveValue(
        style.unit === "kg" ? "52,5" : "115",
      );
      await sheet.locator("[data-builder-day-done]").click();
      const warnings = page.locator("[data-builder-sharing]");
      const exercise =
        style.locale === "ru" ? "Мой вариант жима" : "My bench press";
      await expect(warnings.locator("[data-builder-blocked] b")).toHaveText([
        exercise + " 1",
        exercise + " 2",
      ]);
      await expect(warnings.locator("[data-builder-blocked]")).toHaveCount(2);
      await expect(page.locator("[data-builder-save]")).toBeEnabled();
      await matrix("sharing", {
        root: page.locator(".program-screen"),
        anchor: warnings,
        controls: "[data-builder-blocked],[data-builder-save]",
      });
      await warnings
        .locator('[data-builder-blocked="alternative"]')
        .press("Enter");
      const alt = first.locator('[data-builder-private="alternative"]');
      await expect(alt).toBeFocused();
      await expect(alt).toBeInViewport();
      await matrix("private", {
        root: sheet,
        anchor: alt,
        controls:
          "[data-builder-suggest],[data-builder-copy-weight],[data-builder-double],[data-builder-remove-alternative],[data-builder-day-done]",
      });
      await first
        .locator(
          '[data-builder-private="primary"] [data-builder-suggest="' +
            dumbbell.id +
            '"]',
        )
        .press("Enter");
      await expect(first.locator("[data-builder-weight-reset]")).toBeVisible();
      await expect(
        first.locator('[data-builder-load="perDumbbell"]'),
      ).toBeVisible();
      for (const field of await fields.all())
        await expect(field).toHaveValue("");
      await alt.locator('[data-builder-suggest="' + bench.id + '"]').click();
      await expect(first.locator("[data-builder-private]")).toHaveCount(0);
      await expect(first.locator("[data-builder-alternative]")).toContainText(
        bench[style.locale].name,
      );
      await sheet.locator("[data-builder-day-done]").click();
      await expect(warnings).toHaveCount(0);
      expect(writes).toEqual([]);
    },
  );

  test(
    "R04 · all six new exercises are usable with reduced motion and keyboard · " +
      suffix,
    async ({ page }, info) => {
      const { writes } = await open(page, style, "library");
      const matrix = reviewMatrix({ page, info, group: "catalog", style });
      const dialog = page.getByRole("dialog");
      for (const entry of catalog.slice(8)) {
        const name = entry[style.locale].name;
        const trigger = page.locator(".exercise-row").filter({ hasText: name });
        await expect(
          trigger.locator('[data-motion="' + entry.media + '"] svg'),
        ).toHaveCount(1);
        await trigger.press("Enter");
        await expect(dialog).toHaveAccessibleName(name);
        const diagram = dialog.locator(
          '[data-motion="' + entry.media + '"] svg.motion-figure',
        );
        await expect(diagram).toHaveAccessibleName(name);
        await expect(dialog.locator("[data-library-load]")).toHaveAttribute(
          "data-library-load",
          entry.load,
        );
        await expect(dialog.locator("ol li")).toHaveText(
          entry[style.locale].steps,
        );
        await expect(dialog.locator("a[target=_blank]")).toHaveAttribute(
          "href",
          entry.source,
        );
        const player = dialog.locator(".motion-controls button");
        await expect(player).toHaveAccessibleName(
          style.locale === "ru" ? "Воспроизвести" : "Play",
        );
        const original = await diagram.evaluate((el) => el.innerHTML);
        await matrix(entry.media, {
          root: dialog,
          controls: ".motion-controls button,.exercise-alt",
        });
        expect(await diagram.evaluate((el) => el.innerHTML)).toBe(original);
        await player.press("Enter");
        await expect
          .poll(() => diagram.evaluate((el) => el.innerHTML))
          .not.toBe(original);
        await player.press("Space");
        await expect(player).toHaveAccessibleName(
          style.locale === "ru" ? "Воспроизвести" : "Play",
        );
        const alt = catalog.find((c) => entry.alternatives.includes(c.id))!;
        await dialog.locator(".exercise-alt").click();
        await expect(dialog).toHaveAccessibleName(alt[style.locale].name);
        await expect(dialog.locator("[data-library-load]")).toHaveAttribute(
          "data-library-load",
          alt.load,
        );
        await page.keyboard.press("Escape");
        await expect(trigger).toBeFocused();
      }
      expect(writes).toEqual([]);
    },
  );
}
test("R04 · a partial exercise library cannot silently create a partial template", async ({
  page,
}) => {
  await open(page, styles[0], "plans", true);
  await expect(
    page.getByRole("heading", { name: programText[styles[0].locale].empty }),
  ).toBeVisible();
  await expect(page.locator('[data-template="threeDays"]')).toBeDisabled();
  await expect(page.locator('[data-template="body"]')).toBeEnabled();
  await expect(page.locator('[data-template="cycle"]')).toBeDisabled();
});
