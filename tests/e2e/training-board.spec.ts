import { expect, test } from "@playwright/test";
import { example } from "../fixtures/engine";
import { plannedData } from "../../apps/web/app/programs/model";
import { planSnapshot } from "../../apps/web/app/programs/schedule";
import { workout, prepare, endpoint } from "./training-fixture";
import { capture } from "./capture";

test.use({ serviceWorkers: "block", reducedMotion: "reduce" });

const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
for (const locale of ["ru", "en"] as const)
  for (const theme of ["dark", "light"] as const) {
    test(
      "R02 · planned goal, previous and current set in the first viewport · " +
        locale +
        " · " +
        theme,
      async ({ page }) => {
        const { profile, program, card, item } = example(locale, theme);
        const plan = planSnapshot(program, program.next!);
        const target = {
          cardId: card.id,
          itemId: item.id,
          ruleVersion: "ENIX-PROG-02",
          weight: card.result.proposedWeight!,
          reps: card.result.proposedReps,
        };
        const active = workout("active", plan.day.name);
        const prior = workout(
          "completed",
          plan.day.name,
          "2026-12-10T07:45:00Z",
        );
        for (const entry of [active, prior]) {
          entry.plan =
            entry === active
              ? { ...plan, adjustments: [target] }
              : {
                  ...plan,
                  reference: { ...plan.reference, slotId: crypto.randomUUID() },
                };
          entry.unit = profile.unit;
          entry.data = {
            ...plannedData(entry.plan, entry.plan.adjustments ?? []),
            restUntil: entry.data.restUntil,
          };
          entry.snapshots = [{ ...entry.snapshots[0]!, entryId: item.id }];
          for (const [index, set] of entry.data.entries[0]!.sets.entries()) {
            set.done = entry === prior || index === 0;
            if (entry === prior) set.reps = 8;
          }
        }
        await prepare(page, profile);
        await page.route(endpoint, (route) =>
          route.fulfill({
            json: { userId: profile.id, history: [prior], active },
          }),
        );
        await page.goto("/#workout");
        await expect(
          page.locator("[data-targets] [data-applied-goal]"),
        ).toContainText(locale === "ru" ? "52,5 кг" : "115 lb");
        const row = page.locator('.working-set[data-next="true"]');
        await expect(row.locator("[data-previous]")).toHaveText(
          locale === "ru" ? "50 кг × 8" : "110 lb × 8",
        );
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          await page.evaluate(() => window.scrollTo(0, 0));
          await capture(
            page,
            "test-results/training/planned-" +
              theme +
              "-" +
              locale +
              "-" +
              width,
            { width, height },
          );
          expect
            .soft(
              await row.locator(".check-line").evaluate((el) => {
                const { left, top, width, height } = el.getBoundingClientRect();
                return (
                  width >= 44 &&
                  height >= 44 &&
                  [4, height / 2, height - 4].every((y) =>
                    el.contains(
                      document.elementFromPoint(left + width / 2, top + y),
                    ),
                  )
                );
              }),
              "active control at " + width,
            )
            .toBe(true);
        }
        active.snapshots[0]![locale] =
          (locale === "ru"
            ? "Жим гантелей в тренажёре "
            : "Seated press in the gym ") + "A".repeat(72);
        active.data.title = "B".repeat(99);
        await page.reload();
        await expect(row).toBeVisible();
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          await row.locator(".check-line").focus();
          expect
            .soft(
              await page.evaluate(async () => {
                await document.fonts.ready;
                return (
                  document.documentElement.scrollWidth <= innerWidth &&
                  ![
                    ...document.querySelectorAll(
                      "main h1, .exercise-name, .exercise-name h2, .exercise-order, .working-set",
                    ),
                  ].some((el) => el.clientWidth + 1 < el.scrollWidth)
                );
              }),
              "long title and movement at " + width,
            )
            .toBe(true);
        }
      },
    );
  }
