import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";
import { libraryText } from "../../packages/i18n/library";

const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
const profile = {
  id: "11111111-2222-4333-8444-555555555555",
  email: "alex@example.invalid",
  displayName: "Alex",
  locale: "ru",
  theme: "dark",
  unit: "kg",
  timeZone: "Asia/Irkutsk",
  onboarded: true,
};
const library = {
  userId: profile.id,
  exercises: catalog.map((exercise) => ({ ...exercise, custom: false })),
  gyms: [],
  notes: [],
};
const bench = catalog.find((exercise) => exercise.media === "bench")!;
const endpoint = "**/api/v1/library";

test.use({ serviceWorkers: "block", reducedMotion: "reduce" });
test.describe.configure({ mode: "parallel", timeout: 90_000 });

async function mockProfile(page: Page, user = profile, active = () => true) {
  await page.route("**/api/v1/profile", (route) => {
    if (route.request().method() !== "GET")
      return route.fulfill({ status: 405 });
    return route.fulfill(active() ? { json: user } : { status: 401 });
  });
}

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
  const overflow = await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo({ top: 0, behavior: "instant" });
    const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
    if (dialog) dialog.scrollTop = 0;
    await new Promise<void>((done) =>
      requestAnimationFrame(() => requestAnimationFrame(() => done())),
    );
    const doc = document.documentElement;
    const issues: string[] = [];
    if (doc.scrollWidth > doc.clientWidth)
      issues.push(`document +${doc.scrollWidth - doc.clientWidth}px`);
    // The sheet is a fixed portal. Its scroll width is independent of the page.
    const bounds = dialog?.getBoundingClientRect();
    if (bounds && (bounds.top < -1 || bounds.bottom > doc.clientHeight + 1))
      issues.push("dialog outside viewport vertically");
    for (const element of document.querySelectorAll(
      'main h1, [role="dialog"], [role="dialog"] :is(h2,h3)',
    )) {
      const { left, right } = element.getBoundingClientRect();
      const parent =
        element !== dialog && dialog?.contains(element) ? bounds : null;
      if (
        left < (parent?.left ?? 0) - 1 ||
        right > (parent?.right ?? doc.clientWidth) + 1 ||
        element.scrollWidth > element.clientWidth + 1 ||
        (element !== dialog && element.scrollHeight > element.clientHeight + 1)
      ) {
        issues.push(
          `${element.tagName} · ${element.textContent?.trim().slice(0, 60)}`,
        );
      }
    }
    return issues;
  });
  expect.soft(overflow, label).toEqual([]);
}

