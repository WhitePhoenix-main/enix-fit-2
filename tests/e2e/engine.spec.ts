import { testTier } from "./testTier";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type {
  EngineBook,
  ProgramView,
  TrainingLog,
  Gym,
} from "@enix/api-client";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";

test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  trace: "off",
  screenshot: "off",
  video: "off",
  actionTimeout: 12000,
  serviceWorkers: "allow",
});
test.describe.configure({ timeout: 110000 });
const operation = "**/api/v1/engine/operations";
const section = (page: Page, id: string) =>
  page.locator('nav [data-section="' + id + '"]').click();
const click = (page: Page, key: string) =>
  page.locator("[data-" + key + "]").click();
const field = (page: Page, key: string) => page.locator('[name="' + key + '"]');
const submit = (page: Page) => page.locator('form [type="submit"]').click();
async function command(page: Page, key: string): Promise<EngineBook> {
  const waiting = page.waitForResponse(operation);
  await click(page, "engine-" + key);
  const response = await waiting;
  expect(response.status(), key).toBe(200);
  return response.json();
}
async function shot(page: Page, name: string, anchor: string) {
  if (process.env.ENIX_SHOTS !== "1") return;
  await page
    .locator(anchor)
    .first()
    .evaluate(async (el) => {
      await document.fonts.ready;
      const top = el.getBoundingClientRect().top + window.scrollY - 20;
      window.scrollTo({ top, behavior: "instant" });
    });
  await page.screenshot({
    path: "test-results/engine/" + name + "-dark-ru-390.png",
    animations: "disabled",
  });
}
async function create(page: Page) {
  await page.goto("/#register");
  await field(page, "email").fill(randomUUID() + "@example.invalid");
  await field(page, "password").fill(randomUUID());
  await submit(page);
  await field(page, "displayName").fill("Кира");
  await field(page, "timeZone").selectOption("Asia/Irkutsk");
  await submit(page);
  await expect(page.locator('[data-account="home"]')).toBeVisible();
  await testTier(page, "pro");
  const csrf = await page.request.get("/api/v1/auth/csrf");
  const { token } = await csrf.json();
  const seed = await page.request.post("/api/v1/gyms", {
    headers: { origin: new URL(page.url()).origin, "X-CSRF-TOKEN": token },
    data: {
      name: "Силовой зал",
      items: [
        { equipment: "barbell", unit: "kg", weights: [45, 50, 52.5, 55, 60] },
        { equipment: "bench", unit: "kg", weights: [] },
      ],
    },
  });
  expect(seed.ok()).toBeTruthy();
  const gym: Gym = await seed.json();
  await section(page, "plans");
  await click(page, "new-program");
  await page.locator("[data-builder-name]").fill("Силовая программа");
  await click(page, 'builder-day="0"');
  await page.locator("[data-builder-day-name]").fill("Жим лёжа");
  await click(page, "builder-add-item");
  const bench = catalog.find((e) => e.media === "bench")!;
  await click(page, 'builder-pick="' + bench.id + '"');
  await page.locator("[data-builder-strategy]").selectOption("double");
  for (const [key, value] of Object.entries({
    weight: "50",
    repsMin: "6",
    repsMax: "8",
  }))
    await page.locator('[data-goal="' + key + '"]').fill(value);
  await click(page, "builder-add-set");
  await click(page, "builder-day-done");
  const saved = page.waitForResponse("**/api/v1/programs/operations");
  await click(page, "builder-save");
  const plan: ProgramView = await (await saved).json();
  await expect(page.locator("[data-start-plan]")).toBeEnabled();
  return { plan, gym };
}
async function evaluate(page: Page, reason: string) {
  const book = await command(page, "evaluate");
  expect(book.cards[0]!.result.reason).toBe(reason);
  await expect(
    page.locator('[data-engine-card="' + book.cards[0]!.id + '"]').first(),
  ).toHaveAttribute("data-engine-reason", reason);
  return book.cards[0]!;
}
async function log(page: Page): Promise<TrainingLog> {
  const reply = await page.request.get("/api/v1/training");
  expect(reply.ok()).toBeTruthy();
  return reply.json();
}
async function perform(page: Page, id: string) {
  await click(page, "start-plan");
  const rows = page.locator(".working-set");
  await expect(rows).toHaveCount(2);
  for (let i = 0; i < 2; i++) {
    const row = rows.nth(i);
    await row.locator(".edit-line").click();
    const dialog = page.getByRole("dialog");
    await dialog.locator("[name=reps]").fill("8");
    await dialog.locator("[type=submit]").click();
    await expect(row).toHaveAttribute("data-done", "true");
  }
  await click(page, "finish");
  await click(page, "confirm");
  await page.getByRole("button", { name: "К истории", exact: true }).click();
  await section(page, "plans");
  await click(page, 'open-program="' + id + '"');
  await click(page, "open-engine");
}

