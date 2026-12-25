import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { capture } from "./capture";

const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
const variants = ["a", "b", "c"] as const;
const root = (page: Page) =>
  page.locator("[data-home-variant][data-ready=true]");

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  viewport: { width: 390, height: 844 },
});
test.describe.configure({ mode: "parallel", timeout: 90000 });

async function select(page: Page, variant: (typeof variants)[number]) {
  const picker = page.locator("[data-home-picker]");
  if (await picker.isVisible()) await picker.selectOption(variant);
  else await page.locator('[data-variant="' + variant + '"]').click();
  await expect(root(page)).toHaveAttribute("data-home-variant", variant);
}

test.beforeEach(async ({ page }) => {
  await page.route("**/api/**", (route) => route.abort());
  page.on("request", (request) =>
    expect(new URL(request.url()).pathname).not.toMatch(/^\/api\//),
  );
});

for (const lang of ["ru", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(
      "R01 · three Carbon home screens · " + lang + " · " + theme,
      async ({ page }) => {
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        const unit = lang === "ru" ? "kg" : "lb";
        await page.goto(
          "/demo/home?" + new URLSearchParams({ lang, theme, unit }),
        );
        await expect(root(page)).toHaveAttribute("lang", lang);
        await expect(root(page)).toHaveAttribute("data-theme", theme);
        await expect(page.locator("nav [data-nav]")).toHaveCount(5);
        await page.evaluate(async () => {
          const image = new Image();
          image.src = "/carbon.webp";
          await image.decode();
          await document.fonts.ready;
        });
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          for (const variant of variants) {
            const label = [variant, theme, lang, width].join("-");
            await test.step(label, async () => {
              await select(page, variant);
              await page.mouse.move(0, 0);
              await page.evaluate(() => window.scrollTo(0, 0));
              await expect(
                root(page).locator("[data-last-load]").first(),
              ).toContainText(lang === "ru" ? "50 кг" : "110.2 lb");
              await expect(
                root(page).locator("[data-proposed-load]").first(),
              ).toContainText(lang === "ru" ? "52,5 кг" : "115.7 lb");
              await expect(page.locator("[data-week-count]")).toHaveText(
                "2 / 3",
              );
              const issues = await page.evaluate(() => {
                const problems: string[] = [];
                const doc = document.documentElement;
                if (doc.scrollWidth > doc.clientWidth)
                  problems.push("document");
                const nav = document
                  .querySelector("nav")!
                  .getBoundingClientRect();
                const floor = nav.top > 0 ? nav.top : innerHeight;
                for (const el of document.querySelectorAll<HTMLElement>(
                  "button, select, h1, h2, [data-hero], main p, main strong, main time",
                )) {
                  if (!el.getClientRects().length) continue;
                  const rect = el.getBoundingClientRect();
                  const name =
                    el.textContent?.trim().slice(0, 60) ||
                    el.outerHTML.slice(0, 55);
                  if (
                    rect.left < -1 ||
                    rect.right > doc.clientWidth + 1 ||
                    el.scrollWidth > el.clientWidth + 1
                  )
                    problems.push("bounds " + name);
                  if (
                    el.matches("button,select") &&
                    (rect.height < 43.9 || rect.width < 43.9)
                  )
                    problems.push("touch " + name);
                  if (el.matches("main .btn.primary") && rect.bottom > floor)
                    problems.push("fold " + name);
                }
                return problems;
              });
              expect.soft(issues, label).toEqual([]);
              await expect(page.locator("main .btn.primary")).toHaveCount(1);
              if (width === 390 || width === 1440) {
                await page.evaluate(() => {
                  if (document.activeElement instanceof HTMLElement)
                    document.activeElement.blur();
                });
                await capture(page, "test-results/home-concepts/" + label, {
                  width,
                  height,
                });
              }
              if (
                (width === 390 && lang === "ru") ||
                (width === 1440 && lang === "en")
              ) {
                const { violations } = await new AxeBuilder({ page })
                  .withTags([
                    "wcag2a",
                    "wcag2aa",
                    "wcag21a",
                    "wcag21aa",
                    "wcag22aa",
                  ])
                  .analyze();
                expect
                  .soft(
                    violations.flatMap((v) =>
                      v.nodes.map((n) => [v.id, n.target, n.failureSummary]),
                    ),
                    label,
                  )
                  .toEqual([]);
              }
            });
          }
        }
        expect(errors).toEqual([]);
      },
    );
  }
}

