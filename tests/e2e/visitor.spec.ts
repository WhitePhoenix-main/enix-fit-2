import { reviewMatrix, styles } from "./review-layout";
import { capture } from "./capture";
import { expect, test } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { billingText } from "../../packages/i18n/billing";
test.use({
  serviceWorkers: "block",
  trace: "off",
  screenshot: "off",
  video: "off",
  actionTimeout: 8000,
});
test.describe.configure({ timeout: 60000 });
for (const lang of ["ru", "en"] as const) {
  test(
    "W01 · " +
      lang +
      " · try three sets, clear results, compare plans and open a demo",
    async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 });
      const posted: string[] = [];
      page.on("request", (r) => {
        if (
          r.method() !== "GET" ||
          new URL(r.url()).pathname.startsWith("/api/")
        )
          posted.push(r.method());
      });
      await page.goto("/" + lang);
      await expect(page.locator("[data-site-theme]")).toBeEnabled();
      await page.locator('a[href="#try"]').click();
      const trial = page.locator("[data-trial]"),
        save = trial.locator("[data-try-save]"),
        total = trial.locator("[data-volume]"),
        controls = trial.locator(".try-input button");
      await expect(total).toHaveText(/^0 /);
      await save.click();
      await expect(total).toHaveText(/^480 /);
      await controls.nth(1).click();
      await controls.nth(2).click();
      await save.click();
      await expect(total).toHaveText(/^917[,.]5 /);
      await save.click();
      await expect(total).toHaveText(/^1\D355 /);
      await expect(trial.locator('[data-completed="true"]')).toHaveCount(3);
      if (process.env.ENIX_SHOTS === "1") {
        await trial.evaluate((el) => el.scrollIntoView({ block: "center" }));
        await page.screenshot({
          path: "test-results/site/example-dark-" + lang + "-390.png",
          animations: "disabled",
        });
      }
      await save.click();
      await expect(total).toHaveText(/^0 /);
      const pounds = trial.locator(".segment button").last();
      await pounds.click();
      await save.click();
      await expect(total).toHaveText(/^1\D080 /);
      await expect(pounds).toBeDisabled();
      await page.reload();
      await expect(total).toHaveText(/^0 /);
      await page
        .locator('.site-footer a[href="/' + lang + '/pricing"]')
        .click();
      const items = page.locator("main li");
      await expect(items).toHaveText(billingText[lang].rows);
      await expect(page.locator("main form")).toHaveCount(0);
      await page.locator('main a[href="/' + lang + '/trainers"]').click();
      await expect(page.locator('[data-site="trainers"]')).toBeVisible();
      await page.locator(".site-head .wordmark").click();
      await page.locator('[data-entry="demo"]').click();
      await expect(
        page.locator('[data-ready="true"][data-concept="carbon"]'),
      ).toHaveAttribute("lang", lang);
      expect(posted).toEqual([]);
    },
  );
}
test("W01 · language, theme, sign in, registration and return to existing journal", async ({
  page,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires migrated local API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  await page.goto("/ru");
  await page.locator("[data-site-theme]").click();
  await page.locator("[data-site-locale]").click();
  const site = page.locator('[data-site="home"][lang="en"]');
  await expect(site).toHaveAttribute("data-theme", "light");
  await page.locator('[data-entry="login"]').click();
  const account = page.locator("[data-account]");
  await expect(account).toHaveAttribute("data-account", "login");
  await expect(account).toHaveAttribute("lang", "en");
  await expect(account).toHaveAttribute("data-theme", "light");
  await page.locator("[data-site-about]").click();
  await expect(site).toHaveAttribute("data-theme", "light");
  await page.locator('.site-hero [data-entry="register"]').click();
  await expect(account).toHaveAttribute("data-account", "register");
  await expect(account).toHaveAttribute("lang", "en");
  await expect(account).toHaveAttribute("data-theme", "light");
  const form = page.locator("form");
  await form.locator('[name="email"]').fill(randomUUID() + "@example.invalid");
  await form.locator('[name="password"]').fill(randomUUID());
  await form.locator('[type="submit"]').click();
  await expect(account).toHaveAttribute("data-account", "setup");
  await expect(account).toHaveAttribute("lang", "en");
  await form.locator('[name="displayName"]').fill("Robin");
  await form.locator("select").selectOption("Asia/Irkutsk");
  await form.locator('[type="submit"]').click();
  await expect(account).toHaveAttribute("data-account", "home");
  await page.goto("/ru/pricing");
  await expect(page.locator("body")).not.toContainText("Robin");
  await page.locator('main [data-entry="register"]').click();
  await expect(account).toHaveAttribute("data-account", "home");
  await expect(account).toHaveAttribute("lang", "en");
  await expect(account).toHaveAttribute("data-theme", "light");
});

test.describe("R07 · three-set volume and a separate progression", () => {
  test.describe.configure({ mode: "parallel", timeout: 100000 });
  for (const style of styles) {
    const { locale, theme } = style;
    test(locale + " · " + theme, async ({ page }, info) => {
      const writes: string[] = [];
      const errors: string[] = [];
      page.on("pageerror", (e) => errors.push(e.message));
      page.on("request", (r) => {
        if (
          r.method() !== "GET" ||
          new URL(r.url()).pathname.startsWith("/api/")
        )
          writes.push(r.method());
      });
      const ru = locale === "ru";
      await page.setViewportSize({ width: 390, height: 844 });
      await page.goto("/" + locale);
      const toggle = page.locator("[data-site-theme]");
      await expect(toggle).toBeEnabled();
      if (theme === "light") await toggle.click();
      const box = page.locator("[data-trial]");
      const save = box.locator("[data-try-save]"),
        volume = box.locator("[data-volume]");
      const plan = box.locator("[data-entry=plan]");
      await expect(plan).toHaveCount(0);
      const matrix = reviewMatrix({ page, info, group: "site", style });
      const controls = "button,[data-entry=plan]";
      await page.locator('a[href="#try"]').click();
      await matrix("input", { root: box, anchor: box, controls });
      for (const unit of ["kg", "lb"] as const) {
        await page.setViewportSize({ width: 390, height: 844 });
        if (unit === "lb") await box.locator(".segment button").last().click();
        await save.click();
        await save.click();
        await expect(plan).toHaveCount(0);
        await save.click();
        await expect(box.locator("[data-try-result]")).toBeFocused();
        await expect(volume).toHaveText(
          unit === "kg" ? /^1\D440 / : /^3\D240 lb$/,
        );
        const facts = box.locator("[data-try-progression]");
        await expect(facts).toBeVisible();
        await expect(box.locator("[data-try-source]")).toContainText(
          /DP-B.*6–8/,
        );
        const weight = unit === "kg" ? (ru ? "50 кг" : "50 kg") : "110 lb";
        await expect(box.locator("[data-try-session] strong")).toHaveText(
          Array(2).fill(weight + " · 2 × 8"),
        );
        await expect(box.locator("[data-try-step]")).toHaveText(
          unit === "kg" ? (ru ? "+2,5 кг" : "+2.5 kg") : "+5 lb",
        );
        await expect(box.locator("[data-try-target]")).toHaveText(
          (unit === "kg" ? (ru ? "52,5 кг" : "52.5 kg") : "115 lb") +
            " · 2 × 6",
        );
        await expect(plan).toHaveAttribute(
          "href",
          "/?lang=" + locale + "&theme=" + theme + "#plans/new",
        );
        await expect(plan).toHaveAccessibleName(
          ru ? "Создать свой план" : "Create my plan",
        );
        await page.keyboard.press("Tab");
        await expect(plan).toBeFocused();
        await page.keyboard.press("Tab");
        await expect(save).toBeFocused();
        await save.blur();
        await matrix(unit === "kg" ? "volume" : "volume-lb", {
          root: box,
          anchor: box,
          controls,
          onSize: async () => {
            await expect(plan).toBeInViewport({ ratio: 1 });
            await expect(volume).toBeInViewport({ ratio: 1 });
          },
        });
        await save.click();
        await expect(volume).toHaveText(/^0 /);
        await expect(facts).toHaveCount(0);
        await expect(plan).toHaveCount(0);
      }
      expect(errors).toEqual([]);
      expect(writes).toEqual([]);
    });
  }
});
test("R07 · the blank plan link allows registration and login", async ({
  page,
}) => {
  await page.route("**/api/v1/profile", (route) =>
    route.fulfill({ status: 401 }),
  );
  await page.goto("/?lang=en&theme=light#plans/new");
  const account = page.locator("[data-account]");
  await expect(account).toHaveAttribute("data-account", "register");
  await account.locator('a[href="#plans/new/login"]').click();
  await expect(account).toHaveAttribute("data-account", "login");
  await account.locator('a[href="#plans/new"]').click();
  await expect(account).toHaveAttribute("data-account", "register");
  await expect(account).toHaveAttribute("lang", "en");
  await expect(account).toHaveAttribute("data-theme", "light");
});

test("R07 · @live blank plan after registration, existing session, login and no demo writes", async ({
  page,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires migrated local API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  await page.setViewportSize({ width: 390, height: 844 });
  const email = randomUUID() + "@example.invalid",
    password = randomUUID();
  const account = page.locator("[data-account]");
  const changes: string[] = [];
  page.on("request", (req) => {
    const route = new URL(req.url()).pathname;
    if (
      req.method() !== "GET" &&
      /^\/api\/v1\/(training|programs|engine|library)/.test(route)
    )
      changes.push(route);
  });
  async function trial() {
    await page.goto("/en");
    const site = page.locator("[data-site]");
    const toggle = site.locator("[data-site-theme]");
    await expect(toggle).toBeEnabled();
    if ((await site.getAttribute("data-theme")) !== "light")
      await toggle.click();
    await site.locator("[data-trial] .segment button").last().click();
    for (let i = 0; i < 3; i++) await site.locator("[data-try-save]").click();
    await expect(site.locator("[data-try-target]")).toContainText("115 lb");
    await site.locator("[data-entry=plan]").click();
  }
  async function signIn() {
    await account.locator('[name="email"]').fill(email);
    await account.locator('[name="password"]').fill(password);
    await account.locator('form [type="submit"]').click();
  }
  async function empty() {
    const log = await page.request.get("/api/v1/training");
    expect(log.ok()).toBe(true);
    expect(await log.json()).toMatchObject({ history: [], active: null });
    const plans = await page.request.get("/api/v1/programs");
    expect(plans.ok()).toBe(true);
    expect((await plans.json()).programs).toEqual([]);
    expect(changes).toEqual([]);
  }
  async function editor() {
    await expect(account).toHaveAttribute("data-account", "plans");
    await expect(account).toHaveAttribute("lang", "en");
    await expect(account).toHaveAttribute("data-theme", "light");
    await expect(account.locator("[data-builder-name]")).toHaveValue("");
    await expect(page).toHaveURL(/#plans$/);
    await expect(account.locator("[data-builder-item]")).toHaveCount(0);
    await empty();
  }
  await trial();
  await expect(account).toHaveAttribute("data-account", "register");
  await signIn();
  await expect(account).toHaveAttribute("data-account", "setup");
  await account.locator('[name="displayName"]').fill("Robin");
  await account.locator('[name="timeZone"]').selectOption("Asia/Irkutsk");
  await account.locator('form [type="submit"]').click();
  await editor();
  await capture(page, "test-results/site/live-blank-light-en-390", {
    width: 390,
    height: 844,
  });
  await account.locator("[data-builder-cancel]").click();
  await expect(account.locator("[data-new-program]")).toBeVisible();
  await page.reload();
  await expect(account.locator("[data-new-program]")).toBeVisible();
  await trial();
  await editor();
  await account.locator("[data-builder-cancel]").click();
  await account.locator('nav [data-section="profile"]').click();
  await account.locator("[data-signout]").click();
  await expect(account).toHaveAttribute("data-account", "login");
  await trial();
  await expect(account).toHaveAttribute("data-account", "register");
  await account.locator('a[href="#plans/new/login"]').click();
  await expect(account).toHaveAttribute("data-account", "login");
  const signed = page.waitForResponse("**/api/v1/auth/login");
  await signIn();
  expect((await signed).status()).toBe(200);
  await editor();
  await account.locator("[data-builder-cancel]").click();
  await page.goBack();
  await expect(page.locator("[data-site]")).toBeVisible();
});
