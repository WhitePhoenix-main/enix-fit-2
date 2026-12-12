import { testTier } from "./testTier";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { ProgramBook, ProgramView, TrainingLog } from "@enix/api-client";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";

test.use({
  serviceWorkers: "block",
  trace: "off",
  screenshot: "off",
  video: "off",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  actionTimeout: 10000,
});
test.describe.configure({ timeout: 75000 });
const operation = "**/api/v1/programs/operations";
const section = (page: Page, id: string) =>
  page.locator('nav [data-section="' + id + '"]').click();
const click = (page: Page, attr: string) =>
  page.locator("[data-" + attr + "]").click();
const open = (page: Page, id: string) =>
  click(page, 'open-program="' + id + '"');
const field = (page: Page, id: string) => page.locator('[name="' + id + '"]');
const submit = (page: Page) => page.locator('form [type="submit"]').click();
const pick = (page: Page, key: string) =>
  click(
    page,
    'builder-pick="' + catalog.find((x) => x.media === key)!.id + '"',
  );
async function programs(page: Page) {
  const result = await page.request.get("/api/v1/programs");
  expect(result.status()).toBe(200);
  return ((await result.json()) as ProgramBook).programs;
}
async function log(page: Page): Promise<TrainingLog> {
  const result = await page.request.get("/api/v1/training");
  expect(result.status()).toBe(200);
  return result.json();
}
async function change(
  page: Page,
  control = "builder-save",
): Promise<ProgramView> {
  const response = page.waitForResponse(operation);
  await click(page, control);
  const reply = await response;
  expect(reply.status()).toBe(200);
  await expect(page.locator("[data-plan-detail]")).toBeVisible();
  await expect(page.locator(".program-screen .confirmation")).toBeVisible();
  return reply.json();
}
async function shot(page: Page, screen: string) {
  if (!process.env.ENIX_SHOTS) return;
  await page.evaluate(async () => {
    await document.fonts.ready;
    window.scrollTo(0, 0);
  });
  await page.screenshot({
    path: "test-results/programs/" + screen + "-dark-ru-390.png",
    animations: "disabled",
  });
}
async function lift(page: Page, weight = "50") {
  const row = page.locator(".working-set").first();
  await row.locator(".edit-line").click();
  const dialog = page.getByRole("dialog");
  await dialog.locator("[name=weight]").fill(weight);
  await dialog.locator("[name=reps]").fill("9");
  await dialog.locator("[type=submit]").click();
  await expect(row).toHaveAttribute("data-done", "true");
}
async function finish(page: Page) {
  await click(page, "finish");
  await click(page, "confirm");
  await page.getByRole("button", { name: "К истории", exact: true }).click();
  await expect(page.locator(".history-row").first()).toBeVisible();
}
test.beforeEach(async ({ page, baseURL }) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires local migrated API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  await page.goto("/#register");
  await field(page, "email").fill(randomUUID() + "@example.invalid");
  await field(page, "password").fill(randomUUID());
  await submit(page);
  await field(page, "displayName").fill("Кира");
  await field(page, "timeZone").selectOption("Asia/Irkutsk");
  await submit(page);
  await testTier(page, "pro");
  await section(page, "plans");
  await expect(page.locator("[data-new-program]")).toBeEnabled();
});

