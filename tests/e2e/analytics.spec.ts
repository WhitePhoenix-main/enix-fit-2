import { preset } from "../../apps/web/app/analytics/ranges";
import { testTier } from "./testTier";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type {
  AnalyticsReport,
  ProgramView,
  TrainingLog,
  EngineBook,
} from "@enix/api-client";
test.use({
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  trace: "off",
  screenshot: "off",
  video: "off",
  serviceWorkers: "allow",
  actionTimeout: 12000,
});
test.describe.configure({ timeout: 135000 });
const go = (p: Page, id: string) =>
  p.locator('nav [data-section="' + id + '"]').click();
const click = (p: Page, key: string) => p.locator("[data-" + key + "]").click();
const field = (p: Page, key: string) => p.locator('[name="' + key + '"]');
const button = (p: Page, name: string) =>
  p.getByRole("button", { name, exact: true }).click();
const sync = (p: Page) => p.locator("[data-sync]");
const synced = (p: Page) =>
  expect(sync(p)).toHaveAttribute("data-sync", "ready", { timeout: 18000 });
const row = (p: Page, i: number) => p.locator(".working-set").nth(i);
const enter = (p: Page, i: number) => row(p, i).locator(".edit-line").click();
const submit = (p: Page) => p.locator('form [type="submit"]').click();
const program = (p: Page, id: string) => click(p, 'open-program="' + id + '"');
const volume = (p: Page) =>
  p
    .locator('[data-analytics-volume="total"][data-unit="kg"] tbody tr')
    .first()
    .locator("td")
    .first();
