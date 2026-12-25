import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type {
  ProgramBook,
  ProgramView,
  TrainingLog,
  WorkoutCommand,
} from "@enix/api-client";
import { capture } from "./capture";
test.use({
  serviceWorkers: "allow",
  trace: "off",
  screenshot: "off",
  video: "off",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  actionTimeout: 12000,
});
test.describe.configure({ timeout: 90000 });
const field = (p: Page, k: string) => p.locator('[name="' + k + '"]');
const el = (p: Page, k: string) => p.locator("[data-" + k + "]");
const section = (p: Page, k: string) =>
  p.locator('nav [data-section="' + k + '"]').click();
async function read<T>(p: Page, path: string): Promise<T> {
  const response = await p.request.get("/api/v1/" + path);
  expect(response.status()).toBe(200);
  return response.json();
}
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires the local API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  await page.goto("/#register");
  await field(page, "email").fill(randomUUID() + "@example.invalid");
  await field(page, "password").fill(randomUUID());
  const submit = () => page.locator('form [type="submit"]').click();
  await submit();
  await field(page, "displayName").fill("Кира");
  await field(page, "timeZone").selectOption("Asia/Irkutsk");
  await submit();
  await expect(el(page, "home-start=free")).toBeEnabled();
});

test("@baseline A03 · Free starts from Home once, opens the exact latest record and moves demo into help", async ({
  page,
}) => {
  const posted: WorkoutCommand[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/training/operations")) posted.push(r.postDataJSON());
  });
  await el(page, "home-start=free").dblclick({ delay: 28 });
  await expect(el(page, "session")).toHaveAttribute("data-session", "active");
  await el(page, "add-exercise").tap();
  await page
    .locator(".picker-list .exercise-row")
    .filter({ hasText: "Жим штанги лёжа" })
    .click();
  await page.locator(".working-set .check-line").tap();
  const dialog = page.getByRole("dialog");
  await dialog.locator("[name=weight]").fill("42,5");
  await dialog.locator("[name=reps]").fill("7");
  await dialog.locator("[type=submit]").tap();
  await expect(page.locator(".working-set")).toHaveAttribute(
    "data-done",
    "true",
  );
  await el(page, "finish").click();
  await el(page, "confirm").click();
  await page.getByRole("button", { name: "К истории", exact: true }).click();
  await section(page, "home");
  await expect(
    page.locator("[data-home-help], main a[href^='/demo']"),
  ).toHaveCount(0);
  const last = page.locator(".last-workout");
  await last.tap();
  await expect(dialog).toContainText("42,5 кг × 7");
  await page.keyboard.press("Escape");
  await expect(last).toBeFocused();
  await section(page, "profile");
  await el(page, "home-help").locator("summary").click();
  await expect(page.locator("main a[href^='/demo']")).toBeVisible();
  expect(posted.filter((c) => c.action === "start")).toHaveLength(1);
  const result = await read<TrainingLog>(page, "training");
  expect(result.history).toHaveLength(1);
  expect(result.active).toBeNull();
});

test("@baseline A03 · pin, lost receipt, restart offline, launch the pinned day once and resume", async ({
  page,
  context,
}) => {
  await el(page, "home-programs").tap();
  const plans: ProgramView[] = [];
  for (const [kind, name] of [
    ["cycle", "Верх / низ"],
    ["dumbbells", "Гантели"],
  ] as const) {
    await el(page, 'template="' + kind + '"').click();
    await el(page, "builder-name").fill(name);
    const saved = page.waitForResponse("**/api/v1/programs/operations");
    await el(page, "builder-save").click();
    const response = await saved;
    expect(response.status()).toBe(200);
    plans.push(await response.json());
    await el(page, "plan-back").click();
  }
  const pinned = plans[0]!;
  const writes: unknown[] = [];
  await page.route("**/api/v1/programs/primary", async (route) => {
    writes.push(route.request().postDataJSON());
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    if (writes.length === 1) return route.abort("failed");
    return route.fulfill({ response });
  });
  await el(page, "primary-program").click();
  await el(page, 'select-primary="' + pinned.id + '"').tap();
  await el(page, "retry-primary").click();
  await expect(el(page, "primary-program")).toHaveAttribute(
    "data-primary-program",
    pinned.id,
  );
  expect(writes).toHaveLength(2);
  expect(writes[1]).toEqual(writes[0]);
  expect(await read<ProgramBook>(page, "programs")).toMatchObject({
    primaryProgramId: pinned.id,
    primaryRevision: 1,
  });
  await section(page, "home");
  await expect(el(page, "home-next")).toContainText(pinned.plan.name);
  await el(page, "home-offline").tap();
  await expect(el(page, "device-heading")).toBeInViewport();
  await el(page, "enable-offline").click();
  const phrase = randomUUID();
  await field(page, "passphrase").fill(phrase);
  await field(page, "repeatPhrase").fill(phrase);
  await el(page, "create-vault").click();
  await expect(el(page, "device-ready")).toBeVisible({ timeout: 35000 });
  await section(page, "home");
  await expect(el(page, "home-offline=ready").locator("time")).toBeVisible();
  await context.setOffline(true);
  await page.reload();
  await field(page, "passphrase").fill(phrase);
  await el(page, "unlock").click();
  await expect(el(page, "home-next")).toContainText(pinned.plan.name);
  await expect(el(page, "home-start=plan")).toBeEnabled();
  await capture(page, "test-results/today/offline-dark-ru-390", {
    width: 390,
    height: 844,
  });
  await el(page, "home-start=plan").dblclick({ delay: 24 });
  await expect(el(page, "session")).toHaveAttribute("data-session", "active");
  await el(page, "pause").click();
  await expect(el(page, "session")).toHaveAttribute("data-session", "paused");
  await section(page, "home");
  await expect(el(page, "home-state=paused")).toBeVisible();
  await expect(el(page, "home-start")).toHaveCount(0);
  await el(page, "home-resume").tap();
  await expect(el(page, "session")).toHaveAttribute("data-session", "active");
  await section(page, "home");
  await el(page, "home-resume").tap();
  await expect(el(page, "sync")).toHaveAttribute("data-pending", "3");
  const lead = page.locator(".working-set").first();
  await lead.locator(".edit-line").tap();
  await page.getByRole("dialog").locator("[name=weight]").fill("52,5");
  await el(page, "skip-set").tap();
  await expect(lead).toHaveAttribute("data-state", "skipped");
  await expect(el(page, "rest")).toHaveCount(0);
  await expect(el(page, "sync")).toHaveAttribute("data-pending", "4");
  await page.reload();
  await field(page, "passphrase").fill(phrase);
  await el(page, "unlock").click();
  await expect(lead).toHaveAttribute("data-state", "skipped");
  await expect(lead).toContainText("52,5 кг × 8");
  await expect(page.locator(".working-set").nth(1)).toHaveAttribute(
    "data-state",
    "current",
  );
  await capture(page, "test-results/today/skipped-dark-ru-390", {
    width: 390,
    height: 844,
  });
  await context.setOffline(false);
  await expect(el(page, "sync")).toHaveAttribute("data-pending", "0", {
    timeout: 20000,
  });
  const result = await read<TrainingLog>(page, "training");
  expect(result.active?.revision).toBe(4);
  expect(result.active?.data.entries[0]!.sets[0]).toMatchObject({
    done: false,
    skipped: true,
    weight: 52.5,
    reps: 8,
  });
  expect(result.active?.plan?.reference).toEqual({
    programId: pinned.id,
    version: pinned.version,
    slotId: pinned.next!.id,
  });
  expect(result.history).toHaveLength(0);
});