test("P01 + P04 · a new version cannot rewrite planned or actual performance", async ({
  page,
}) => {
  await shot(page, "new");
  await click(page, "new-program");
  await click(page, "builder-save");
  await expect(page.locator("[data-builder-name]")).toHaveAttribute(
    "aria-invalid",
    "true",
  );
  await page.locator("[data-builder-name]").fill("Жим · цикл");
  await page.locator("[data-builder-priority]").selectOption("chest");
  await page.locator("[data-builder-delta]").fill("-20");
  await page.locator("[data-builder-deload]").check();
  await click(page, "builder-add-week");
  await click(page, 'builder-day="0"');
  await page.locator("[data-builder-day-name]").fill("A · Жим");
  await click(page, "builder-add-item");
  await page.locator("[data-builder-search]").fill("bench");
  await pick(page, "bench");
  await click(page, "builder-alternative");
  await pick(page, "dumbbellBench");
  await page.locator("[data-builder-strategy]").selectOption("double");
  await page.locator("[data-builder-rest]").fill("60");
  for (const [key, value] of Object.entries({
    weight: "62,5",
    repsMin: "8",
    repsMax: "12",
    rir: "2",
    rpe: "8",
  }))
    await page.locator('[data-goal="' + key + '"]').fill(value);
  await click(page, "builder-day-done");
  const plan = await change(page);
  expect(plan.plan.blocks[0]!.priorities).toEqual(["chest"]);
  await expect(page.locator("[data-goal]")).toContainText("50");
  await expect(page.locator("[data-deload]")).toBeVisible();
  await page.locator("[data-week-index]").selectOption("2");
  await expect(page.locator("[data-goal]")).toContainText("62,5");
  await page.locator("[data-week-index]").selectOption("1");
  const copy = await change(page, "copy-plan");
  expect(copy.id).not.toBe(plan.id);
  await click(page, "plan-back");
  await open(page, plan.id);
  await click(page, "start-plan");
  const stamp = page.locator('[data-plan-version="1"]');
  await expect(stamp).toContainText("Жим · цикл");
  await expect(page.locator("[data-targets]")).toContainText(
    "50 кг × 8–12 · RIR 2 · RPE 8",
  );
  const active = (await log(page)).active!;
  expect(active.data.entries[0]!.sets[0]).toMatchObject({
    done: false,
    weight: 50,
    reps: 8,
    rir: null,
    rpe: null,
  });
  await section(page, "plans");
  await open(page, plan.id);
  await click(page, "edit-plan");
  await page.locator("[data-builder-name]").fill("Новая версия");
  await page
    .locator('[data-builder-week="0"] [data-builder-delta]')
    .fill("-10");
  const next = await change(page);
  expect(next.version).toBe(2);
  expect((await programs(page)).find((x) => x.id === copy.id)).toEqual(copy);
  await click(page, "open-workout");
  await expect(stamp).toContainText("Разгрузка");
  await shot(page, "active");
  await lift(page);
  await expect(page.locator("[data-rest]")).toContainText(/0[01]:[0-5]\d/);
  await finish(page);
  await page.locator(".history-row").click();
  await expect(stamp).toContainText("Жим · цикл");
  await stamp.locator("summary").click();
  await expect(stamp).toContainText("50 кг × 8–12");
  await expect(stamp).toContainText("Жим гантелей лёжа");
  await shot(page, "history");
  const record = (await log(page)).history[0]!;
  expect(record.plan).toEqual(active.plan);
  expect(record.data.entries[0]!.sets[0]).toMatchObject({
    weight: 50,
    reps: 9,
    done: true,
  });
  expect((await programs(page)).find((x) => x.id === plan.id)?.next?.week).toBe(
    2,
  );
});

test("P03 · move a single date, recover a lost acknowledgement and skip once", async ({
  page,
}) => {
  await click(page, 'template="body"');
  const plan = await change(page);
  const first = plan.next!;
  const date = new Date(first.date + "T12:00:00Z");
  date.setUTCDate(date.getUTCDate() + 1);
  const later = date.toISOString().slice(0, 10);
  await click(page, "move-slot");
  await field(page, "date").fill(later);
  const keys: string[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/programs/operations"))
      keys.push(r.postDataJSON().operationId);
  });
  await page.route(
    operation,
    async (route) => {
      expect((await route.fetch()).status()).toBe(200);
      await route.abort("failed");
    },
    { times: 1 },
  );
  await click(page, "confirm-move");
  await page.getByRole("button", { name: "Повторить отправку" }).click();
  await expect(page.locator(".program-screen .confirmation")).toHaveText(
    "Дата изменена",
  );
  expect(keys).toHaveLength(2);
  expect(keys[0]).toBe(keys[1]);
  const moved = (await programs(page))[0]!;
  expect(moved.next).toMatchObject({
    id: first.id,
    originalDate: first.date,
    date: later,
  });
  expect(moved.slots.filter((s) => s.id !== first.id)).toEqual(
    plan.slots.filter((s) => s.id !== first.id),
  );
  await click(page, "skip-slot");
  const skipped = await change(page, "confirm-skip");
  expect(skipped.slots.find((s) => s.id === first.id)?.status).toBe("skipped");
  expect(skipped.next?.id).not.toBe(first.id);
  await expect(page.locator('[data-slot="' + first.id + '"]')).toHaveAttribute(
    "data-status",
    "skipped",
  );
});

