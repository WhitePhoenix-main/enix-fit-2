import { expect, test, type Page } from "@playwright/test";
import { auditScreen } from "./auditScreen";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 10000,
  trace: "off",
});
test.describe.configure({ mode: "parallel", timeout: 180000 });

const views = [
  "home",
  "features",
  "pricing",
  "trainers",
  "help",
  "legal",
] as const;
type View = (typeof views)[number];
type Locale = "ru" | "en";
const inspect =
  "[data-site] :is(header,main,footer) :is(h1,h2,h3,h4,p,li,button,a,summary,label,input,th,td)";

async function open(page: Page, locale: Locale, view: View) {
  const path = "/" + locale + (view === "home" ? "" : "/" + view);
  const response = await page.goto(path);
  expect(response?.status(), path).toBe(200);
  const site = page.locator("[data-site]");
  await expect(page.locator("html")).toHaveAttribute("lang", locale);
  await expect(site).toHaveAttribute("lang", locale);
  await expect(site).toHaveAttribute("data-site", view);
  await expect(site.locator("main h1")).toBeVisible();
  await expect(site.locator("[data-site-theme]")).toBeEnabled();
  return site;
}

for (const locale of ["ru", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(
      "Website · six pages · " + locale + " · " + theme,
      async ({ page }, info) => {
        const failures: string[] = [];
        page.on("pageerror", (error) => failures.push(error.message));
        for (const view of views) {
          const site = await open(page, locale, view);
          if (view === "home") {
            await expect(site).toHaveAttribute("data-theme", "dark");
            if (theme === "light") {
              const toggle = site.locator("[data-site-theme]");
              await toggle.focus();
              await page.keyboard.press("Enter");
              await toggle.blur();
            }
          }
          // Full navigations exercise the saved theme without seeding browser state.
          await expect(site).toHaveAttribute("data-theme", theme);
          await auditScreen(
            "site",
            inspect,
            page,
            info,
            { locale, theme },
            view,
            "[data-site]",
          );
          if (
            process.env.ENIX_SHOTS === "1" &&
            ((locale === "ru" && theme === "dark") ||
              (locale === "en" && theme === "light"))
          ) {
            const viewport =
              locale === "ru"
                ? { width: 1440, height: 900 }
                : { width: 390, height: 844 };
            await page.setViewportSize(viewport);
            await site.evaluate(async () => {
              await document.fonts.ready;
              await new Promise<void>((ready) =>
                requestAnimationFrame(() =>
                  requestAnimationFrame(() => ready()),
                ),
              );
            });
            const name = [view, theme, locale, viewport.width, "full"].join(
              "-",
            );
            await page.screenshot({
              path: "test-results/site/" + name + ".png",
              fullPage: true,
              animations: "disabled",
            });
          }
        }
        expect(failures).toEqual([]);
      },
    );
  }

  test(
    "Website · mobile menu, keyboard and search · " + locale,
    async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const home = await open(page, locale, "home");
      const menu = home.locator("details[data-site-menu]");
      const trigger = menu.locator("summary");
      const features = menu.locator('a[href="/' + locale + '/features"]');
      await expect(trigger).toBeVisible();
      await expect(features).toBeHidden();
      await trigger.focus();
      await page.keyboard.press("Enter");
      await expect(features).toBeVisible();
      await features.focus();
      await page.keyboard.press("Escape");
      await expect(features).toBeHidden();
      await expect(trigger).toBeFocused();

      for (const view of ["help", "legal"] as const) {
        const site = await open(page, locale, view);
        const entries = site.locator("main details");
        const first = entries.first();
        const summary = first.locator("summary");
        const body = first.locator("p");
        await expect(summary).toBeVisible();
        await expect(body).toBeHidden();
        await summary.focus();
        await page.keyboard.press("Enter");
        await expect(body).toBeVisible();
        await expect(body).toHaveText(/\S/);
        await page.keyboard.press("Space");
        await expect(body).toBeHidden();
        await expect(summary).toBeFocused();
        if (view === "legal") continue;
        const count = await entries.count();
        expect(count).toBeGreaterThan(1);
        const search = site.locator('input[type="search"]');
        const empty = site.locator("[data-no-results]");
        await search.fill("  enix engine  ");
        await expect(entries).toHaveCount(1);
        await expect(summary).toContainText("Enix Engine");
        await search.fill("no-results-7bd2cc");
        await expect(entries).toHaveCount(0);
        await expect(empty).toBeVisible();
        await empty.getByRole("button").press("Enter");
        await expect(search).toHaveValue("");
        await expect(empty).toBeHidden();
        await expect(entries).toHaveCount(count);
      }
    },
  );
}
