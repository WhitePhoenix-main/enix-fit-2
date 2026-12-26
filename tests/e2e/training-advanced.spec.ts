import { expect, test, type Page } from "@playwright/test";
import type { TrainingLog, WorkoutSegment } from "@enix/api-client";

test.use({
  trace: "off",
  screenshot: "off",
  video: "off",
  viewport: { width: 1440, height: 1080 },
});

async function startWorkout(page: Page) {
  await page.goto("/#register");
  const account = page.locator("[data-account]");
  await expect(account).toHaveAttribute("data-account", "register");
  // Keep the synthetic credentials inside the page, including on failure.
  await page
    .locator("form [name=email]")
    .evaluate((input: HTMLInputElement) => {
      input.value = crypto.randomUUID() + "@example.invalid";
    });
  await page
    .locator("form [name=password]")
    .evaluate((input: HTMLInputElement) => {
      input.value = crypto.randomUUID();
    });
  await page.locator("form [type=submit]").click();
  await expect(account).toHaveAttribute("data-account", "setup");
  await page.locator("[name=displayName]").fill("Саша");
  await page.locator("form [type=submit]").click();
  await expect(account).toHaveAttribute("data-account", "home");
  await page.locator('[data-section="workout"]').click();
  await expect(account).toHaveAttribute("data-account", "workout");
  await page.locator(".training-screen [data-start]").click();
  await expect(page.locator("[data-session]")).toHaveAttribute(
    "data-session",
    "active",
  );
}

function log(page: Page): Promise<TrainingLog> {
  return page.evaluate(async () => {
    const response = await fetch("/api/v1/training", {
      cache: "no-store",
      mode: "same-origin",
    });
    if (!response.ok) throw new Error("Training GET " + response.status);
    return response.json();
  });
}