test.describe("stored schedule", () => {
  test.use({ serviceWorkers: "allow" });
  async function prepareCycle(page: Page) {
    const phrase = randomUUID();
    await click(page, 'template="cycle"');
    const plan = await change(page);
    await section(page, "profile");
    await click(page, "enable-offline");
    await field(page, "passphrase").fill(phrase);
    await field(page, "repeatPhrase").fill(phrase);
    await click(page, "create-vault");
    await expect(page.locator("[data-device-ready]")).toBeVisible({
      timeout: 35000,
    });
    await section(page, "plans");
    return { phrase, plan };
  }
  test("P01 · stale offline plan can be saved as free without moving the new schedule", async ({
    page,
    context,
    browser,
  }) => {
    const { plan } = await prepareCycle(page);
    const other = await browser.newContext({
      storageState: await context.storageState(),
      serviceWorkers: "block",
    });
    try {
      await context.setOffline(true);
      await open(page, plan.id);
      await click(page, "start-plan");
      await lift(page);
      await finish(page);
      const tab = await other.newPage();
      await tab.goto(new URL("/#plans", page.url()).href);
      await open(tab, plan.id);
      await click(tab, "edit-plan");
      await tab.locator("[data-builder-name]").fill("Вторая версия");
      const edited = await change(tab);
      expect(edited.version).toBe(2);
      await context.setOffline(false);
      const status = page.locator("[data-sync]");
      await expect(status).toHaveAttribute("data-sync", "conflict", {
        timeout: 15000,
      });
      await status.getByRole("button").click();
      await click(page, "keep-free");
      await expect(page.locator("[data-free-warning]")).toBeVisible();
      expect((await log(page)).history).toHaveLength(0);
      await shot(page, "free");
      await click(page, "confirm-version");
      await expect(status).toHaveAttribute("data-sync", "ready", {
        timeout: 15000,
      });
      const result = await log(page);
      expect(result.history).toHaveLength(1);
      expect(result.history[0]!.plan ?? null).toBeNull();
      expect(result.history[0]!.data.entries[0]!.sets[0]).toMatchObject({
        done: true,
        reps: 9,
        weight: 50,
      });
      expect((await programs(page))[0]).toEqual(edited);
    } finally {
      await other.close();
    }
  });
  test("P02 · start A offline, recover, finish B/C, free workout, D and back to A", async ({
    page,
    context,
  }) => {
    const { phrase, plan } = await prepareCycle(page);
    await context.setOffline(true);
    await expect(page.locator("[data-new-program]")).toBeDisabled();
    await open(page, plan.id);
    await click(page, "start-plan");
    await expect(page.locator("[data-targets]")).toBeVisible();
    await click(page, "plan-alternative");
    await click(page, "confirm");
    await expect(page.locator("[data-plan-alternative]")).toHaveCount(0);
    await lift(page, "15");
    await click(page, "pause");
    await expect(page.locator("[data-session]")).toHaveAttribute(
      "data-session",
      "paused",
    );
    await page.reload();
    await field(page, "passphrase").fill(phrase);
    await click(page, "unlock");
    await expect(page.locator("[data-plan-version]")).toContainText("A · Жим");
    await click(page, "pause");
    await expect(page.locator("[data-session]")).toHaveAttribute(
      "data-session",
      "active",
    );
    await finish(page);
    await section(page, "plans");
    await open(page, plan.id);
    await expect(page.locator("[data-start-plan]")).toBeDisabled();
    await section(page, "workout");
    await context.setOffline(false);
    const synced = async () =>
      await expect(page.locator("[data-sync]")).toHaveAttribute(
        "data-sync",
        "ready",
        { timeout: 15000 },
      );
    await synced();
    const logA = (await log(page)).history[0]!;
    expect(logA.data.entries[0]!.exerciseId).toBe(
      logA.plan!.day.items[0]!.alternativeId,
    );
    for (const ordinal of [2, 3, 4]) {
      if (ordinal === 4) {
        await click(page, "start");
        await click(page, "add-exercise");
        await page
          .locator(".picker-list .exercise-row")
          .filter({ hasText: "Жим штанги лёжа" })
          .click();
        await lift(page);
        await finish(page);
        await synced();
      }
      expect((await programs(page))[0]!.next!.ordinal).toBe(ordinal);
      await section(page, "plans");
      await open(page, plan.id);
      await expect(
        page.locator('[data-ordinal="' + ordinal + '"]'),
      ).toHaveAttribute("aria-pressed", "true");
      await click(page, "start-plan");
      await lift(page, "20");
      await finish(page);
      await synced();
    }
    const next = (await programs(page))[0]!.next!;
    expect(next.ordinal).toBe(5);
    expect(next.dayId).toBe(plan.next!.dayId);
    expect(next.id).not.toBe(plan.next!.id);
    expect((await log(page)).history).toHaveLength(5);
  });
});
