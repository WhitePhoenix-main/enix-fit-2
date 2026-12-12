import { test, expect } from "@playwright/test";

test("shows loading, failure and successful retry", async ({ page }) => {
  let healthy = false;
  let release!: () => void;
  const pending = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("**/api/health/ready", async (route) => {
    await pending;
    await route.fulfill({
      status: healthy ? 200 : 503,
      json: { status: healthy ? "healthy" : "unhealthy" },
    });
  });
  await page.goto("/status");
  await expect(page.getByRole("status")).toHaveText("Проверяем соединение…");
  release();
  await expect(page.getByRole("status")).toHaveText("Сервис недоступен");
  healthy = true;
  await page.getByRole("button", { name: "Проверить ещё раз" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "API и PostgreSQL доступны",
  );
  await page.getByRole("button", { name: "EN" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "API and PostgreSQL are ready",
  );
});

test("reaches the live API through the web origin", async ({ page }) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires local migrated API");
  await page.goto("/status");
  await expect(page.getByRole("status")).toHaveText(
    "API и PostgreSQL доступны",
  );
  if (process.env.ENIX_SHOTS)
    await page.screenshot({ path: "test-results/status.png" });
});