async function lift(
  p: Page,
  i: number,
  reps: number,
  weight?: number,
  rir?: number,
) {
  await enter(p, i);
  const d = p.getByRole("dialog");
  if (weight !== undefined)
    await d.locator("[name=weight]").fill(String(weight).replace(".", ","));
  await d.locator("[name=reps]").fill(String(reps));
  if (rir !== undefined) await d.locator("[name=rir]").fill(String(rir));
  await d.locator("[type=submit]").click();
  await expect(d).toHaveCount(0);
  await expect(row(p, i)).toHaveAttribute("data-done", "true");
}
async function shot(p: Page, name: string, anchor: string) {
  if (process.env.ENIX_SHOTS !== "1") return;
  await p
    .locator(anchor)
    .first()
    .evaluate(async (el) => {
      await document.fonts.ready;
      if (!el.closest("dialog"))
        window.scrollTo({
          top: el.getBoundingClientRect().top + scrollY - 20,
          behavior: "instant",
        });
    });
  await p.screenshot({
    path: "test-results/analytics/mvp-" + name + "-dark-ru-390.png",
    animations: "disabled",
    scale: "css",
  });
}
async function finish(p: Page, recovery?: number) {
  await click(p, "finish");
  await expect(p.locator("[data-recovery]")).toHaveValue("");
  if (recovery) {
    await p.locator("[data-recovery]").selectOption(String(recovery));
    await shot(p, "rating", "[data-recovery]");
  }
  await click(p, "confirm");
  await button(p, "К истории");
}
async function save(p: Page): Promise<ProgramView> {
  const wait = p.waitForResponse("**/api/v1/programs/operations");
  await click(p, "builder-save");
  const res = await wait;
  expect(res.status()).toBe(200);
  await expect(p.locator(".program-screen .confirmation")).toBeVisible();
  return res.json();
}
async function log(p: Page): Promise<TrainingLog> {
  const res = await p.request.get("/api/v1/training");
  expect(res.ok()).toBeTruthy();
  return res.json();
}
async function report(p: Page, kg: number): Promise<AnalyticsReport> {
  const wait = p.waitForResponse("**/api/v1/analytics**");
  await go(p, "progress");
  const res = await wait;
  expect(res.status()).toBe(200);
  const data: AnalyticsReport = await res.json();
  expect(
    data.current.volumes.find((x) => x.load === "total" && x.unit === "kg")
      ?.work,
  ).toBe(kg);
  await expect(volume(p)).toContainText(new Intl.NumberFormat("ru").format(kg));
  return data;
}
async function revise(p: Page) {
  await go(p, "workout");
  await p.locator(".history-row").first().click();
  await button(p, "Исправить");
}
test("E04 · compare three sessions, open the source, revise the rating and return to Free", async ({
  page,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires migrated local API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  await page.goto("/#register");
  await field(page, "email").fill(randomUUID() + "@example.invalid");
  await field(page, "password").fill(randomUUID());
  await submit(page);
  await field(page, "displayName").fill("Лина");
  await field(page, "timeZone").selectOption("Asia/Irkutsk");
  await submit(page);
  await testTier(page, "pro");
  await go(page, "workout");
  for (const [i, reps] of [9, 8, 7].entries()) {
    await click(page, "start");
    await click(page, "add-exercise");
    await page
      .getByRole("dialog")
      .locator(".exercise-row")
      .filter({ hasText: "Жим штанги лёжа" })
      .click();
    await lift(page, 0, reps, 50);
    await click(page, "finish");
    await page.locator("[data-recovery]").selectOption(String(4 - i));
    await click(page, "confirm");
    await button(page, "К истории");
    await expect(page.locator(".history-row")).toHaveCount(i + 1);
  }
  const check = async (finding: string) => {
    const data = await report(page, 1200);
    expect(data.ruleVersion).toBe("ENIX-STATS-02");
    const weekly = page.waitForResponse((r) =>
      r.url().includes("/api/v1/analytics?"),
    );
    await click(page, 'period="7"');
    const week: AnalyticsReport = await (await weekly).json();
    expect(week.current).toMatchObject({ sessions: 3, days: 1, workSets: 3 });
    await expect(page.locator("[data-report-result] h2")).toHaveText(
      "3 тренировки за 7 дней",
    );
    await expect(page.locator("[data-report-work]")).toHaveText("3");
    await expect(page.locator('[data-overview-metric="reps"]')).toContainText(
      "9 повт.",
    );
    await expect(page.locator("[data-overview-endpoints]")).not.toContainText(
      "→",
    );
    expect(data.series[0]!.observation).toBe("decline");
    expect(data.series[0]!.recoveryObservation).toBe(finding);
    await click(page, 'analytics-tab="strength"');
    await expect(page.locator("[data-analytics-recovery]")).toHaveAttribute(
      "data-analytics-recovery",
      finding,
    );
    return data.series[0]!.points.at(-1)!;
  };
  const last = await check("bothDeclined");
  await page
    .locator('.stats-recent [data-analytics-source="' + last.sessionId + '"]')
    .click();
  await expect(page.locator("[data-history-recovery]")).toContainText("2/5");
  await page.keyboard.press("Escape");
  for (const [value, code] of [
    ["3", "notBothDeclined"],
    ["", "incomplete"],
  ] as const) {
    await revise(page);
    await button(page, "Параметры тренировки");
    await page.locator("[data-recovery]").selectOption(value);
    await page.getByRole("dialog").locator('[type="submit"]').click();
    await button(page, "К истории");
    const updated = await check(code);
    expect(updated.sessionId).toBe(last.sessionId);
    expect(updated.revision).toBeGreaterThan(last.revision);
  }
  await testTier(page, "free");
  await expect(page.locator("[data-tier-comparison]")).toBeVisible();
  await click(page, 'analytics-tab="strength"');
  await expect(page.locator("[data-analytics-series]")).toBeVisible();
  await expect(page.locator("[data-analytics-trend]")).toHaveCount(0);
  // Use three real workouts so the comparison example cannot substitute for them.
  async function loadReport(action: () => Promise<void>) {
    const reloading = page.waitForResponse(
      (r) => r.url().includes("/api/v1/analytics?") && r.status() === 200,
    );
    await action();
    const response = await reloading;
    const value: AnalyticsReport = await response.json();
    return {
      value,
      params: Object.fromEntries(new URL(response.url()).searchParams),
    };
  }
  const initial = await loadReport(() => click(page, "report-refresh"));
  const dates = preset(initial.value.current.to, 10);
  const { from, to } = dates;
  await click(page, "custom-period");
  const form = page.locator("[data-date-form]");
  await form.locator("[name=from]").fill(from);
  await form.locator("[name=to]").fill(to);
  await expect(form.locator("[name=compareFrom]")).toHaveCount(0);
  const free = await loadReport(() => form.locator("[type=submit]").click());
  expect(free.params).toEqual({ from, to });
  expect(free.value.previous).toBeFalsy();
  await expect(page.locator('[data-analytics-view="overview"]')).toBeVisible();
  await click(page, 'analytics-tab="strength"');
  await click(page, 'analytics-metric="estimate"');
  const chosen = page.locator("[data-analytics-series] option:checked");
  const exercise = await chosen.innerText();
  expect(exercise).toContain("Жим штанги лёжа");
  const currentLabel = await page.locator("[data-current-range]").innerText();
  for (const tier of ["free", "pro"] as const) {
    await click(page, "tier-comparison");
    await expect(page.locator("[data-current-tier=free]")).toBeVisible();
    await expect(page.locator("[data-week-example]")).toBeVisible();
    if (tier === "pro") {
      await testTier(page, "pro", false);
      await click(page, "refresh-tier");
      await expect(page.locator("[data-current-tier=pro]")).toBeVisible();
    }
    const restored = await loadReport(() => click(page, "report-return"));
    expect(restored.params).toEqual(tier === "free" ? { from, to } : dates);
    expect(restored.value.current).toEqual(free.value.current);
    expect(restored.value.current.sessions).toBe(3);
    if (tier === "pro")
      expect(restored.value.previous).toMatchObject({
        from: dates.compareFrom,
        to: dates.compareTo,
        sessions: 0,
      });
    else expect(restored.value.previous).toBeFalsy();
    await expect(chosen).toHaveText(exercise);
    await expect(page.locator("[data-current-range]")).toHaveText(currentLabel);
    for (const key of [
      "custom-period",
      "analytics-tab=strength",
      "analytics-metric=estimate",
    ])
      await expect(page.locator("[data-" + key + "]")).toHaveAttribute(
        "aria-pressed",
        "true",
      );
    await expect(page.locator("[data-compare-range]")).toHaveCount(
      tier === "pro" ? 1 : 0,
    );
    await expect(page.locator("[data-week-example]")).toHaveCount(0);
  }
  expect((await log(page)).history).toHaveLength(3);
  await go(page, "profile");
  await click(page, "signout");
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "login",
  );
});
test("MVP · A offline, restart, lost reply, revision, B–D, A again, source and deletion", async ({
  page,
  context,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires migrated local API");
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
  await go(page, "plans");
  await click(page, 'template="cycle"');
  await page.locator("[data-builder-name]").fill("Первый цикл");
  await click(page, 'builder-day="0"');
  await page.locator("[data-builder-strategy]").selectOption("double");
  for (const i of [0, 1])
    for (const [k, v] of Object.entries({
      weight: "50",
      repsMin: "6",
      repsMax: "8",
    }))
      await page
        .locator('[data-builder-goal="' + i + '"] [data-goal="' + k + '"]')
        .fill(v);
  await click(page, "builder-day-done");
  const plan = await save(page),
    bench = plan.plan.blocks[0]!.days[0]!.items[0]!.exerciseId;
  expect(plan.plan.blocks[0]!.days).toHaveLength(4);
  const phrase = randomUUID();
  await go(page, "profile");
  await click(page, "enable-offline");
  await field(page, "passphrase").fill(phrase);
  await field(page, "repeatPhrase").fill(phrase);
  await click(page, "create-vault");
  await expect(page.locator("[data-device-ready]")).toBeVisible({
    timeout: 35000,
  });
  await go(page, "plans");
  await context.setOffline(true);
  await program(page, plan.id);
  await click(page, "start-plan");
  await lift(page, 0, 8);
  await expect(sync(page)).toHaveAttribute("data-pending", "2");
  await page.close();
  const p = await context.newPage();
  await p.goto("/#workout");
  await field(p, "passphrase").fill(phrase);
  await click(p, "unlock");
  await expect(row(p, 0)).toContainText("× 8");
  await lift(p, 1, 7, undefined, 0);
  await finish(p, 3);
  await expect(sync(p)).toHaveAttribute("data-pending", "4");
  await go(p, "progress");
  await expect(p.locator("[data-report-refresh]")).toBeDisabled();
  await go(p, "workout");
  const events: string[] = [];
  await p.route("**/api/v1/training/operations", async (r) => {
    events.push(r.request().postDataJSON().operationId);
    if (events.length === 1) {
      expect((await r.fetch()).status()).toBe(200);
      return r.abort("failed");
    }
    return r.continue();
  });
  await context.setOffline(false);
  await expect(sync(p)).toContainText("Нет ответа сервера", { timeout: 15000 });
  await click(p, "sync-retry");
  await synced(p);
  expect(events).toHaveLength(5);
  expect(events[0]).toBe(events[1]);
  const original = await log(p);
  expect(original.history).toHaveLength(1);
  const first = original.history[0]!;
  expect(first.data.entries[0]!.sets.map((x) => [x.weight, x.reps])).toEqual([
    [50, 8],
    [50, 7],
  ]);
  expect(first.data.recovery).toBe(3);
  const a = await report(p, 750);
  expect(a.current).toMatchObject({
    sessions: 1,
    workSets: 2,
    recovery: 3,
    recoveryCount: 1,
  });
  expect(
    a.series[0]!.records.find((r) => r.metric === "estimate")!.source.estimate,
  ).toBe(60);
  await shot(p, "750", "[data-analytics-volume]");
  await revise(p);
  await lift(p, 1, 8);
  await button(p, "К истории");
  await synced(p);
  const corrected = await report(p, 800);
  expect(
    corrected.series[0]!.records.find((r) => r.metric === "estimate")!.source
      .estimate,
  ).toBe(62.1);
  await shot(p, "800", "[data-analytics-volume]");
  await click(p, 'analytics-tab="strength"');
  await click(p, 'analytics-record="estimate"');
  await expect(p.locator("[data-source-set]")).toHaveAttribute(
    "data-source-set",
    first.data.entries[0]!.sets[1]!.id,
  );
  await expect(p.locator("[data-history-recovery]")).toContainText("3/5");
  const record = p.locator('[data-analytics-record="estimate"]');
  await expect(record).toHaveAttribute(
    "data-revision",
    String(
      corrected.series[0]!.records.find((r) => r.metric === "estimate")!.source
        .revision,
    ),
  );
  await expect(p.locator("[data-source-set]")).toBeInViewport();
  await shot(p, "source", "[data-source-set]");
  await p.keyboard.press("Escape");
  await expect(record).toBeFocused();
  for (const n of [2, 3, 4]) {
    await go(p, "plans");
    await program(p, plan.id);
    await expect(p.locator('[data-ordinal="' + n + '"]')).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    await click(p, "start-plan");
    await lift(p, 0, 8, 20);
    await finish(p);
    await synced(p);
  }
  await go(p, "plans");
  await program(p, plan.id);
  await expect(p.locator('[data-ordinal="5"]')).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await click(p, "edit-plan");
  await p.locator("[data-builder-name]").fill("Второй цикл");
  await click(p, 'builder-day="0"');
  for (const i of [0, 1])
    await p
      .locator('[data-builder-goal="' + i + '"] [data-goal="weight"]')
      .fill("55");
  await click(p, "builder-day-done");
  const edited = await save(p);
  expect(
    edited.plan.blocks[0]!.days[0]!.items[0]!.sets.map((x) => x.weight),
  ).toEqual([55, 55]);
  await go(p, "workout");
  await p.locator(".history-row").last().click();
  await p.locator(".plan-stamp summary").click();
  await expect(p.locator(".plan-stamp")).toContainText("Первый цикл");
  await expect(p.locator(".plan-stamp")).toContainText("50 кг");
  await expect(p.locator(".history-set[data-done=true]")).toHaveCount(2);
  await p.keyboard.press("Escape");
  await go(p, "plans");
  await program(p, plan.id);
  await click(p, "open-engine");
  const action = async (key: string): Promise<EngineBook> => {
    const wait = p.waitForResponse("**/api/v1/engine/operations");
    await click(p, "engine-" + key);
    const res = await wait;
    expect(res.status()).toBe(200);
    return res.json();
  };
  await action('mode="adaptive"');
  const advisory = (await action("evaluate")).cards[0]!;
  expect(advisory.result.reason).toBeTruthy();
  await expect(p.locator("[data-engine-current]")).toContainText(
    "ENIX-PROG-02",
  );
  expect((await action("reject")).cards[0]!.decision).toBe("rejected");
  await click(p, "start-plan");
  await lift(p, 0, 8, 52.5, 0);
  await lift(p, 1, 7, 50);
  await finish(p);
  await synced(p);
  const beforeDelete = await report(p, 800 + 160 + 420 + 350);
  expect(beforeDelete.current.sessions).toBe(5);
  const index = beforeDelete.series.findIndex((s) => s.exerciseId === bench);
  expect(index).toBeGreaterThanOrEqual(0);
  const series = beforeDelete.series[index]!;
  expect(series.points.map((pt) => pt.reps)).toEqual([8, 8, 8, 7]);
  expect(series.records.find((r) => r.metric === "weight")!.source.weight).toBe(
    52.5,
  );
  await click(p, 'analytics-tab="strength"');
  await p.locator("[data-analytics-series]").selectOption(String(index));
  await expect(p.locator('[data-analytics-record="weight"]')).toContainText(
    "52,5",
  );
  await shot(p, "bests", ".stats-best");
  await revise(p);
  await enter(p, 0);
  await click(p, "delete");
  await p.locator(".se-danger").click();
  await expect(p.locator(".working-set")).toHaveCount(1);
  await button(p, "К истории");
  await synced(p);
  const deleted = await report(p, 800 + 160 + 350);
  const remaining = deleted.series.find((s) => s.exerciseId === bench)!;
  expect(remaining.points).toHaveLength(3);
  expect(
    remaining.records.find((r) => r.metric === "weight")!.source.weight,
  ).toBe(50);
  expect(
    remaining.records.find((r) => r.metric === "estimate")!.source.estimate,
  ).toBe(62.1);
  expect((await log(p)).history.find((x) => x.id === first.id)!.plan).toEqual(
    first.plan,
  );
});
