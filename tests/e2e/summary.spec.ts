import { expect, test, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import type { WorkoutSession, WorkoutCommand } from "@enix/api-client";
import { example } from "../fixtures/engine";
import { workout, prepare, endpoint } from "./training-fixture";
import { plannedData } from "../../apps/web/app/programs/model";
import { planSnapshot } from "../../apps/web/app/programs/schedule";
import { capture } from "./capture";
import { summaryText } from "../../packages/i18n/summary";
import { workoutText } from "../../packages/i18n/training";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 7000,
});
test.describe.configure({ mode: "parallel", timeout: 45000 });

const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
type Example = ReturnType<typeof example>;
function planned(fixture: Example) {
  const { program, profile, item } = fixture;
  const slot = program.next!;
  const current = workout("active", program.plan.name);
  const previous = workout(
    "completed",
    program.plan.name,
    "2026-12-10T07:45:00Z",
  );
  for (const entry of [current, previous]) {
    const plan = planSnapshot(program, slot);
    if (entry === previous) plan.reference.slotId = crypto.randomUUID();
    entry.unit = profile.unit;
    entry.plan = plan;
    entry.snapshots = [{ ...entry.snapshots[0]!, entryId: item.id }];
    entry.data = plannedData(plan);
    for (const [index, set] of entry.data.entries[0]!.sets.entries()) {
      set.done = true;
      set.reps = entry === previous && index === 1 ? 7 : 8;
      set.rir = 2;
    }
  }
  slot.status = "done";
  slot.sessionId = current.id;
  program.next = program.slots[1]!;
  program.plan.blocks[0]!.days[1]!.name =
    profile.locale === "ru" ? "B · Ноги" : "B · Legs";
  return { current, history: [previous] };
}

async function finish(
  page: Page,
  fixture: Example,
  current: WorkoutSession,
  history: WorkoutSession[],
  scenario: "success" | "unavailable" | "lost" = "success",
) {
  const { profile, program, engine } = fixture;
  const userId = profile.id;
  await prepare(page, profile);
  let active: WorkoutSession | null = current;
  const mutations: WorkoutCommand[] = [];
  await page.route(endpoint, (route) =>
    route.fulfill({ json: { userId, history, active } }),
  );
  await page.route("**/api/v1/auth/csrf", (route) =>
    route.fulfill({ json: { token: "fixture", id: userId } }),
  );
  await page.route("**/api/v1/programs", (route) =>
    route.fulfill(
      scenario === "unavailable"
        ? { status: 503 }
        : { json: { userId, programs: [program] } },
    ),
  );
  await page.route("**/api/v1/engine", (route) =>
    route.fulfill(
      route.request().method() === "GET" ? { json: engine } : { status: 405 },
    ),
  );
  await page.route("**/api/v1/training/operations", (route) => {
    const body: WorkoutCommand = route.request().postDataJSON();
    mutations.push(body);
    expect(body.action).toBe("finish");
    const session: WorkoutSession = {
      ...current,
      status: "completed",
      revision: current.revision + 1,
      data: body.data,
      finishedAt: "2026-12-12T10:18:12Z",
    };
    if (active) {
      active = null;
      history.unshift(session);
    }
    if (scenario === "lost" && mutations.length === 1)
      return route.abort("connectionreset");
    return route.fulfill({ json: session });
  });
  await page.goto("/#workout");
  await page.locator("[data-finish]").click();
  await page.locator("[data-confirm]").click();
  if (scenario === "lost") {
    await expect(page.locator("[data-summary]")).toHaveCount(0);
    await page
      .getByRole("button", {
        name: workoutText[profile.locale].retry,
        exact: true,
      })
      .click();
    expect(mutations[0]).toBeDefined();
  }
  const dialog = page.getByRole("dialog");
  await expect(dialog).toHaveAccessibleName(
    workoutText[profile.locale].finished,
  );
  if (scenario === "lost") {
    expect(mutations).toHaveLength(2);
    expect(mutations[1]).toEqual(mutations[0]);
  } else expect(mutations).toHaveLength(1);
  return dialog;
}
for (const locale of ["ru", "en"] as const)
  for (const theme of ["dark", "light"] as const) {
    test(
      "R03 · finish day A, compare one lift and offer the actual day B · " +
        locale +
        " · " +
        theme,
      async ({ page }, info) => {
        const fixture = example(locale, theme);
        const { current, history } = planned(fixture);
        const dialog = await finish(page, fixture, current, history);
        await expect(dialog).toContainText(workoutText[locale].done + " · 2");
        await expect(dialog.locator("[data-summary-next]")).toBeVisible();
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          await page.mouse.move(0, 0);
          await dialog.evaluate((el) => {
            el.scrollTop = 0;
          });
          const label = "summary-" + theme + "-" + locale + "-" + width;
          await capture(page, "test-results/summary/" + label, {
            width,
            height,
          });
          const issues = await dialog.evaluate((el) =>
            [el, ...el.querySelectorAll("button,a,dl,dd,h2,h3,p,strong")]
              .filter((row) => {
                if (!row.getClientRects().length) return false;
                const box = row.getBoundingClientRect();
                return (
                  box.left < 0 ||
                  box.right > innerWidth + 1 ||
                  row.scrollWidth > row.clientWidth + 1 ||
                  (row.matches("a,button") &&
                    (box.width < 44 || box.height < 44))
                );
              })
              .map((row) => row.outerHTML.slice(0, 80)),
          );
          expect.soft(issues, label).toEqual([]);
          if (
            (width === 390 && locale === "ru" && theme === "dark") ||
            (width === 1440 && locale === "en" && theme === "light")
          ) {
            const { violations, incomplete } = await new AxeBuilder({ page })
              .withTags([
                "wcag2a",
                "wcag2aa",
                "wcag21a",
                "wcag21aa",
                "wcag22aa",
              ])
              .analyze();
            await info.attach(label + "-axe.json", {
              body: JSON.stringify({ violations, incomplete }),
              contentType: "application/json",
            });
            expect
              .soft(
                violations.flatMap((v) =>
                  v.nodes.map((n) => [v.id, n.target, n.failureSummary]),
                ),
              )
              .toEqual([]);
          }
        }
        await expect(dialog.locator(".summary-volume h3")).toContainText(
          locale === "ru" ? "Вес × повторы" : "Weight × reps",
          { timeout: 900 },
        );
        await expect(
          dialog.locator("[data-summary-volume=total] dt"),
        ).toHaveText(locale === "ru" ? "По общему весу" : "Total load", {
          timeout: 900,
        });
        await expect(dialog.locator("[data-summary-time]")).toHaveText("18:12");
        await expect(
          dialog.locator('[data-summary-volume="total"]'),
        ).toContainText(locale === "ru" ? "800 кг" : /1[ ,]?760 lb/);
        await expect(
          dialog.locator("[data-summary-change] strong"),
        ).toContainText(locale === "ru" ? "+1 повт." : /\+1 rep\b/);
        const next = dialog.locator("[data-summary-next]");
        await expect(next).toContainText(
          locale === "ru" ? "B · Ноги" : "B · Legs",
        );
        await expect(next).not.toContainText(
          locale === "ru" ? "52,5 кг" : "115 lb",
        );
        await next.locator("[data-summary-plan]").click();
        await expect(page).toHaveURL(
          new RegExp("#plans/" + fixture.program.id + "(/engine)?$"),
        );
        await expect(page.locator("[data-plan-detail]")).toContainText(
          locale === "ru" ? "B · Ноги" : "B · Legs",
        );
      },
    );
  }