for (const lang of ["ru", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`library · ${lang} · ${theme}`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      await mockProfile(page, { ...profile, locale: lang, theme });
      await page.route(endpoint, (route) =>
        route.fulfill(
          route.request().method() === "GET"
            ? { json: library }
            : { status: 405 },
        ),
      );
      await page.setViewportSize({ width: 360, height: 800 });
      await page.goto("/#library");
      const t = libraryText[lang];
      const app = page.locator('[data-account="library"]');
      await expect(app).toHaveAttribute("lang", lang);
      await expect(app).toHaveAttribute("data-theme", theme);
      await expect(app.locator("h1")).toHaveText(t.title);
      await expect(app.locator(".exercise-row")).toHaveCount(catalog.length);
      const dialog = page.getByRole("dialog");
      const titles = {
        detail: bench[lang].name,
        create: t.create,
        gym: t.newGym,
      };
      for (const screen of ["list", "detail", "create", "gym"] as const) {
        if (screen !== "list") {
          const button = screen === "gym" ? t.gyms : titles[screen];
          const trigger = app.getByRole("button", {
            name: button,
            exact: screen !== "detail",
          });
          await trigger.click();
          if (screen === "gym") {
            await expect(dialog).toHaveAccessibleName(t.gyms);
            await dialog
              .getByRole("button", { name: t.newGym, exact: true })
              .click();
          }
          await expect(dialog).toHaveAccessibleName(titles[screen]);
          await expect(
            page
              .locator(`[lang="${lang}"][data-theme="${theme}"]`)
              .getByRole("dialog"),
          ).toBeVisible();
          await expect(dialog.locator("h2")).toBeVisible();
          await expect(
            dialog.getByRole("button", { name: t.close, exact: true }),
          ).toBeFocused();
          if (screen === "detail") {
            await expect(
              dialog.getByRole("button", {
                name: lang === "ru" ? "Воспроизвести" : "Play",
                exact: true,
              }),
            ).toBeVisible();
            await expect(dialog.locator("ol li")).toHaveText(bench[lang].steps);
          } else {
            await expect(
              dialog.getByRole("textbox", {
                name: screen === "gym" ? t.gymName : t.name,
                exact: true,
              }),
            ).toBeVisible();
          }
        }
        for (const [width, height] of sizes) {
          const label = `${screen}-${theme}-${lang}-${width}`;
          await test.step(label, async () => {
            await page.setViewportSize({ width, height });
            await page.mouse.move(0, 0);
            if (screen === "list")
              await expect(app.locator("h1")).toBeVisible();
            else await expect(dialog).toBeVisible();
            await checkLayout(page, label);
            if (process.env.ENIX_SHOTS === "1" && [390, 1440].includes(width)) {
              await page.screenshot({
                path: `test-results/library/${label}.png`,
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
        if (screen !== "list") {
          await page.keyboard.press("Escape");
          await expect(dialog).toHaveCount(0);
          await expect(
            app.getByRole("button", {
              name: screen === "gym" ? t.gyms : titles[screen],
              exact: screen !== "detail",
            }),
          ).toBeFocused();
        }
      }
      expect(errors).toEqual([]);
    });
  }
}

test("library · loading, failed request and retry", async ({ page }) => {
  await mockProfile(page);
  const { promise, resolve } = Promise.withResolvers<void>();
  let calls = 0;
  await page.route(endpoint, async (route) => {
    if (route.request().method() !== "GET")
      return route.fulfill({ status: 405 });
    if (++calls === 1) {
      await promise;
      return route.fulfill({ status: 503 });
    }
    return route.fulfill({ json: library });
  });
  await page.goto("/#library");
  const t = libraryText.ru;
  const main = page.getByRole("main");
  try {
    await expect(main.getByRole("status")).toHaveText(t.loading);
    await expect(main.getByRole("searchbox")).toHaveCount(0);
  } finally {
    resolve();
  }
  await expect(main.getByRole("alert")).toHaveText(t.error);
  await main.getByRole("button", { name: t.retry }).click();
  await expect(main.locator(".exercise-row")).toHaveCount(catalog.length);
  await expect(main.getByRole("alert")).toHaveCount(0);
  expect(calls).toBe(2);
});

for (const failure of ["expired session", "stale userId"] as const) {
  test(`library · recheck session on ${failure}`, async ({ page }) => {
    let active = true;
    await mockProfile(page, profile, () => active);
    await page.route(endpoint, (route) => {
      active = false;
      return route.fulfill(
        failure === "expired session"
          ? { status: 401 }
          : {
              json: {
                ...library,
                userId: "99999999-2222-4333-8444-555555555555",
              },
            },
      );
    });
    await page.goto("/#library");
    await expect(page.locator("[data-account]")).toHaveAttribute(
      "data-account",
      "login",
    );
    await expect(page).toHaveURL(/#login$/);
    await expect(page.locator(".exercise-row")).toHaveCount(0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(active).toBe(false);
  });
}

test("library · failure of a resource check with valid profile allows a manual retry", async ({
  page,
}) => {
  let checks = 0;
  let loads = 0;
  await mockProfile(page, profile, () => {
    checks++;
    return true;
  });
  await page.route(endpoint, (route) =>
    route.fulfill(++loads === 1 ? { status: 403 } : { json: library }),
  );
  await page.goto("/#library");
  await expect.poll(() => checks).toBe(2);
  await expect(page.getByRole("main").getByRole("alert")).toHaveText(
    libraryText.ru.error,
  );
  expect(loads).toBe(1);
  await page.getByRole("button", { name: libraryText.ru.retry }).click();
  await expect(page.locator(".exercise-row")).toHaveCount(catalog.length);
  expect(loads).toBe(2);
});
