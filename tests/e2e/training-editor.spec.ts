import { expect, test, type Locator, type Page } from "@playwright/test";
import type { WorkoutSession } from "@enix/api-client";
import { planSnapshot } from "../../apps/web/app/programs/schedule";
import { workoutText } from "../../packages/i18n/training";
import { example } from "../fixtures/engine";
import { capture } from "./capture";
import { endpoint, prepare, profile, workout } from "./training-fixture";

test.use({ serviceWorkers: "block", reducedMotion: "reduce" });

const phone = { width: 390, height: 844 };
const desktop = { width: 1440, height: 900 };

async function openWorkout(
  page: Page,
  active: WorkoutSession = workout("active", "Жим лёжа"),
  locale: "ru" | "en" = "ru",
) {
  const previous = workout("completed", "Жим лёжа", "2026-12-10T07:45:00Z");
  await prepare(page, { ...profile, locale }, phone);
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: { userId: profile.id, history: [previous], active },
    }),
  );
  await page.goto("/#workout");
  const rows = page.locator(".working-set");
  await expect(rows).toHaveCount(4);
  const dialog = page.getByRole("dialog");
  const more = dialog.locator("[data-editor-more]");
  const edit = (index: number) => rows.nth(index).locator(".edit-line");
  return { rows, edit, dialog, more };
}

async function expectReachable(input: Locator) {
  await expect(input).toBeFocused();
  await expect(input).toBeInViewport({ ratio: 0.95 });
  await expect
    .poll(() =>
      input.evaluate((el) => {
        const { left, top, width, height } = el.getBoundingClientRect();
        return (
          document.elementFromPoint(left + width / 2, top + height / 2) === el
        );
      }),
    )
    .toBe(true);
}