test("R03 · the period's total, body weight and one dumbbell stay separate, including after a lost response", async ({
  page,
}) => {
  const fixture = example("ru", "dark");
  const current = workout("active", "Силовая");
  current.data.entries[1]!.sets[0]!.done = true;
  current.data.entries[2]!.sets[0]!.done = true;
  current.data.entries[0]!.sets[1]!.skipped = true;
  const dialog = await finish(page, fixture, current, [], "lost");
  for (const [load, value] of [
    ["bodyweight", "15 повт."],
    ["total", "640 кг"],
    ["perDumbbell", "125 кг"],
  ] as const)
    await expect(
      dialog.locator('[data-summary-volume="' + load + '"] dd'),
    ).toHaveText(value);
  await expect(dialog.locator("[data-summary-volume]")).toHaveCount(3);
  await expect(
    dialog.locator('[data-summary-reason="noHistory"]'),
  ).toBeVisible();
  await expect(dialog.locator(".summary-stats dd")).toHaveText([
    "3",
    "7",
    "18:12",
  ]);
  await expect(dialog.locator("[data-summary-next]")).toHaveCount(0);
  await capture(page, "test-results/summary/mixed-dark-ru-360", {
    width: 360,
    height: 800,
  });
  await expect(
    dialog.locator("[data-summary-volume=perDumbbell] dt"),
  ).toHaveText("По одной гантели", { timeout: 900 });
  await dialog.getByRole("button", { name: workoutText.ru.closeEdit }).click();
  const row = page.locator(".history-row");
  await expect(row).toHaveCount(1);
  await expect(row).toBeFocused();
  await expect(row).toBeInViewport();
  await row.press("Enter");
  await dialog.locator("[data-open-summary]").click();
  await expect(dialog.locator("[data-summary]")).toHaveAttribute(
    "data-summary",
    current.id,
  );
  await page.keyboard.press("Escape");
  await expect(row).toBeFocused();
});
for (const state of ["unavailable", "stale", "finished"] as const) {
  test(
    "R03 · keep the recorded result without repurposing an earlier target · " +
      state,
    async ({ page }) => {
      const fixture = example("ru", "dark");
      const { current, history } = planned(fixture);
      if (state === "stale")
        fixture.program.next = {
          ...fixture.program.slots[0]!,
          status: "pending",
          sessionId: null,
        };
      if (state === "finished") fixture.program.next = null;
      const dialog = await finish(
        page,
        fixture,
        current,
        history,
        state === "unavailable" ? "unavailable" : "success",
      );
      await expect(
        dialog.locator("[data-summary-change] strong"),
      ).toContainText("+1");
      const language = summaryText.ru;
      await expect(dialog).toContainText(
        state === "stale"
          ? language.pending
          : state === "unavailable"
            ? language.missing
            : language.end,
      );
      await expect(
        dialog.locator(
          "[data-summary-next],[data-summary-calculate],[data-summary-proposal]",
        ),
      ).toHaveCount(0);
      if (state === "unavailable") {
        const { profile, program } = fixture;
        await page.route("**/api/v1/programs", (route) =>
          route.fulfill({ json: { userId: profile.id, programs: [program] } }),
        );
        await dialog.getByRole("button", { name: language.reload }).click();
        await expect(dialog.locator("[data-summary-next]")).toContainText(
          "B · Ноги",
        );
        await expect(
          dialog.locator("[data-summary-change] strong"),
        ).toContainText("+1");
      }
    },
  );
}
