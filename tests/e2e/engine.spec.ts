import { capture } from "./capture";
import { testTier } from "./testTier";
import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type {
  EngineBook,
  AnalyticsReport,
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
async function showSettings(page: Page) {
  const toggle = page.locator("[data-engine-settings]");
  await expect(page.locator("[data-engine-item]")).toBeVisible();
  if (
    (await toggle.count()) &&
    (await toggle.getAttribute("aria-expanded")) === "false"
  )
    await toggle.click();
  await expect(page.locator("[data-engine-strategy]")).toBeVisible();
}
async function chooseGym(page: Page, gym: Gym) {
  await showSettings(page);
  await page.locator("[data-engine-gym]").selectOption(gym.id);
}
async function command(page: Page, key: string): Promise<EngineBook> {
  if (key === "evaluate" || key.startsWith("mode=")) await showSettings(page);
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
async function register(page: Page, pro: boolean) {
  await page.goto("/#register");
  await field(page, "email").fill(randomUUID() + "@example.invalid");
  await field(page, "password").fill(randomUUID());
  await submit(page);
  await field(page, "displayName").fill("Кира");
  await field(page, "timeZone").selectOption("Asia/Irkutsk");
  await submit(page);
  await expect(page.locator('[data-account="home"]')).toBeVisible();
  if (pro) await testTier(page, "pro");
}
async function setupGym(page: Page, pro: boolean, full = false) {
  await register(page, pro);
  const csrf = await page.request.get("/api/v1/auth/csrf");
  const { token } = await csrf.json();
  const seed = await page.request.post("/api/v1/gyms", {
    headers: { origin: new URL(page.url()).origin, "X-CSRF-TOKEN": token },
    data: {
      name: "Силовой зал",
      items: [
        {
          equipment: "barbell",
          unit: "kg",
          weights: full ? [40, 45, 50, 52.5, 55, 60] : [45, 50, 52.5, 55, 60],
        },
        { equipment: "bench", unit: "kg", weights: [] },
        {
          equipment: "dumbbell",
          unit: "kg",
          weights: full ? [12.5, 15, 20, 22.5, 30, 32.5] : [20, 22.5, 30, 32.5],
        },
        ...(full
          ? [{ equipment: "cable", unit: "kg", weights: [30, 35, 40] }]
          : []),
      ],
    },
  });
  expect(seed.ok()).toBeTruthy();
  const gym: Gym = await seed.json();
  await section(page, "plans");
  return gym;
}
async function create(page: Page, pro = true) {
  const gym = await setupGym(page, pro);
  const plan = await createPlan(page);
  return { plan, gym };
}
async function createPlan(page: Page) {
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
  return plan;
}
async function evaluate(page: Page, reason: string) {
  const book = await command(page, "evaluate");
  expect(book.cards[0]!.result.reason).toBe(reason);
  await expect(
    page.locator('[data-engine-card="' + book.cards[0]!.id + '"]').first(),
  ).toHaveAttribute("data-engine-reason", reason);
  const result = book.cards[0]!.result;
  const current = page.locator("[data-engine-current]");
  if (reason === "needTwo") {
    expect(result.comparableCount).toBe(1);
    expect(result.sources.filter((source) => source.counted)).toHaveLength(1);
    await expect(current.locator("[data-engine-progress]")).toHaveText(
      "Есть 1 из 2 занятий",
    );
  }
  if (reason === "noHistory") {
    expect(result.comparableCount).toBe(0);
    await expect(current.locator("[data-engine-progress]")).toHaveCount(0);
  }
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
  await chooseGym(page, gym);
  await evaluate(page, "noHistory");
  await shot(page, "first", "[data-engine-current]");
  await perform(page, plan.id);
  await chooseGym(page, gym);
  await evaluate(page, "needTwo");
  await perform(page, plan.id);
  await chooseGym(page, gym);
  const suggested = await evaluate(page, "increase");
  expect(suggested.result).toMatchObject({
    proposedWeight: 52.5,
    proposedReps: [6, 6],
    originalWeight: 50,
    ruleVersion: "ENIX-PROG-02",
  });
  expect(suggested.result.sources.map((row) => row.reps)).toEqual([
    [8, 8],
    [8, 8],
  ]);
  await shot(page, "suggest", "[data-engine-current]");
  await expect(page.locator("[data-engine-keep]")).toBeEnabled();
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
    await showSettings(page);
    await strategy.selectOption(value);
    await evaluate(page, reason);
  }
  await showSettings(page);
  await strategy.selectOption("percentage");
  await page.locator("[data-engine-percent]").fill("10");
  await page.locator("[data-engine-step]").fill("5");
  const percent = await evaluate(page, "increase");
  expect(percent.result.proposedWeight).toBe(55);
  const target = page.locator("[data-engine-current] [data-engine-target]");
  await expect(target).toHaveText("55 кг × 6");
  await page.locator("[data-engine-weight]").selectOption("52.5");
  await expect(target).toHaveText("52,5 кг × 6");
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
  await context.setOffline(true);
  await page.locator(".working-set .edit-line").first().click();
  await page.getByRole("dialog").locator("[type=submit]").click();
  await click(page, "finish");
  await click(page, "confirm");
  const summary = page.locator("[data-summary]");
  await expect(summary.locator("[data-summary-pending]")).toBeVisible();
  await expect(
    summary.locator(
      "[data-summary-plan],[data-summary-proposal],[data-summary-calculate]",
    ),
  ).toHaveCount(0);
  await expect(summary.locator('[data-summary-volume="total"]')).toContainText(
    "315 кг",
  );
  await capture(page, "test-results/engine/pending-dark-ru-390", {
    width: 390,
    height: 844,
  });
  await context.setOffline(false);
  await expect(summary.locator("[data-summary-next]")).toBeVisible({
    timeout: 20000,
  });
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

test("R03 · configure a missing gym, return to the same plan and recalculate with the preserved step", async ({
  page,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires migrated local API");
  expect(new URL(baseURL!).origin).toMatch(
    /^http:\/\/(127\.0\.0\.1|localhost):3000$/,
  );
  await register(page, false);
  await section(page, "plans");
  const plan = await createPlan(page);
  await click(page, "open-engine");
  await command(page, 'mode="adaptive"');
  await perform(page, plan.id);
  await perform(page, plan.id);

  const panel = page.locator("[data-engine-panel]");
  const gym = panel.locator("[data-engine-gym]");
  const strategy = panel.locator("[data-engine-strategy]");
  const step = panel.locator("[data-engine-step]");
  await showSettings(page);
  await expect(gym).toHaveValue("");
  await strategy.selectOption("linear");
  await step.fill("3,75");
  const missing = await evaluate(page, "noGym");
  expect(missing.gymId).toBeNull();
  expect(missing.result.comparableCount).toBe(2);
  await expect(panel.locator("[data-engine-accept]")).toHaveCount(0);
  await shot(page, "no-gym", "[data-engine-current]");
  await panel.locator("[data-engine-gym-setup]").click();
  await expect(page).toHaveURL(new RegExp("#library/gym/" + plan.id + "$"));

  const editor = page.getByRole("dialog");
  await editor.locator("[name=name]").fill("Зал для жима");
  const items = editor.locator(".gym-item");
  await items.first().locator("select").first().selectOption("barbell");
  await items.first().locator("[name=weights]").fill("50 52,5 53,75 55");
  await editor
    .getByRole("button", { name: "Добавить инвентарь", exact: true })
    .click();
  await items.nth(1).locator("select").first().selectOption("bench");
  const creating = page.waitForResponse("**/api/v1/gyms");
  await editor.locator('[type="submit"]').click();
  const response = await creating;
  expect(response.ok()).toBe(true);
  const created: Gym = await response.json();
  await expect(editor).toHaveCount(0);
  await page.locator("[data-return-engine]").click();
  await expect(page).toHaveURL(new RegExp("#plans/" + plan.id + "/engine$"));
  await expect(panel).toBeVisible();
  await showSettings(page);
  await expect(gym).toHaveValue(created.id);
  await expect(strategy).toHaveValue("linear");
  await expect(step).toHaveValue(/^3[,.]75$/);
  const proposal = await evaluate(page, "increase");
  expect(proposal).toMatchObject({
    reference: missing.reference,
    itemId: missing.itemId,
    gymId: created.id,
    options: { strategy: "linear", maxStep: 3.75 },
    result: { proposedWeight: 53.75, proposedReps: [6, 6] },
    decision: "open",
  });
  await expect(panel.locator("[data-engine-target]")).toContainText(
    "53,75 кг × 6",
  );
  await expect(page.locator("[data-accepted-targets]")).toHaveCount(0);
  await expect(panel.locator("[data-engine-accept]")).toBeEnabled();
  const journal = await log(page);
  expect(journal.active).toBeNull();
  expect(journal.history).toHaveLength(2);
});

test("@baseline A–B–A–B–A–B–A–B–A · the dumbbell template keeps the last two attempts in each position", async ({
  page,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires migrated local API");
  expect(new URL(baseURL!).origin).toMatch(
    /^http:\/\/(127\.0\.0\.1|localhost):3000$/,
  );
  const gym = await setupGym(page, false);
  await click(page, 'template="dumbbells"');
  for (const index of [0, 1]) {
    await click(page, 'builder-day="' + index + '"');
    const goblet = page.locator('[data-builder-item="' + index + '"]');
    await goblet.locator("[data-builder-strategy]").selectOption("double");
    const fields = goblet.locator('[data-goal="weight"]');
    await expect(fields).toHaveCount(2);
    for (const field of await fields.all())
      await field.fill(index === 0 ? "20" : "30");
    await click(page, "builder-day-done");
  }
  const saving = page.waitForResponse("**/api/v1/programs/operations");
  await click(page, "builder-save");
  const plan: ProgramView = await (await saving).json();
  const attempts = [[], []] as [string[], string[]];
  for (let n = 0; n < 9; n++) {
    const day = (n % 2) as 0 | 1;
    const item = plan.plan.blocks[0]!.days[day]!.items[day]!;
    const recent = attempts[day].slice(-2);
    await click(page, "open-engine");
    if (n === 0) await command(page, 'mode="adaptive"');
    await page.locator("[data-engine-item]").selectOption(item.id);
    await chooseGym(page, gym);
    const expected =
      n < 2
        ? "noHistory"
        : n < 4
          ? "needTwo"
          : day === 0 && n >= 6
            ? "incomplete"
            : "addRep";
    const card = await evaluate(page, expected);
    expect(card.result.sources.map((source) => source.sessionId)).toEqual(
      recent,
    );
    expect(card.result.comparableCount).toBe(
      recent.length - (expected === "incomplete" ? 1 : 0),
    );
    if (expected === "addRep") expect(card.result.proposedReps).toEqual([9, 8]);
    await click(page, "start-plan");
    await page.locator(".exercise-order button").nth(day).click();
    const rows = page.locator(".working-set");
    await expect(rows).toHaveCount(2);
    if (n >= 2)
      await expect(rows.first().locator("[data-previous]")).toHaveText(
        (day === 0 ? "20" : "30") + " кг × 8",
      );
    for (const row of (await rows.all()).slice(0, n === 4 ? 1 : 2)) {
      await row.locator(".check-line").tap();
      await expect(row).toHaveAttribute("data-done", "true");
    }
    await click(page, "finish");
    await click(page, "confirm");
    await page.getByRole("button", { name: "К истории", exact: true }).click();
    const history = (await log(page)).history;
    expect(history).toHaveLength(n + 1);
    expect(history[0]!.plan?.day.id).toBe(plan.plan.blocks[0]!.days[day]!.id);
    attempts[day].push(history[0]!.id);
    if (n < 8) {
      await section(page, "plans");
      await click(page, 'open-program="' + plan.id + '"');
    }
  }
  expect(attempts.map((group) => group.length)).toEqual([5, 4]);
});

test("@baseline DP-B · Free can keep the starting plan or save a completed one-time weight, even after losing the receipt", async ({
  page,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires migrated local API");
  expect(new URL(baseURL!).origin).toMatch(
    /^http:\/\/(127\.0\.0\.1|localhost):3000$/,
  );
  const { gym, plan } = await create(page, false);
  await click(page, "open-engine");
  await command(page, 'mode="adaptive"');
  // Both attempts start from Today. Only an explicit calculation creates a card.
  for (const n of [1, 2]) {
    await section(page, "home");
    await expect(page.locator("[data-home-target]")).toContainText("50 кг");
    if (n === 2) {
      await expect(page.locator("[data-home-previous]")).toHaveText(
        "50 кг · 2 × 8",
      );
      await expect(page.locator("[data-home-comparable]")).toHaveText(
        "Есть 1 из 2 занятий",
      );
      await capture(page, "test-results/engine/today-one-dark-ru-390", {
        width: 390,
        height: 844,
      });
    }
    await page.locator('[data-home-start="plan"]').tap();
    const sets = page.locator(".working-set");
    await expect(sets).toHaveCount(2);
    for (const row of await sets.all()) {
      if (n === 2)
        await expect(row.locator("[data-previous]")).toHaveText("50 кг × 8");
      await row.locator(".edit-line").tap();
      const dialog = page.getByRole("dialog");
      await dialog.locator("[name=reps]").fill("8");
      await dialog.locator("[type=submit]").tap();
      await expect(row).toHaveAttribute("data-done", "true");
    }
    await click(page, "finish");
    await click(page, "confirm");
    await expect(page.locator('[data-summary-volume="total"]')).toContainText(
      "800 кг",
    );
    const result = page.waitForResponse(operation);
    await click(page, "summary-calculate");
    const book: EngineBook = await (await result).json();
    expect(book.cards[0]!.result.comparableCount).toBe(n);
    await expect(page.locator("[data-summary-comparable]")).toContainText(
      n + " из 2",
    );
    if (n === 1) {
      await expect(page.locator("[data-summary-proposal]")).toHaveCount(0);
      await page
        .getByRole("button", { name: "К истории", exact: true })
        .click();
    } else {
      await expect(page.locator("[data-summary-proposal]")).toContainText(
        "52,5 кг",
      );
      await capture(page, "test-results/engine/summary-double-dark-ru-390", {
        width: 390,
        height: 844,
      });
      await click(page, "summary-plan");
      await expect(page.locator("[data-engine-accept]")).toBeInViewport();
      await expect(page.locator("[data-engine-current]")).toContainText(
        "52,5 кг",
      );
    }
  }
  const proposal = (
    (await (await page.request.get("/api/v1/engine")).json()) as EngineBook
  ).cards[0]!;
  expect(proposal.result).toMatchObject({
    comparableCount: 2,
    originalWeight: 50,
    proposedWeight: 52.5,
    proposedReps: [6, 6],
  });
  expect((await command(page, "reject")).cards[0]!.decision).toBe("rejected");
  await evaluate(page, "increase");
  const accepted = (await command(page, "accept")).cards[0]!;
  await click(page, "start-plan");
  const rows = page.locator(".working-set");
  await expect(rows).toHaveCount(2);
  for (const row of await rows.all()) {
    await expect(row.locator(".edit-line strong")).toHaveText("52,5 кг × 6");
    await row.locator(".check-line").tap();
    await expect(row).toHaveAttribute("data-done", "true");
  }
  await click(page, "finish");
  await click(page, "confirm");
  await expect(page.locator("[data-summary-base]")).toBeVisible();
  await click(page, "summary-base");
  await expect(page.locator("[data-open-base]")).toBeVisible();
  const before = (await log(page)).history;
  expect(before).toHaveLength(3);
  expect(before[0]!.plan?.day.items[0]!.sets[0]!.weight).toBe(50);
  expect(before[0]!.plan?.adjustments?.[0]?.cardId).toBe(accepted.id);
  await click(page, "open-engine");
  await chooseGym(page, gym);
  await evaluate(page, "oneTime");
  await click(page, "open-base");
  await expect(page.getByRole("dialog")).toContainText("50 кг → 52,5 кг");
  await click(page, "cancel-base");
  const readPlan = async (): Promise<ProgramView> =>
    (await (await page.request.get("/api/v1/programs")).json()).programs[0];
  expect((await readPlan()).version).toBe(plan.version);
  await click(page, "open-base");
  await shot(page, "base", '[role="dialog"]');
  const attempts: unknown[] = [];
  await page.route(operation, async (route) => {
    const body = route.request().postDataJSON();
    if (body.action !== "saveBase") return route.continue();
    attempts.push(body);
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    if (attempts.length === 1) return route.abort("failed");
    return route.fulfill({ response });
  });
  await click(page, "confirm-base");
  await click(page, "retry-decision");
  await expect(page.locator('[data-base="saved"]')).toContainText("52,5 кг");
  expect(attempts).toHaveLength(2);
  expect(attempts[0]).toEqual(attempts[1]);
  const updated = await readPlan();
  expect(updated.version).toBe(plan.version + 1);
  expect(
    updated.plan.blocks[0]!.days[0]!.items[0]!.sets.map((s) => s.weight),
  ).toEqual([52.5, 52.5]);
  expect((await log(page)).history).toEqual(before);
  await chooseGym(page, gym);
  const next = await evaluate(page, "needTwo");
  expect(next.result.comparableCount).toBe(1);
  expect(next.result.sources).toMatchObject([
    { sessionId: before[0]!.id, counted: true },
  ]);
  await expect(page.locator("[data-engine-current]")).toContainText(
    "Есть 1 из 2 занятий",
  );
});

test("@baseline R04 · Free builds a three-day week, performs all six sessions and reviews the next A", async ({
  page,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires migrated local API");
  expect(new URL(baseURL!).origin).toMatch(
    /^http:\/\/(127\.0\.0\.1|localhost):3000$/,
  );
  await setupGym(page, false, true);
  await expect(page.locator("[data-tier-generate]")).toBeVisible();
  await click(page, 'template="threeDays"');
  const weights = [
    [50, 40, 20],
    [40, 35, null],
    [20, 12.5, 15],
  ];
  const keys = [
    ["bench", "barbellRow", "goblet"],
    ["romanianDeadlift", "latPulldown", "pushup"],
    ["goblet", "dumbbellRow", "dumbbellBench"],
  ];
  const screen = async (name: string) =>
    capture(page, "test-results/week/" + name + "-dark-ru-390", {
      width: 390,
      height: 844,
    });
  for (const [i, list] of weights.entries()) {
    await click(page, 'builder-day="' + i + '"');
    const items = page.locator("[data-builder-item]");
    await expect(items).toHaveCount(3);
    for (const [j, mass] of list.entries()) {
      const item = items.nth(j);
      const card = catalog.find((c) => c.media === keys[i]![j])!;
      await expect(item.locator("[data-builder-load]")).toHaveAttribute(
        "data-builder-load",
        card.load,
      );
      const strategy = item.locator("[data-builder-strategy]");
      await expect(strategy).toHaveValue("manual");
      if (i === 0 && j === 0) {
        await item.locator("[data-builder-double]").tap();
        await expect(strategy).toHaveValue("double");
        await expect(strategy).toBeFocused();
      }
      const fields = item.locator('[data-goal="weight"]');
      if (mass === null) {
        await expect(fields).toHaveCount(0);
        continue;
      }
      await expect(fields).toHaveCount(2);
      await expect(fields.first()).toHaveAccessibleName(
        card.load === "perDumbbell" ? "За гантель, кг" : "Общий вес, кг",
      );
      const value = String(mass).replace(".", ",");
      await fields.first().fill(value);
      await item.locator("[data-builder-copy-weight]").tap();
      await expect(fields.last()).toHaveValue(value);
      if (i === 2 && j === 1) {
        await fields
          .first()
          .evaluate((el) => el.scrollIntoView({ block: "center" }));
        await screen("copy");
      }
    }
    await click(page, "builder-day-done");
  }
  const saving = page.waitForResponse("**/api/v1/programs/operations");
  await click(page, "builder-save");
  const response = await saving;
  expect(response.status()).toBe(200);
  const saved: ProgramView = await response.json();
  const days = saved.plan.blocks[0]!.days;
  expect(days.map((d) => d.items.map((it) => it.sets[0]!.weight))).toEqual(
    weights,
  );
  for (const [i, day] of days.entries()) {
    expect(
      day.items.map((it) => catalog.find((c) => c.id === it.exerciseId)?.media),
    ).toEqual(keys[i]);
    expect(
      day.items.every(
        (it) =>
          it.sets.length === 2 && it.sets[0]!.weight === it.sets[1]!.weight,
      ),
    ).toBe(true);
  }
  const mode = page.locator("[data-adaptive-hint]");
  await expect(mode).toBeVisible();
  await mode.evaluate((el) => el.scrollIntoView({ block: "center" }));
  await screen("setup");
  expect((await (await page.request.get("/api/v1/engine")).json()).mode).toBe(
    "manual",
  );
  await click(page, "open-engine");
  expect((await command(page, 'mode="adaptive"')).mode).toBe("adaptive");
  const attempts: string[] = [];
  for (let n = 0; n < 6; n++) {
    const i = n % 3;
    await section(page, "home");
    await expect(page.locator("[data-home-next]")).toContainText(days[i]!.name);
    await page.locator('[data-home-start="plan"]').tap();
    for (let j = 0; j < 3; j++) {
      const card = catalog.find((c) => c.media === keys[i]![j])!;
      if (j)
        await page
          .getByRole("button", { name: "Следующее упражнение", exact: true })
          .tap();
      await expect(page.locator(".exercise-name h2")).toHaveText(card.ru.name);
      const rows = page.locator(".working-set");
      await expect(rows).toHaveCount(2);
      if (card.load === "perDumbbell") {
        await expect(page.locator(".weight-rule")).toContainText(
          "Вес одной гантели",
        );
        if (n === 2 && j === 1) {
          await rows.first().locator(".edit-line").tap();
          const field = page.getByRole("dialog").locator("[name=weight]");
          await expect(field).toHaveAccessibleName("За гантель, кг");
          await expect(field).toHaveValue("12,5");
          await screen("one-weight");
          await page.keyboard.press("Escape");
        }
      }
      for (const row of await rows.all()) {
        if (n >= 3)
          await expect(row.locator("[data-previous]")).toContainText("8");
        if (i === 0 && j === 0) {
          await row.locator(".edit-line").tap();
          const editor = page.getByRole("dialog");
          await editor.locator("[name=reps]").fill("8");
          await editor.locator("[type=submit]").tap();
        } else await row.locator(".check-line").tap();
        await expect(row).toHaveAttribute("data-done", "true");
      }
    }
    await click(page, "finish");
    await click(page, "confirm");
    await expect(page.locator(".summary-stats dd").first()).toHaveText("6");
    await expect(page.locator("[data-summary-next] h3")).toHaveText(
      days[(i + 1) % 3]!.name,
    );
    if (i === 2) {
      await expect(
        page.locator('[data-summary-volume="perDumbbell"] dd'),
      ).toHaveText("440 кг");
      await expect(page.locator('[data-summary-volume="total"] dd')).toHaveText(
        "320 кг",
      );
      await click(page, "summary-calculate");
      await expect(page.locator("[data-summary-comparable]")).toHaveAttribute(
        "data-summary-comparable",
        n === 2 ? "1" : "2",
      );
    }
    const journal = await log(page);
    expect(journal.history).toHaveLength(n + 1);
    const latest = journal.history[0]!;
    if (!i) attempts.push(latest.id);
    expect(latest.plan!.day.id).toBe(days[i]!.id);
    expect(latest.data.entries.map((e) => e.sets.map((s) => s.weight))).toEqual(
      weights[i]!.map((weight) => [weight, weight]),
    );
    expect(
      latest.data.entries.every((e) =>
        e.sets.every((s) => s.done && s.reps === 8),
      ),
    ).toBe(true);
    if (n === 5) {
      await expect(page.locator("[data-summary-proposal]")).toContainText(
        "52,5 кг",
      );
      await screen("after-c");
      await click(page, "summary-plan");
    } else
      await page
        .getByRole("button", { name: "К истории", exact: true })
        .click();
  }
  const book: EngineBook = await (
    await page.request.get("/api/v1/engine")
  ).json();
  const next = book.cards[0]!;
  expect(next.itemId).toBe(days[0]!.items[0]!.id);
  expect(next.result.sources.map((s) => s.sessionId)).toEqual(attempts);
  expect(next.result.proposedReps).toEqual([6, 6]);
  expect(next.result.proposedWeight).toBe(52.5);
  await expect(page.locator("[data-engine-accept]")).toBeInViewport();
  expect((await command(page, "reject")).cards[0]!.decision).toBe("rejected");
  const requesting = page.waitForResponse("**/api/v1/analytics**");
  await section(page, "progress");
  const result = await requesting;
  expect(result.status()).toBe(200);
  const report: AnalyticsReport = await result.json();
  expect(report.current.volumes.find((x) => x.load === "total")).toMatchObject({
    work: 6560,
    workSets: 24,
  });
  expect(
    report.current.volumes.find((x) => x.load === "perDumbbell"),
  ).toMatchObject({ work: 880, workSets: 8 });
  expect(
    report.current.volumes.find((x) => x.load === "bodyweight"),
  ).toMatchObject({ work: null, reps: 32, workSets: 4 });
  await expect(
    page.locator('[data-analytics-volume="perDumbbell"]'),
  ).toContainText("880");
  await section(page, "home");
  await expect(page.locator("[data-home-target]")).toContainText("50 кг");
  await expect(page.locator("[data-home-original]")).toHaveCount(0);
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
  await chooseGym(page, gym);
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