test("R02 · bench press keeps the first set editor compact and offers explicit skip", async ({
  page,
}) => {
  const { edit, dialog, more } = await openWorkout(page);
  await edit(1).press("Enter");
  await expect(dialog).toHaveAccessibleName("Подход 2");
  await expect(dialog.getByRole("button", { name: "Рабочий" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await expect(dialog.locator("[name=weight]")).toHaveValue("80");
  await expect(dialog.locator("[name=weight]")).toHaveAccessibleName(
    "Общий вес, кг",
  );
  await expect(dialog.locator("[name=reps]")).toHaveValue("8");
  await expect(dialog.locator("[name=rir]")).toBeVisible();
  const secondary = [
    "rpe",
    "durationSeconds",
    "distanceMeters",
    "notes",
    "structure",
  ];
  for (const name of secondary)
    await expect(dialog.locator('[name="' + name + '"]')).toBeHidden();
  await expect(dialog.locator("[data-skip-set]")).toHaveAccessibleName(
    "Пропустить подход",
  );
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await more.press("Space");
  await expect(more).toHaveAttribute("aria-expanded", "true");
  for (const name of secondary)
    await expect(dialog.locator('[name="' + name + '"]')).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(edit(1)).toBeFocused();
  await edit(0).press("Enter");
  await expect(dialog).toHaveAccessibleName("Подход 1");
  await expect(dialog.locator("[data-skip-set]")).toHaveCount(0);
});

test("R02 · decimal keyboard, reduced viewport, hidden validation and focus return", async ({
  page,
}) => {
  const { edit, dialog, more } = await openWorkout(page);
  await edit(1).press("Enter");
  const weight = dialog.locator("[name=weight]");
  const reps = dialog.locator("[name=reps]");
  await expect(weight).toHaveAttribute("inputmode", "decimal");
  await expect(reps).toHaveAttribute("inputmode", "numeric");
  await weight.focus();
  // Model the available height when the on-screen keyboard opens.
  await page.setViewportSize({ width: phone.width, height: 456 });
  await expectReachable(weight);
  for (const raw of ["52,5", "52.5"]) {
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.type(raw);
    await expect(weight).toHaveValue(raw);
    await page.keyboard.press("Tab");
    await expectReachable(reps);
    await page.keyboard.press("Shift+Tab");
    await expectReachable(weight);
  }
  await more.press("Enter");
  const rpe = dialog.locator("[name=rpe]");
  const notes = dialog.locator("[name=notes]");
  await notes.fill("Пауза в нижней точке");
  await rpe.fill("11");
  for (const action of ["[data-skip-set]", '[type="submit"]']) {
    await more.press("Enter");
    await expect(rpe).toBeHidden();
    await dialog.locator(action).press("Enter");
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await expect(rpe).toHaveAttribute("aria-invalid", "true");
    await expectReachable(rpe);
    await expect(notes).toHaveValue("Пауза в нижней точке");
  }
  await page.setViewportSize(phone);
  await page.keyboard.press("Escape");
  await expect(edit(1)).toBeFocused();
  await edit(1).press("Enter");
  await expect(weight).toHaveValue("80");
});

test("R02 · keyboard overlay keeps the focused note and save action in the visual viewport", async ({
  page,
}) => {
  const { edit, dialog, more } = await openWorkout(page);
  await edit(1).press("Enter");
  await more.press("Space");
  const notes = dialog.locator("[name=notes]");
  await notes.fill("Рабочий подход");
  // Some mobile browsers resize only the visual viewport. Keep CSS layout at 390 × 844.
  for (const [height, offsetTop] of [
    [420, 0],
    [385, 38],
    [844, 0],
  ] as const) {
    await page.evaluate(
      ({ height, offsetTop }) => {
        const viewport = window.visualViewport!;
        Object.defineProperties(viewport, {
          height: { configurable: true, value: height },
          offsetTop: { configurable: true, value: offsetTop },
        });
        viewport.dispatchEvent(new Event("resize"));
        viewport.dispatchEvent(new Event("scroll"));
      },
      { height, offsetTop },
    );
    await expectReachable(notes);
    for (const element of [notes, dialog.locator('[type="submit"]')]) {
      const bounds = await element.boundingBox();
      expect(bounds!.y).toBeGreaterThanOrEqual(offsetTop - 1);
      expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(
        offsetTop + height + 1,
      );
    }
    expect(await page.evaluate(() => innerHeight)).toBe(phone.height);
    await expect(notes).toHaveValue("Рабочий подход");
  }
  await page.keyboard.press("Escape");
  await expect(edit(1)).toBeFocused();
});

test("R02 · four set states keep previous results aligned and skip separate from completion", async ({
  page,
}) => {
  const active = workout("active", "Верх тела A");
  active.data.entries[0]!.sets[1]!.skipped = true;
  const { rows, edit, dialog } = await openWorkout(page, active);
  const states = ["done", "skipped", "current", "future"] as const;
  for (const [index, state] of states.entries()) {
    const row = rows.nth(index);
    await expect(row).toHaveAttribute("data-state", state);
    await expect(edit(index)).toHaveAccessibleName(
      new RegExp(workoutText.ru[state]),
    );
    await expect(edit(index).locator("[data-previous]")).toHaveText(
      "77,5 кг × 8",
    );
    await expect(edit(index).locator("strong")).toHaveText("80 кг × 8");
  }
  await expect(edit(2)).toHaveAttribute("aria-current", "step");
  await expect(rows.nth(1).locator(".check-line")).toHaveAccessibleName(
    workoutText.ru.restoreSet + " 2",
  );
  await expect(rows.nth(1)).toHaveAttribute("data-done", "false");
  await expect(page.locator(".record-status")).toContainText("1 / 10");
  for (const size of [phone, desktop]) {
    await page.setViewportSize(size);
    await capture(
      page,
      "test-results/training/states-dark-ru-" + size.width,
      size,
    );
  }
  await page.setViewportSize(phone);
  const previous = page.getByRole("button", {
    name: workoutText.ru.previousExercise,
    exact: true,
  });
  const next = page.getByRole("button", {
    name: workoutText.ru.nextExercise,
    exact: true,
  });
  await expect(previous).toBeDisabled();
  await next.press("Enter");
  await expect(page.locator(".exercise-order button").nth(1)).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await previous.press("Enter");
  await expect(rows.nth(1)).toHaveAttribute("data-state", "skipped");
  await expect(edit(2)).toHaveAttribute("aria-current", "step");
  await edit(1).press("Enter");
  await expect(dialog).toHaveAccessibleName("Подход 2");
  await expect(dialog.locator("[data-skip-set]")).toHaveCount(0);
});

test("R02 · choose effort scale from the recorded result or plan without inserting a target as fact", async ({
  page,
}) => {
  const active = workout("active", "Upper body");
  const bench = active.data.entries[0]!;
  bench.sets[1]!.rpe = 8.5;
  const { program } = example("en");
  active.plan = planSnapshot(program, program.next!);
  const item = active.plan.day.items[0]!;
  item.id = bench.id;
  item.exerciseId = bench.exerciseId;
  item.sets = bench.sets.map(({ id }, index) => ({
    id,
    kind: "work",
    weight: 80,
    repsMin: 6,
    repsMax: 8,
    rir: index === 3 ? 2 : null,
    rpe: index >= 2 ? 8 : null,
  }));
  const { edit, dialog, more } = await openWorkout(page, active, "en");
  const rir = dialog.locator("[name=rir]");
  const rpe = dialog.locator("[name=rpe]");
  await edit(1).press("Enter");
  await expect(rpe).toBeVisible();
  await expect(rpe).toHaveValue("8.5");
  await expect(rir).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(edit(1)).toBeFocused();
  await edit(2).press("Enter");
  await expect(rpe).toBeVisible();
  await expect(rpe).toHaveValue("");
  await expect(rir).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(edit(2)).toBeFocused();
  await edit(3).press("Enter");
  await expect(rir).toBeVisible();
  await expect(rir).toHaveValue("");
  await expect(rpe).toBeHidden();
  await more.press("Space");
  await expect(rpe).toBeVisible();
  await expect(rpe).toHaveValue("");
});
