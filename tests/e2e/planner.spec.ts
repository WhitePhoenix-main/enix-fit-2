import { testTier } from "./testTier";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type {
  PlannerRequest,
  PlannerPreview,
  ProgramBook,
  ProgramView,
  TrainingLog,
} from "@enix/api-client";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";
test.use({
  serviceWorkers: "block",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  trace: "off",
  screenshot: "off",
  video: "off",
  actionTimeout: 10000,
});
test.describe.configure({ timeout: 95000 });
const previewPath = "**/api/v1/engine/preview";
const el = (p: Page, k: string) => p.locator("[data-" + k + "]");
const tap = (p: Page, k: string) => el(p, k).click();
const nav = (p: Page, k: string) =>
  p.locator('nav [data-section="' + k + '"]').click();
const exercise = (media: string) => catalog.find((e) => e.media === media)!;
async function save(p: Page): Promise<ProgramView> {
  const wait = p.waitForResponse("**/api/v1/programs/operations");
  await tap(p, "builder-save");
  const response = await wait;
  expect(response.status()).toBe(200);
  await expect(p.locator("[data-plan-detail]")).toBeVisible();
  await expect(p.locator(".program-screen .confirmation")).toBeVisible();
  return response.json();
}
async function plans(p: Page): Promise<ProgramView[]> {
  const res = await p.request.get("/api/v1/programs");
  expect(res.ok()).toBeTruthy();
  return ((await res.json()) as ProgramBook).programs;
}
async function preview(p: Page, update = false) {
  const wait = p.waitForResponse(previewPath);
  await tap(p, update ? "planner-recompute" : "planner-preview");
  const res = await wait;
  expect(res.status()).toBe(200);
  const req = res.request().postDataJSON() as PlannerRequest;
  const result: PlannerPreview = await res.json();
  expect(result.ruleVersion).toBe("ENIX-PLAN-02");
  await expect(el(p, "planner-result")).toBeVisible();
  return { req, result };
}
async function capture(p: Page, name: string, anchor: string) {
  if (process.env.ENIX_SHOTS !== "1") return;
  await p
    .locator(anchor)
    .first()
    .evaluate(async (el) => {
      await document.fonts.ready;
      if (!el.closest("dialog"))
        window.scrollTo({
          top: el.getBoundingClientRect().top + scrollY - 16,
          behavior: "instant",
        });
    });
  await p.screenshot({
    path: "test-results/planner/live-" + name + "-dark-ru-390.png",
    animations: "disabled",
    scale: "css",
  });
}
test("G01–G02 · regenerate, respect exclusions, inspect sources, copy a template and selectively optimize", async ({
  page: p,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires local migrated API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  await p.goto("/#register");
  const field = (k: string) => p.locator('[name="' + k + '"]');
  const submit = () => p.locator('form [type="submit"]').click();
  await field("email").fill(randomUUID() + "@example.invalid");
  await field("password").fill(randomUUID());
  await submit();
  await field("displayName").fill("Кира");
  await field("timeZone").selectOption("Asia/Irkutsk");
  await submit();
  await testTier(p, "pro");
  await nav(p, "plans");
  await expect(el(p, "template")).toHaveCount(5);
  await tap(p, 'template="cycle"');
  const first = await save(p);
  await tap(p, "start-plan");
  await p.locator(".working-set .edit-line").first().click();
  const d = p.getByRole("dialog");
  await d.locator("[name=weight]").fill("50");
  await d.locator("[name=reps]").fill("8");
  await d.locator("[type=submit]").click();
  await expect(p.locator(".working-set").first()).toHaveAttribute(
    "data-done",
    "true",
  );
  await tap(p, "finish");
  await tap(p, "confirm");
  await p.getByRole("button", { name: "К истории", exact: true }).click();
  await expect(p.locator(".history-row")).toHaveCount(1);
  const journal: TrainingLog = await (
    await p.request.get("/api/v1/training")
  ).json();
  const source = journal.history[0]!;
  await nav(p, "plans");
  await tap(p, "generate-program");
  await expect(el(p, 'planner="generate"')).toBeVisible();
  await el(p, "planner-goal").selectOption("hypertrophy");
  await el(p, "planner-experience").selectOption("regular");
  await el(p, "planner-cycle").selectOption("4");
  await el(p, "planner-minutes").fill("35");
  await el(p, 'planner-priority="chest"').check();
  await el(p, 'planner-equipment="barbell"').check();
  await el(p, "planner-filters").locator("summary").click();
  const bench = exercise("bench").id,
    pushup = exercise("pushup").id;
  await tap(p, 'planner-prefer="' + bench + '"');
  await tap(p, 'planner-exclude="' + pushup + '"');
  await el(p, 'planner-movement="curl"').check();
  const conflict = await preview(p);
  expect(conflict.req.equipment).toEqual(["barbell"]);
  expect(conflict.result.draft).toBeNull();
  await expect(
    el(p, 'planner-issue="preferredEquipment"').first(),
  ).toContainText(/скамь/i);
  await capture(p, "conflict", "[data-planner-result]");
  await el(p, 'planner-equipment="bench"').check();
  const { req, result } = await preview(p);
  expect(req).toMatchObject({
    cycleDays: 4,
    frequency: 3,
    goal: "hypertrophy",
    minutes: 35,
    preferredIds: [bench],
    excludedIds: [pushup],
    excludedMovements: ["curl"],
  });
  expect(result.historyCount).toBe(1);
  expect(result.draft?.blocks[0]!.days).toHaveLength(4);
  expect(result.days.every((day) => day.seconds <= 35 * 60)).toBe(true);
  const picks = result.days.flatMap((day) => day.picks);
  expect(picks.find((x) => x.exerciseId === bench)!.sessionIds).toContain(
    source.id,
  );
  const movements = new Set(
    picks.map(
      (pick) => catalog.find((e) => e.id === pick.exerciseId)?.movement,
    ),
  );
  expect(movements).toEqual(
    new Set(["horizontalPush", "squat", "horizontalPull", "hinge"]),
  );
  for (const item of result.draft!.blocks[0]!.days.flatMap(
    (day) => day.items,
  )) {
    for (const id of [item.exerciseId, item.alternativeId]) {
      if (!id) continue;
      const movement = catalog.find((e) => e.id === id)!;
      expect(id).not.toBe(pushup);
      expect(movement.movement).not.toBe("curl");
      expect(
        movement.equipment.every((k) =>
          ["none", "barbell", "bench"].includes(k),
        ),
      ).toBe(true);
    }
    expect(item.sets.every((x) => x.weight === null)).toBe(true);
  }
  await capture(p, "draft", "[data-planner-days]");
  await el(p, 'planner-source="' + source.id + '"')
    .first()
    .click();
  await expect(p.locator(".history-set[data-done=true]")).toContainText(
    "50 кг",
  );
  await capture(p, "source", ".history-set");
  await p.keyboard.press("Escape");
  // A second direct preview with the same input must be byte-for-byte equivalent in JSON values.
  const csrf = await (await p.request.get("/api/v1/auth/csrf")).json();
  const check = await p.request.post("/api/v1/engine/preview", {
    data: req,
    headers: {
      origin: new URL(p.url()).origin,
      "X-CSRF-TOKEN": csrf.token,
      "X-Expected-Actor": result.userId,
    },
  });
  expect(check.status()).toBe(200);
  expect(await check.json()).toEqual(result);
  expect(await plans(p)).toHaveLength(1);
  await tap(p, "planner-edit");
  await expect(el(p, "builder-day")).toHaveCount(4);
  const generated = await save(p);
  expect(generated.plan.blocks[0]!.id).not.toEqual(result.draft!.blocks[0]!.id);
  expect(
    generated.plan.blocks[0]!.days.map((d) => d.items.map((x) => x.exerciseId)),
  ).toEqual(
    result.draft!.blocks[0]!.days.map((d) => d.items.map((x) => x.exerciseId)),
  );
  await tap(p, "plan-back");
  await tap(p, 'template="body"');
  const original = await save(p);
  await tap(p, "optimize-program");
  await expect(el(p, 'planner="optimize"')).toBeVisible();
  const initial = await preview(p);
  expect(initial.req).toMatchObject({
    programId: original.id,
    baseRevision: original.revision,
    selectedIds: [],
  });
  expect(initial.result.patches.length).toBeGreaterThanOrEqual(2);
  expect(initial.result.draft).toEqual(original.plan);
  const patch = initial.result.patches.find((x) => x.reason === "targets")!;
  await capture(p, "choices", "[data-planner-patches]");
  await el(p, 'planner-select="' + patch.id + '"').check();
  await expect(el(p, "planner-stale")).toBeVisible();
  const review = await preview(p, true);
  expect(review.req.selectedIds).toEqual([patch.id]);
  expect((await plans(p)).find((x) => x.id === original.id)).toEqual(original);
  const expected = structuredClone(original.plan);
  const day = expected.blocks
    .find((b) => b.id === patch.blockId)!
    .days.find((d) => d.id === patch.dayId)!;
  const idx = day.items.findIndex((i) => i.id === patch.before.id);
  expect(idx).toBeGreaterThanOrEqual(0);
  day.items[idx] = patch.after;
  expect(review.result.draft).toEqual(expected);
  await capture(p, "validated", "[data-planner-result]");
  await tap(p, "planner-edit");
  const saved = await save(p);
  expect(saved.plan).toEqual(expected);
  expect(saved.version).toBe(2);
  expect(saved.id).toBe(original.id);
  const book = await plans(p);
  expect(book).toHaveLength(3);
  expect(book.find((x) => x.id === first.id)?.plan).toEqual(first.plan);
  expect(book.find((x) => x.id === generated.id)).toEqual(generated);
});
