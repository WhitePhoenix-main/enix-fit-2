import { emptyReport } from "../fixtures/analytics";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";

const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
const screens = {
  guest: ["login", "register"],
  onboarding: ["setup"],
  member: ["home", "workout", "plans", "progress", "profile"],
} as const;

// Isolate the page-level profile fixture. Installation and caching have their own tests.
test.use({ serviceWorkers: "block" });
test.describe.configure({ mode: "parallel", timeout: 90_000 });

async function audit(page: Page, info: TestInfo, label: string) {
  const { violations, incomplete } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  await info.attach(`axe-${label}.json`, {
    contentType: "application/json",
    body: JSON.stringify({ violations, incomplete }, null, 2),
  });
  const issues = violations.flatMap(({ id, helpUrl, nodes }) =>
    nodes.map(
      ({ target, failureSummary }) =>
        `${id} · ${target} · ${failureSummary} · ${helpUrl}`,
    ),
  );
  expect.soft(issues, label).toEqual([]);
}

async function checkLayout(page: Page, label: string) {
  const heading = page.locator("h1");
  await expect(heading).toBeVisible();
  await expect(heading).toHaveText(/\S/);
  const overflow = await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo({ top: 0, behavior: "instant" });
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
    const doc = document.documentElement;
    // Fixed navigation can be clipped without expanding the document's scroll width.
    const clipped = [...document.querySelectorAll("h1, [data-section]")]
      .filter((element) => {
        const { width, left, right } = element.getBoundingClientRect();
        return width > 0 && (left < -1 || right > doc.clientWidth + 1);
      })
      .map((element) => element.textContent?.trim());
    return { extraWidth: doc.scrollWidth - doc.clientWidth, clipped };
  });
  expect.soft(overflow, label).toEqual({ extraWidth: 0, clipped: [] });
}

for (const state of ["guest", "onboarding", "member"] as const) {
  for (const lang of ["ru", "en"] as const) {
    for (const theme of ["dark", "light"] as const) {
      test(`account · ${state} · ${lang} · ${theme}`, async ({
        page,
      }, info) => {
        const errors: string[] = [];
        const userId = "11111111-2222-4333-8444-555555555555";
        await page.route("**/api/v1/analytics**", (r) =>
          r.fulfill({ json: emptyReport(userId, r.request().url()) }),
        );
        await page.route("**/api/v1/programs", (r) =>
          r.fulfill({ json: { userId, programs: [] } }),
        );
        await page.route("**/api/v1/library", (r) =>
          r.fulfill({ json: { userId, exercises: [], gyms: [], notes: [] } }),
        );
        await page.route("**/api/v1/training", (route) =>
          route.fulfill({
            json: {
              userId: "11111111-2222-4333-8444-555555555555",
              active: null,
              history: [],
            },
          }),
        );
        page.on("pageerror", (error) => errors.push(error.message));
        await page.route("**/api/v1/profile", (route) => {
          if (route.request().method() !== "GET")
            return route.fulfill({ status: 405 });
          if (state === "guest") return route.fulfill({ status: 401 });
          return route.fulfill({
            json: {
              id: "11111111-2222-4333-8444-555555555555",
              email: "alex@example.invalid",
              displayName: "Alex",
              locale: lang,
              theme,
              unit: "kg",
              timeZone: "Asia/Irkutsk",
              onboarded: state === "member",
            },
          });
        });

        await page.setViewportSize({ width: 360, height: 800 });
        const [profile] = await Promise.all([
          page.waitForResponse("**/api/v1/profile"),
          page.goto("/"),
        ]);
        expect(profile.status()).toBe(state === "guest" ? 401 : 200);
        const app = page.locator("[data-account]");
        await expect(app).toHaveAttribute("data-account", screens[state][0]);
        if (state === "guest") {
          await expect(app).toHaveAttribute("lang", "ru");
          await expect(app).toHaveAttribute("data-theme", "dark");
          if (lang === "en") await app.locator("[data-lang]:visible").click();
          if (theme === "light")
            await app.locator("[data-theme-toggle]:visible").click();
        }

        for (const screen of screens[state]) {
          if (screen === "register") {
            await page.evaluate(() => {
              location.hash = "register";
            });
          } else if (state === "member" && screen !== "home") {
            await app.locator(`[data-section="${screen}"]:visible`).click();
          }
          await expect(app).toHaveAttribute("data-account", screen);
          await expect(app).toHaveAttribute("lang", lang);
          await expect(app).toHaveAttribute("data-theme", theme);
          for (const [width, height] of sizes) {
            const label = `${screen}-${theme}-${lang}-${width}`;
            await test.step(label, async () => {
              await page.setViewportSize({ width, height });
              await page.mouse.move(0, 0);
              await checkLayout(page, label);
              if (
                process.env.ENIX_SHOTS === "1" &&
                [390, 1440].includes(width) &&
                [
                  "login",
                  "register",
                  "setup",
                  "home",
                  "profile",
                  "workout",
                ].includes(screen)
              ) {
                await page.screenshot({
                  path: `test-results/account/${label}.png`,
                  fullPage: false,
                  animations: "disabled",
                });
              }
              if (
                (width === 390 && lang === "ru" && theme === "dark") ||
                (width === 1440 && lang === "en" && theme === "light")
              ) {
                await audit(page, info, label);
              }
            });
          }
        }
        expect(errors).toEqual([]);
      });
    }
  }
}
