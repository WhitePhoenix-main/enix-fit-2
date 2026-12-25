import { expect, test, type Page } from "@playwright/test";
import { example } from "../fixtures/engine";
import { engineText } from "../../packages/i18n/engine";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  viewport: { width: 390, height: 844 },
});

async function open(
  page: Page,
  { profile, library, program, engine }: ReturnType<typeof example>,
) {
  const userId = profile.id;
  const data = new Map<string, unknown>([
    ["/api/v1/profile", profile],
    ["/api/v1/library", library],
    ["/api/v1/programs", { userId, programs: [program] }],
    ["/api/v1/training", { userId, active: null, history: [] }],
    ["/api/v1/engine", engine],
  ]);
  await page.route("**/api/**", (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill(
      data.has(path) ? { json: data.get(path) } : { status: 404 },
    );
  });
  await page.goto("/#plans");
  await page.locator("[data-open-program]").click();
  await page.locator("[data-open-engine]").click();
  const panel = page.locator("[data-engine-panel]");
  await expect(panel.locator("[data-engine-item]")).toHaveCount(1);
  return panel;
}

test("R03 · show the one-time decision before strategy settings", async ({
  page,
}) => {
  const panel = await open(page, example());
  const accept = panel.locator("[data-engine-accept]");
  await expect(accept).toBeEnabled();
  await expect(accept).toHaveAccessibleName(engineText.ru.accept);
  await expect(panel.locator("[data-engine-keep]")).toHaveAccessibleName(
    engineText.ru.reject,
  );
  const first = panel
    .locator(
      "[data-engine-accept],[data-engine-settings],[data-engine-strategy]",
    )
    .first();
  await expect(first).toHaveAttribute("data-engine-accept", /.*/);
  const target = panel.locator("[data-engine-target]");
  await expect(target).toContainText("52,5 кг × 6");
  await expect(panel.locator("[data-engine-settings]")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(panel.locator("[data-engine-strategy]")).toBeHidden();
  await expect(panel.locator("[data-engine-details]")).toHaveAttribute(
    "aria-expanded",
    "false",
  );
  await expect(panel.locator("[data-open-base]")).toHaveCount(0);
  const positions = await Promise.all(
    [target, accept, panel.locator("[data-engine-settings]")].map(
      async (item) => (await item.boundingBox())!.y,
    ),
  );
  expect(positions[0]!).toBeLessThan(positions[1]!);
  expect(positions[1]!).toBeLessThan(positions[2]!);
});

function oneSession() {
  const sample = example();
  const result = sample.card.result;
  result.reason = "needTwo";
  result.status = "insufficient";
  result.proposedWeight = null;
  result.proposedReps = [];
  result.sources = result.sources.slice(0, 1);
  result.comparableCount = 1;
  return sample;
}

test("R03 · one counted workout is acknowledged with its actual source", async ({
  page,
}) => {
  const panel = await open(page, oneSession());
  const current = panel.locator("[data-engine-current]");
  await expect(current.locator('[data-comparable="1"]')).toHaveText(
    "Есть 1 из 2 занятий",
  );
  await expect(current.locator("[data-engine-accept]")).toHaveCount(0);
  await current.locator("[data-engine-details]").press("Enter");
  await expect(current.locator("[data-engine-source]")).toHaveCount(1);
  await expect(current.locator("[data-counted=true]")).toBeVisible();
});

for (const state of [
  "uncounted",
  "wrong weight",
  "no source",
  "no history",
] as const) {
  test(
    "R03 · no one-of-two claim when evidence is missing · " + state,
    async ({ page }) => {
      const sample = oneSession();
      const { result } = sample.card;
      if (state === "uncounted") result.sources[0]!.counted = false;
      else if (state === "wrong weight") result.sources[0]!.weights[0] = 45;
      else result.sources = [];
      if (state === "no history") {
        result.reason = "noHistory";
        result.comparableCount = 0;
      }
      const panel = await open(page, sample);
      await expect(panel).not.toContainText("Есть 1 из 2 занятий");
      await expect(panel.locator("[data-comparable]")).toHaveCount(0);
      await expect(panel.locator("[data-engine-accept]")).toHaveCount(0);
    },
  );
}

test("R03 · a card from an earlier rule is history, never an actionable target", async ({
  page,
}) => {
  const sample = example();
  const { result } = sample.card;
  result.ruleVersion = "ENIX-PROG-01";
  delete result.comparableCount;
  delete result.load;
  for (const source of result.sources) delete source.counted;
  const panel = await open(page, sample);
  await expect(panel.locator("[data-engine-current]")).toHaveCount(0);
  await expect(panel.locator("[data-engine-accept]")).toHaveCount(0);
  const stale = panel.locator("[data-engine-history] [data-engine-stale]");
  await stale.locator("summary").press("Enter");
  await expect(stale.locator("[data-engine-rule]")).toHaveText("ENIX-PROG-01");
  await expect(stale.locator("[data-engine-source]")).toHaveCount(2);
  await expect(stale.locator("[data-engine-accept]")).toHaveCount(0);
});

test("R03 · an expired decision explains its source change without offering the old weight", async ({
  page,
}) => {
  const sample = example();
  sample.card.decision = "expired";
  sample.card.expiredReason = "sourceChanged";
  const panel = await open(page, sample);
  const stale = panel.locator("[data-engine-stale]");
  await expect(stale.locator("[data-engine-expired]")).toHaveText(
    engineText.ru.expiredReason.sourceChanged,
  );
  await expect(panel.locator("[data-engine-current]")).toHaveCount(0);
  await stale.locator("summary").press("Space");
  await expect(stale.locator("[data-engine-rule]")).toHaveText("ENIX-PROG-02");
  await expect(
    panel.locator(
      "[data-engine-target],[data-engine-accept],[data-engine-progress]",
    ),
  ).toHaveCount(0);
  await expect(page.locator("[data-accepted-targets]")).toHaveCount(0);
});

for (const issue of [
  "repeated session",
  "missing set",
  "out-of-range reps",
] as const) {
  test(
    "R03 · invalid suggestion has no actionable target · " + issue,
    async ({ page }) => {
      const sample = example();
      const { result } = sample.card;
      if (issue === "repeated session")
        result.sources[1]!.sessionId = result.sources[0]!.sessionId;
      else if (issue === "missing set") result.proposedReps.pop();
      else result.proposedReps[0] = result.goals[0]!.repsMax + 1;
      const panel = await open(page, sample);
      await expect(panel.locator("[data-engine-target]")).toHaveCount(0);
      await expect(panel.locator("[data-engine-accept]")).toHaveCount(0);
      await expect(page.locator("[data-accepted-targets]")).toHaveCount(0);
    },
  );
}