test("R01 · A starts with the plan, pause and sets survive switching layouts", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto("/demo/home?variant=a");
  await expect(root(page)).toHaveAttribute("data-home-variant", "a");
  const modal = page.getByRole("dialog");
  await page.locator("main [data-start]").click();
  await expect(modal.locator("[data-current-set]").first()).toContainText(
    "50 кг × 6",
  );
  const count = modal.locator("[data-set-count]");
  await expect(count).toHaveText("0 / 2");
  const lines = await count.evaluate((el) => {
    const label = el.parentElement!;
    return label.clientHeight / parseFloat(getComputedStyle(label).lineHeight);
  });
  expect(lines).toBeCloseTo(1, 1);
  await modal.locator("[data-mark]").first().click();
  await modal.locator("[data-pause]").click();
  await page.keyboard.press("Escape");
  for (const id of ["b", "c"] as const) {
    await select(page, id);
    await expect(page.locator("[data-hero]")).toContainText("На паузе");
    await expect(page.locator("[data-hero]")).toContainText("1 / 2");
  }
  await page.locator("main [data-start]").click();
  await expect(modal.locator("[data-mark]").first()).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await modal.locator("[data-pause]").click();
  await modal.locator("[data-mark]").nth(1).click();
  await modal.locator("[data-finish]").click();
  await expect(modal).toContainText("600 кг");
  await expect(modal.getByRole("button", { name: "Закрыть" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-hero] button")).toBeFocused();
  await expect(page.locator("[data-week-count]")).toHaveText("3 / 3");
  await page.locator('nav [data-nav="profile"]').click();
  await modal.locator("[data-reset]").click();
  await expect(page.locator("[data-week-count]")).toHaveText("2 / 3");
});

test("R01 · B distinguishes a completed day, rest and the next day", async ({
  page,
}) => {
  await page.goto("/demo/home?variant=b");
  const modal = page.getByRole("dialog");
  await expect(root(page)).toHaveAttribute("data-home-variant", "b");
  await page.locator('[data-day="9"]').press("Enter");
  await page.locator("[data-hero] button").click();
  await expect(modal).toContainText("24 кг · 3 × 10");
  await page.keyboard.press("Escape");
  await page.locator('[data-day="11"]').press("Space");
  await expect(page.locator("[data-hero]")).toContainText("День отдыха");
  await page.locator("[data-hero] button").press("Enter");
  await expect(page.locator('[data-day="12"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(page.locator("[data-hero] [data-start]")).toBeFocused();
  await page.locator("[data-history]").first().click();
  await expect(modal).toContainText("24 кг · 3 × 10");
  await page.keyboard.press("Escape");
  await expect(page.locator("[data-history]").first()).toBeFocused();
  await page.locator("main [data-start]").click();
  await expect(modal.locator("[data-current-set]")).toHaveCount(2);
});

test("R01 · C keeps original targets separate from a one-time increase", async ({
  page,
}) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/demo/home?variant=c");
  const modal = page.getByRole("dialog");
  await expect(root(page)).toHaveAttribute("data-home-variant", "c");
  await page.locator("main [data-goal]").press("Enter");
  await expect(modal.locator("[data-source]")).toHaveCount(2);
  await modal.locator("[data-keep]").press("Enter");
  await expect(page.locator("[data-hero]")).toContainText("50 кг");
  await expect(page.locator("[data-hero] [data-start]")).toBeFocused();
  await page.locator("main [data-goal]").click();
  await modal.locator("[data-accept]").press("Enter");
  await select(page, "a");
  await expect(page.locator("[data-hero]")).toContainText("52,5 кг");
  for (const section of ["plans", "progress", "workout"]) {
    await page.locator('[data-nav="' + section + '"]').click();
    await expect(modal).toBeVisible();
    if (section === "plans")
      await expect(modal).toContainText("50 кг · 2 × 6–8");
    await page.keyboard.press("Escape");
  }
  await page.locator("main [data-start]").click();
  await expect(modal.locator("[data-current-set]").first()).toContainText(
    "52,5 кг × 6",
  );
  await page.keyboard.press("Escape");
  await page.locator("[data-locale]").click();
  await page.locator("[data-unit]").click();
  await page.locator("[data-theme-toggle]").click();
  await expect(root(page)).toHaveAttribute("lang", "en");
  await expect(root(page)).toHaveAttribute("data-theme", "light");
  await page.locator("main [data-start]").click();
  await expect(modal.locator("[data-current-set]").first()).toContainText(
    "115.7 lb × 6",
  );
  await page.reload();
  await expect(page.locator("[data-hero]")).toContainText("110.2 lb");
});
