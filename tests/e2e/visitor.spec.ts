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