test("E01–E03 · verify two performances, decline, change one target, restart offline and apply once", async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires migrated local API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  const { gym, plan } = await create(page);
  const goal = plan.plan.blocks[0]!.days[0]!.items[0]!;
  expect(goal.sets.map((g) => g.weight)).toEqual([50, 50]);
  await click(page, "open-engine");
  await expect(page.locator('[data-engine-mode="manual"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  expect((await command(page, 'mode="adaptive"')).mode).toBe("adaptive");
  const selectGym = () =>
    page.locator("[data-engine-gym]").selectOption(gym.id);
  await selectGym();
  await evaluate(page, "noHistory");
  await shot(page, "first", "[data-engine-current]");
  await perform(page, plan.id);
  await selectGym();
  await evaluate(page, "needTwo");
  await perform(page, plan.id);
  await selectGym();
  const suggested = await evaluate(page, "increase");
  expect(suggested.result).toMatchObject({
    proposedWeight: 52.5,
    proposedReps: [6, 6],
    originalWeight: 50,
    ruleVersion: "ENIX-PROG-01",
  });
  expect(suggested.result.sources.map((row) => row.reps)).toEqual([
    [8, 8],
    [8, 8],
  ]);
  await shot(page, "suggest", "[data-engine-current]");
  expect((await command(page, "reject")).cards[0]!.decision).toBe("rejected");
  expect((await log(page)).history).toHaveLength(2);
  const strategy = page.locator("[data-engine-strategy]");
  for (const [value, reason] of [
    ["manual", "manual"],
    ["linear", "increase"],
    ["effort", "effortTarget"],
    ["total", "increase"],
    ["custom", "increase"],
  ] as const) {
    await strategy.selectOption(value);
    await evaluate(page, reason);
  }
  await strategy.selectOption("percentage");
  await page.locator("[data-engine-percent]").fill("10");
  await page.locator("[data-engine-step]").fill("5");
  const percent = await evaluate(page, "increase");
  expect(percent.result.proposedWeight).toBe(55);
  await page.locator("[data-engine-weight]").selectOption("52.5");
  const approved = (await command(page, "accept")).cards[0]!;
  expect(approved).toMatchObject({
    decision: "accepted",
    acceptedWeight: 52.5,
  });
  await expect(page.locator("[data-accepted-targets]")).toContainText("52,5");
  await shot(page, "choice", "[data-slot-detail]");
  await section(page, "profile");
  const phrase = randomUUID();
  await click(page, "enable-offline");
  await field(page, "passphrase").fill(phrase);
  await field(page, "repeatPhrase").fill(phrase);
  await click(page, "create-vault");
  await expect(page.locator("[data-device-ready]")).toBeVisible({
    timeout: 35000,
  });
  await section(page, "plans");
  await context.setOffline(true);
  await page.reload();
  await field(page, "passphrase").fill(phrase);
  await click(page, "unlock");
  await click(page, 'open-program="' + plan.id + '"');
  await expect(page.locator("[data-accepted-targets]")).toContainText("52,5");
  await expect(page.locator("[data-start-original]")).toBeEnabled();
  await click(page, "start-plan");
  await expect(
    page.locator("[data-targets] [data-applied-goal]"),
  ).toContainText("52,5");
  await expect(page.locator("[data-targets]")).toContainText("50 кг");
  await shot(page, "active", ".account-title");
  await context.setOffline(false);
  await expect(page.locator("[data-sync]")).toHaveAttribute(
    "data-sync",
    "ready",
    { timeout: 20000 },
  );
  const active = (await log(page)).active!;
  expect(active.plan!.day.items[0]!.sets[0]!.weight).toBe(50);
  expect(active.plan!.adjustments![0]!).toMatchObject({
    weight: 52.5,
    cardId: approved.id,
  });
  expect(
    active.data.entries[0]!.sets.map((s) => [s.weight, s.reps, s.done]),
  ).toEqual([
    [52.5, 6, false],
    [52.5, 6, false],
  ]);
  const applied: EngineBook = await (
    await page.request.get("/api/v1/engine")
  ).json();
  expect(applied.cards.find((c) => c.id === approved.id)).toMatchObject({
    sessionId: active.id,
    decision: "applied",
  });
  await page.locator(".working-set .edit-line").first().click();
  await page.getByRole("dialog").locator("[type=submit]").click();
  await click(page, "finish");
  await click(page, "confirm");
  await page.getByRole("button", { name: "К истории", exact: true }).click();
  await expect(page.locator("[data-sync]")).toHaveAttribute(
    "data-sync",
    "ready",
    { timeout: 15000 },
  );
  await page.locator(".history-row").first().click();
  await page.locator(".plan-stamp summary").click();
  await expect(page.locator("[data-applied-goal]")).toContainText("52,5");
  await page.keyboard.press("Escape");
  await section(page, "plans");
  await click(page, 'open-program="' + plan.id + '"');
  await click(page, "open-engine");
  await expect(page.locator("[data-accepted-targets]")).toHaveCount(0);
  await command(page, 'mode="manual"');
  await expect(page.locator('[data-engine-mode="manual"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  const logAfter = await log(page);
  expect(logAfter.history).toHaveLength(3);
  expect(logAfter.history[0]!.plan).toEqual(active.plan);
});

test("L01 · a downgraded user can revoke a previously accepted Pro adjustment", async ({
  page,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires migrated local API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  const { gym, plan } = await create(page);
  await click(page, "open-engine");
  await command(page, 'mode="adaptive"');
  await perform(page, plan.id);
  await perform(page, plan.id);
  await page.locator("[data-engine-gym]").selectOption(gym.id);
  await page.locator("[data-engine-strategy]").selectOption("percentage");
  await page.locator("[data-engine-percent]").fill("10");
  await page.locator("[data-engine-step]").fill("5");
  const suggestion = await evaluate(page, "increase");
  expect(suggestion.result.proposedWeight).toBe(55);
  const approved = (await command(page, "accept")).cards[0]!;
  expect(approved.decision).toBe("accepted");
  await expect(page.locator("[data-accepted-targets]")).toContainText("55");
  await testTier(page, "free");
  await section(page, "plans");
  await click(page, 'open-program="' + plan.id + '"');
  await click(page, "open-engine");
  const limited = page.locator("[data-engine-restricted]");
  await expect(limited).toBeVisible();
  await expect(page.locator("[data-accepted-targets]")).toHaveCount(0);
  await expect(limited.locator("[data-engine-accept]")).toHaveCount(0);
  await expect(limited.locator("[data-engine-reject]")).toBeEnabled();
  await shot(page, "restricted", "[data-engine-restricted]");
  const revoke = await command(page, "reject");
  expect(revoke.cards.find((c) => c.id === approved.id)?.decision).toBe(
    "rejected",
  );
  await testTier(page, "pro");
  const book: EngineBook = await (
    await page.request.get("/api/v1/engine")
  ).json();
  expect(book.cards.find((c) => c.id === approved.id)?.decision).toBe(
    "rejected",
  );
  expect((await log(page)).history).toHaveLength(2);
});
