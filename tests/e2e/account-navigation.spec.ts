import { emptyReport } from "../fixtures/analytics";
import { expect, test, type Page } from "@playwright/test";

test.use({ serviceWorkers: "block" });
const user = {
  id: "11111111-2222-4333-8444-555555555555",
  email: "example@example.invalid",
  displayName: "Саша",
  locale: "ru",
  theme: "dark",
  unit: "kg",
  timeZone: "Asia/Irkutsk",
  onboarded: true,
};
const endpoint = "**/api/v1/profile";
test.beforeEach(async ({ page }) => {
  await page.route("**/api/v1/analytics**", (r) =>
    r.fulfill({ json: emptyReport(user.id, r.request().url()) }),
  );
  await page.route("**/api/v1/programs", (r) =>
    r.fulfill({ json: { userId: user.id, programs: [] } }),
  );
  await page.route("**/api/v1/library", (r) =>
    r.fulfill({
      json: { userId: user.id, exercises: [], gyms: [], notes: [] },
    }),
  );
  await page.route("**/api/v1/training", (route) =>
    route.fulfill({ json: { userId: user.id, active: null, history: [] } }),
  );
});

async function section(page: Page, id: string) {
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    id,
  );
  await expect(page.locator('nav [aria-current="page"]')).toHaveAttribute(
    "data-section",
    id,
  );
  await expect(page).toHaveURL(new RegExp("#" + id + "$"));
  await expect(page.locator("main h1")).toBeFocused();
}

for (const mobile of [false, true]) {
  test.describe(mobile ? "mobile" : "desktop", () => {
    test.use({
      hasTouch: mobile,
      viewport: mobile
        ? { width: 360, height: 800 }
        : { width: 1440, height: 900 },
    });
    test("A04 · reach all five sections and return using browser history", async ({
      page,
    }) => {
      await page.route(endpoint, (route) => route.fulfill({ json: user }));
      await page.goto("/");
      await section(page, "home");
      await expect(page.locator("nav [data-section]")).toHaveCount(5);
      for (const id of ["workout", "plans", "progress", "profile", "home"]) {
        const link = page.locator(`nav [data-section="${id}"]`);
        if (mobile) await link.tap();
        else {
          // Each screen focuses its heading, immediately after navigation.
          for (let step = 0; step < 7; step++) {
            await page.keyboard.press("Shift+Tab");
            if (await link.evaluate((el) => document.activeElement === el))
              break;
          }
          await expect(link).toBeFocused();
          await expect(link).toHaveCSS("outline-style", "solid");
          await page.keyboard.press("Enter");
        }
        await section(page, id);
      }
      await page.goBack();
      await section(page, "profile");
    });
  });
}

test("A04 · long name and email wrap at 360 px", async ({ page }) => {
  const displayName = "Щ".repeat(64);
  const email = "w".repeat(64) + "@" + "m".repeat(58) + ".invalid";
  await page.setViewportSize({ width: 360, height: 800 });
  await page.route(endpoint, (route) =>
    route.fulfill({ json: { ...user, displayName, email } }),
  );
  await page.goto("/");
  for (const text of [displayName, email]) {
    if (text === email) await page.locator('[data-section="profile"]').click();
    const element = page.getByText(text).filter({ visible: true });
    await expect(element).toBeVisible();
    const overflow = await element.evaluate(async (el) => {
      await document.fonts.ready;
      return Math.max(
        el.scrollWidth - el.clientWidth,
        document.documentElement.scrollWidth - innerWidth,
      );
    });
    expect(overflow).toBe(0);
  }
});

test("profile loading, failed GET and successful retry", async ({ page }) => {
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  let calls = 0;
  await page.route(endpoint, async (route) => {
    if (route.request().method() !== "GET")
      return route.fulfill({ status: 405 });
    if (++calls === 1) {
      await pending;
      return route.fulfill({ status: 503 });
    }
    return route.fulfill({ json: user });
  });
  await page.goto("/#plans");
  await expect(page.locator("main").getByRole("status")).toHaveText(
    "Открываем дневник…",
  );
  release();
  await expect(page.locator("h1")).toHaveText(
    "Не удалось подключиться к сервису",
  );
  await page.getByRole("button", { name: "Повторить" }).click();
  await section(page, "plans");
  expect(calls).toBe(2);
});

test("offline while editing keeps the draft and blocks submission", async ({
  page,
  context,
}) => {
  let writes = 0;
  await page.route(endpoint, (route) => {
    if (route.request().method() !== "GET") writes++;
    return route.fulfill({ json: user });
  });
  await page.goto("/#profile");
  const name = page.locator('[name="displayName"]');
  const submit = page.locator('form [type="submit"]');
  await name.fill("Новое имя");
  await context.setOffline(true);
  await expect(
    page.locator("[data-account]").getByRole("status"),
  ).toContainText("Нет подключения");
  await expect(submit).toBeDisabled();
  await expect(page.locator("[data-signout]")).toBeDisabled();
  await name.press("Enter");
  await context.setOffline(false);
  await expect(submit).toBeEnabled();
  await expect(name).toHaveValue("Новое имя");
  expect(writes).toBe(0);
});

test("A04 · registration on the first guest frame survives the session redirect", async ({
  page,
}) => {
  await page.route(endpoint, (route) => route.fulfill({ status: 401 }));
  await page.addInitScript(() => {
    const watcher = new MutationObserver(() => {
      const login = document.querySelector('[data-account="login"]');
      if (!login) return;
      watcher.disconnect();
      // Navigate as soon as the expired session exposes the registration link.
      document.documentElement.dataset.firstGuestRoute = location.hash;
      login.querySelector<HTMLAnchorElement>('a[href="#register"]')?.click();
    });
    watcher.observe(document, {
      subtree: true,
      attributes: true,
      childList: true,
    });
  });
  await page.goto("/#workout");
  await expect(page.locator("html")).toHaveAttribute(
    "data-first-guest-route",
    "#login",
  );
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "register",
  );
  await expect(page).toHaveURL(/#register$/);
});
