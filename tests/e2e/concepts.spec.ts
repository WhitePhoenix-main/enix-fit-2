import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";

const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
const screens = ["home", "workout", "progress"];
const root = (page: Page) => page.locator('[data-concept][data-ready="true"]');
const button = (page: Page, key: string) =>
  page.locator(`[data-${key}]:visible`).first();

async function open(
  page: Page,
  concept: string,
  theme: string,
  lang: string,
  screen = "home",
  state = "normal",
) {
  const query = new URLSearchParams({
    concept,
    screen,
    theme,
    lang,
    state,
    freeze: "1",
  });
  await page.goto(`/demo?${query}`, { waitUntil: "domcontentloaded" });
  const app = root(page);
  await expect(app).toHaveAttribute("data-concept", concept);
  await expect(app).toHaveAttribute("data-theme", theme);
  await expect(app).toHaveAttribute("lang", lang);
  await expect(app).toHaveAttribute("data-screen", screen);
  await expect(app).toHaveAttribute("data-state", state);
}

async function checkView(page: Page, screen: string) {
  await expect(root(page)).toHaveAttribute("data-screen", screen);
  await expect(page.locator("h1:visible")).toHaveText(/\S/);
  const overflow = await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo({ top: 0, behavior: "instant" });
    // Let responsive charts remeasure after the viewport or screen changes.
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
    return (
      document.documentElement.scrollWidth -
      document.documentElement.clientWidth
    );
  });
  expect
    .soft(overflow, `${screen} at ${page.viewportSize()?.width}px`)
    .toBeLessThanOrEqual(0);
}

test.describe.configure({ mode: "parallel", timeout: 90_000 });

for (const concept of ["carbon", "pulse", "tempo"]) {
  for (const theme of ["light", "dark"]) {
    for (const lang of ["ru", "en"]) {
      test(`layout · ${concept} · ${theme} · ${lang}`, async ({ page }) => {
        const errors: string[] = [];
        page.on("pageerror", (error) => errors.push(error.message));
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          if (width === sizes[0][0]) await open(page, concept, theme, lang);
          for (const screen of screens) {
            await test.step(`${width}×${height} · ${screen}`, async () => {
              if ((await root(page).getAttribute("data-screen")) !== screen) {
                await button(page, `nav="${screen}"`).click();
              }
              await checkView(page, screen);
              if (
                process.env.ENIX_SHOTS === "1" &&
                lang === "ru" &&
                [390, 1440].includes(width)
              ) {
                await page.screenshot({
                  path: `test-results/review/${concept}-${screen}-${theme}-${lang}-${width}.png`,
                  fullPage: false,
                  animations: "disabled",
                });
              }
            });
          }
        }
        expect(errors).toEqual([]);
      });
    }

    for (const [width, height, lang] of [
      [1440, 900, "ru"],
      [390, 844, "en"],
    ] as const)
      test(`axe · ${concept} · ${theme} · ${lang}`, async ({ page }, info) => {
        await page.setViewportSize({ width, height });
        await open(page, concept, theme, lang);
        for (const screen of screens) {
          if (screen !== "home") await button(page, `nav="${screen}"`).click();
          await checkView(page, screen);
          const { violations, incomplete } = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze();
          await info.attach(`axe-${screen}.json`, {
            contentType: "application/json",
            body: JSON.stringify({ violations, incomplete }, null, 2),
          });
          const issues = violations.flatMap(({ id, helpUrl, nodes }) =>
            nodes.map(
              ({ target, failureSummary }) =>
                `${id} · ${target} · ${failureSummary} · ${helpUrl}`,
            ),
          );
          expect.soft(issues, `${concept} · ${theme} · ${screen}`).toEqual([]);
        }
      });
  }

  test(`progress states and retry · ${concept}`, async ({ page }) => {
    for (const theme of ["dark", "light"])
      for (const lang of ["ru", "en"]) {
        for (const state of ["empty", "loading", "offline", "error"]) {
          await open(page, concept, theme, lang, "progress", state);
          for (const [width, height] of sizes) {
            await page.setViewportSize({ width, height });
            await checkView(page, "progress");
            await expect(
              page
                .getByRole("main")
                .getByRole(state === "error" ? "alert" : "status"),
            ).toContainText(/\S/);
          }
        }
        await button(page, "retry").click();
        await expect(root(page)).toHaveAttribute("data-state", "normal");
        await checkView(page, "progress");
      }
  });

  test(`start, log a set and change preferences · ${concept}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, concept, "dark", "ru");
    await button(page, "start").click();
    await checkView(page, "workout");
    const set = button(page, 'set="3"');
    await expect(set).toHaveAttribute("aria-pressed", "false");
    await set.click();
    await expect(set).toHaveAttribute("aria-pressed", "true");
    await button(page, "theme-toggle").click();
    await expect(root(page)).toHaveAttribute("data-theme", "light");
    await button(page, "locale").click();
    await expect(root(page)).toHaveAttribute("lang", "en");
    const unit = button(page, "unit");
    const unitLabel = () =>
      unit.evaluate((el) => [el.textContent, el.getAttribute("aria-label")]);
    const before = await unitLabel();
    await unit.click();
    await expect.poll(unitLabel).not.toEqual(before);
    await expect(set).toHaveAttribute("aria-pressed", "true");
  });
}

test("keyboard and decimal editing, pause, recovery and demo completion", async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 800 });
  await open(page, "carbon", "dark", "ru", "workout");
  const edit = page.getByRole("button", { name: /Изменить подход 3/ });
  await edit.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Вес, кг").fill("82,5");
  await dialog.getByLabel("Повторы").fill("0");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("alert")).toBeVisible();
  await dialog.getByLabel("Повторы").fill("7");
  await page.keyboard.press("Enter");
  await expect(edit).toContainText("82,5");
  await page.getByRole("button", { name: "Пауза" }).click();
  await expect(edit).toBeDisabled();
  await page.locator(".continue").click();
  await page.locator("select").selectOption("pulse");
  await expect(root(page)).toHaveAttribute("data-concept", "pulse");
  await expect(page).toHaveURL(/\/demo\?.*concept=pulse\b/);
  await expect(edit).toContainText("82,5");
  await page.getByRole("button", { name: "Завершить" }).click();
  await page.keyboard.press("Escape");
  await expect(dialog).not.toBeVisible();
  await page.getByRole("button", { name: "Завершить" }).click();
  await dialog.getByRole("button", { name: "Завершить" }).click();
  await expect(page.locator("h1")).toHaveText("Тренировка завершена");
  await page.getByRole("button", { name: "Повторить демо" }).click();
  await expect(edit).toContainText("80");
});
test("analytics shows underlying values for both metrics and periods", async ({
  page,
}) => {
  await open(page, "tempo", "light", "en", "progress");
  await page.getByRole("button", { name: "Bench press", exact: true }).click();
  await page.getByRole("button", { name: "4 wk" }).click();
  await page.getByRole("button", { name: "Show data" }).click();
  await expect(page.getByRole("dialog").locator(".row b")).toHaveCount(5);
  await expect(page.getByRole("dialog")).toContainText("80");
});
