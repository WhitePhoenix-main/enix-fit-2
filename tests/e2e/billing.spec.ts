import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { ProgramView, TrainingLog } from "@enix/api-client";
import { testTier } from "./testTier";

test.use({
  serviceWorkers: "block",
  trace: "off",
  screenshot: "off",
  video: "off",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  actionTimeout: 12000,
});
test.describe.configure({ timeout: 135000 });
const shot = async (page: Page, name: string) => {
  if (process.env.ENIX_SHOTS !== "1") return;
  if (["free", "pro", "trainer"].includes(name))
    await expect(page.locator("[data-current-tier]")).toHaveAttribute(
      "data-current-tier",
      name,
    );
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo({ top: 0, behavior: "instant" });
  });
  await page.screenshot({
    path: "test-results/billing/live-" + name + "-dark-ru-390.png",
    animations: "disabled",
    scale: "css",
  });
};
test("L01–L02 · Free → Pro → Trainer → Free preserves old plans and the session", async ({
  page,
  baseURL,
}) => {
  test.skip(
    process.env.ENIX_LIVE !== "1",
    "Requires local migrated Development server",
  );
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  const el = (key: string) => page.locator("[data-" + key + "]");
  const click = (key: string) => el(key).click();
  const nav = (key: string) =>
    page.locator('nav [data-section="' + key + '"]').click();
  const field = (key: string) => page.locator('[name="' + key + '"]');
  const submit = () => page.locator('form [type="submit"]').click();
  await page.goto("/#register");
  await field("email").fill(randomUUID() + "@example.invalid");
  await field("password").fill(randomUUID());
  await submit();
  await field("displayName").fill("Кира");
  await field("timeZone").selectOption("Asia/Irkutsk");
  await submit();
  await nav("profile");
  await click("open-subscription");
  const current = el("current-tier");
  await expect(current).toHaveAttribute("data-current-tier", "free");
  await shot(page, "free");
  const query = "/api/v1/analytics?from=2025-01-01&to=2025-03-31";
  const extended = query + "&compareFrom=2024-01-01&compareTo=2024-03-31";
  const basic = await page.request.get(query);
  expect(basic.status()).toBe(200);
  expect((await basic.json()).previous).toBeNull();
  const denied = await page.request.get(extended);
  expect(denied.status()).toBe(403);
  expect((await denied.json()).code).toBe("feature_required");
  await nav("plans");
  await expect(el("tier-generate")).toBeVisible();
  await click('template="cycle"');
  await expect(el("builder-delta")).toBeDisabled();
  await click('builder-day="0"');
  await expect(
    el("builder-strategy").locator('option[value="percentage"]'),
  ).toBeDisabled();
  await click("builder-day-done");
  await nav("profile");
  await click("open-subscription");
  await testTier(page, "pro", false);
  await click("refresh-tier");
  await expect(current).toHaveAttribute("data-current-tier", "pro");
  await shot(page, "pro");
  expect((await page.request.get(extended)).status()).toBe(200);
  await nav("plans");
  await expect(el("generate-program")).toBeVisible();
  await click('template="cycle"');
  await el("builder-name").fill("Первый цикл");
  await el("builder-delta").fill("-20");
  await click('builder-day="0"');
  await el('goal="weight"').first().fill("62,5");
  await click("builder-day-done");
  const save = page.waitForResponse("**/api/v1/programs/operations");
  await click("builder-save");
  const reply = await save;
  expect(reply.status()).toBe(200);
  const plan = (await reply.json()) as ProgramView;
  await expect(el("optimize-program")).toBeVisible();
  await nav("profile");
  await click("open-coach");
  await expect(el("coach-claim")).toBeVisible();
  await click('coach-side="trainer"');
  await expect(el("tier-trainer")).toBeVisible();
  await expect(el("coach-invite")).toHaveCount(0);
  await testTier(page, "trainer");
  await expect(el("coach-invite")).toBeVisible();
  await nav("profile");
  await click("open-subscription");
  await expect(current).toHaveAttribute("data-current-tier", "trainer");
  await shot(page, "trainer");
  await nav("progress");
  await expect(el("compare-range")).toBeVisible();
  await expect(el("report-empty")).toBeVisible();
  await testTier(page, "free", false);
  const blocked = page.waitForResponse(
    (res) => res.url().includes("/api/v1/analytics?") && res.status() === 403,
  );
  await click("report-refresh");
  expect((await (await blocked).json()).code).toBe("feature_required");
  await expect(el("tier-comparison")).toBeVisible();
  await expect(el("report-empty")).toBeVisible();
  await expect(el("compare-range")).toHaveCount(0);
  await nav("profile");
  await click("open-coach");
  await expect(el("coach-claim")).toBeVisible();
  await click('coach-side="trainer"');
  await expect(el("tier-trainer")).toBeVisible();
  await shot(page, "downgrade");
  await nav("plans");
  await click('open-program="' + plan.id + '"');
  await expect(el("tier-optimize")).toBeVisible();
  await expect(el("start-plan")).toBeEnabled();
  await shot(page, "kept");
  await click("start-plan");
  await expect(el("targets")).toContainText("50 кг");
  const log = await page.request.get("/api/v1/training");
  expect(log.status()).toBe(200);
  const active = ((await log.json()) as TrainingLog).active!;
  expect(active.plan!.reference.programId).toBe(plan.id);
  expect(active.data.entries[0]!.sets[0]!.weight).toBe(50);
});