test("T07 · group exercises and persist advanced sets, pauses and a draft", async ({
  page,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires local migrated API");
  expect(
    ["http://127.0.0.1:3000", "http://localhost:3000"].includes(
      new URL(baseURL!).origin,
    ),
  ).toBe(true);
  test.setTimeout(90_000);
  await startWorkout(page);
  const sheet = page.getByRole("dialog");
  const button = (name: string) =>
    sheet.getByRole("button", { name, exact: true });
  const field = (name: string) => sheet.locator(`[name="${name}"]`);
  const rows = page.locator(".working-set");
  const exercises = page.locator(".exercise-order button");
  const saved = async () => {
    await expect(sheet).toHaveCount(0);
    await expect(page.locator('.record-status [role="status"]')).toHaveText(
      "Синхронизировано",
    );
  };
  const names = [
    "Сгибание рук с гантелями стоя",
    "Жим штанги лёжа",
    "Гоблет-приседания с гантелью",
  ];
  for (const [i, name] of names.entries()) {
    await page.locator("[data-add-exercise]").click();
    await sheet.getByRole("searchbox").fill(name);
    await sheet.locator(".exercise-row").filter({ hasText: name }).click();
    await expect(page.locator(".exercise-name h2")).toHaveText(name);
    await page
      .getByRole("button", { name: "Настроить упражнение", exact: true })
      .click();
    await field("group").selectOption("1");
    await button("Сохранить").click();
    await saved();
    await expect(page.locator(".weight-rule")).toContainText(
      ["Группа 1", "Суперсет 1", "Гигантский сет 1"][i]!,
    );
    if (i === 1)
      expect(
        (await log(page)).active?.data.entries.map((e) => e.group),
      ).toEqual([1, 1]);
  }

  async function showOptions() {
    const more = sheet.locator("[data-editor-more]");
    await expect(more).toHaveAccessibleName("Дополнительно");
    if ((await more.getAttribute("aria-expanded")) === "false")
      await more.click();
    await expect(more).toHaveAttribute("aria-expanded", "true");
    await expect(field("structure")).toBeVisible();
  }
  async function edit(i: number) {
    if (i === 1) await page.locator("[data-add-set]").click();
    await rows.nth(i).locator(".edit-line").click();
    await expect(sheet).toHaveAccessibleName("Подход " + (i + 1));
    await showOptions();
  }
  async function submit(draft = false) {
    await button(draft ? "Черновик" : "Выполнено").click();
    await saved();
  }
  await exercises.nth(0).click();
  await edit(0);
  await field("weight").fill("12,5");
  await field("reps").fill("8");
  await button("Top set").click();
  await button("Левая").click();
  await field("amrap").check();
  await field("rir").fill("1,2");
  await field("rpe").fill("11");
  const before = (await log(page)).active;
  await button("Выполнено").click();
  for (const metric of ["rir", "rpe"])
    await expect(field(metric)).toHaveAttribute("aria-invalid", "true");
  const invalid = (await log(page)).active;
  expect(invalid?.revision).toBe(before?.revision);
  expect(invalid?.data.entries[0]?.sets[0]?.done).toBe(false);
  await field("rir").fill("1,5");
  await field("rpe").fill("8.5");
  await button("Дополнительно").click();
  await expect(field("rpe")).toBeHidden();
  await submit();
  await edit(1);
  await field("weight").fill("10");
  await field("reps").fill("12");
  await button("Back-off").click();
  await field("amrap").uncheck();
  await submit();

  async function compound(
    index: number,
    structure: "drop" | "restPause" | "myo",
    segments: WorkoutSegment[],
  ) {
    await edit(index);
    await field("structure").selectOption(structure);
    for (const [i, segment] of segments.entries()) {
      if (i >= 2) {
        await button("Добавить часть").click();
        await expect(field(`segments.${i}.weight`)).toBeFocused();
      }
      for (const [key, value] of Object.entries(segment)) {
        await field(`segments.${i}.${key}`).fill(String(value));
      }
    }
    await submit();
    return {
      done: true,
      structure,
      segments,
      weight: null,
      reps: null,
      durationSeconds: null,
      distanceMeters: null,
    };
  }
  await exercises.nth(1).click();
  const drop = await compound(0, "drop", [
    { weight: 45, reps: 8, pauseSeconds: 0 },
    { weight: 35, reps: 6, pauseSeconds: 10 },
  ]);
  const restPause = await compound(1, "restPause", [
    { weight: 40, reps: 6, pauseSeconds: 0 },
    { weight: 40, reps: 3, pauseSeconds: 20 },
  ]);
  await exercises.nth(2).click();
  const myo = await compound(0, "myo", [
    { weight: 15, reps: 12, pauseSeconds: 0 },
    { weight: 15, reps: 4, pauseSeconds: 15 },
    { weight: 15, reps: 3, pauseSeconds: 18 },
  ]);
  await edit(1);
  await field("structure").selectOption("regular");
  await field("weight").fill("12");
  await field("reps").fill("");
  await field("notes").fill("Следующий подход");
  await submit(true);

  const active = (await log(page)).active;
  expect(active?.data.entries).toMatchObject([
    {
      group: 1,
      sets: [
        {
          done: true,
          role: "top",
          side: "left",
          amrap: true,
          weight: 12.5,
          reps: 8,
          rir: 1.5,
          rpe: 8.5,
        },
        { done: true, role: "backoff", amrap: false, weight: 10, reps: 12 },
      ],
    },
    { group: 1, sets: [drop, restPause] },
    {
      group: 1,
      sets: [
        myo,
        {
          done: false,
          structure: "regular",
          segments: [],
          weight: 12,
          reps: null,
          notes: "Следующий подход",
        },
      ],
    },
  ]);
  await page.reload();
  await saved();
  await expect(page.locator(".record-status")).toContainText(
    "Выполнено · 5 / 6",
  );
  await expect(exercises.locator("small")).toHaveText([
    "Группа 1",
    "Группа 1",
    "Группа 1",
  ]);
  for (const [i, name] of names.entries()) {
    await exercises.nth(i).click();
    await expect(page.locator(".exercise-name h2")).toHaveText(name);
    await expect(page.locator(".weight-rule")).toContainText(
      "Гигантский сет 1",
    );
    await expect(rows.nth(0)).toHaveAttribute("data-done", "true");
    await expect(rows.nth(1)).toHaveAttribute("data-done", String(i !== 2));
    if (i === 0) {
      await expect(rows.nth(0)).toContainText("Топ · AMRAP · Левая");
      await expect(rows.nth(1)).toContainText("Снижение");
    } else if (i === 1) {
      await expect(rows.nth(0)).toContainText("Дроп-сет");
      await expect(rows.nth(1)).toContainText("Отдых-пауза");
    } else {
      await expect(rows.nth(0)).toContainText("Мио-повторы");
      await rows.nth(0).locator(".edit-line").click();
      await showOptions();
      await expect(field("segments.2.pauseSeconds")).toHaveValue("18");
      await button("Закрыть").click();
      await rows.nth(1).locator(".edit-line").click();
      await showOptions();
      await expect(field("notes")).toHaveValue("Следующий подход");
      await button("Закрыть").click();
    }
  }
  await page.locator("[data-finish]").click();
  await sheet.locator("[data-confirm]").click();
  await expect(sheet).toHaveAccessibleName("Тренировка завершена");
  await expect(sheet).toContainText("Выполнено · 5");
  await expect(sheet).toContainText("Пропущено · 1");
  await button("К истории").click();
  const finished = await log(page);
  expect(finished.active).toBeNull();
  expect(finished.history).toHaveLength(1);
  expect(finished.history[0]?.status).toBe("completed");
  expect(finished.history[0]?.data.entries).toEqual(active?.data.entries);
  await page.locator('[data-section="profile"]').click();
  await page.locator("[data-signout]").click();
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "login",
  );
});
