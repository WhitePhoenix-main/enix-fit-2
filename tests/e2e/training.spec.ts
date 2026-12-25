import { expect, test, type Page, type Locator } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { TrainingLog, WorkoutSession } from "@enix/api-client";
test.use({
  trace: "off",
  screenshot: "off",
  video: "off",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  serviceWorkers: "block",
});
const operation = "**/api/v1/training/operations";
async function saved(page: Page, control: Locator): Promise<WorkoutSession> {
  const reply = page.waitForResponse(operation);
  await control.click();
  const response = await reply;
  expect(response.status()).toBe(200);
  await expect(
    page.locator(".record-status").filter({ hasText: "Сохраняем" }),
  ).toHaveCount(0);
  return response.json();
}
async function account(page: Page) {
  await page.goto("/#register");
  await page.locator("[name=email]").fill(randomUUID() + "@example.invalid");
  await page.locator("[name=password]").fill(randomUUID());
  await page.locator('form [type="submit"]').click();
  await page.locator("[name=displayName]").fill("Саша");
  await page.locator('[name="timeZone"]').selectOption("Asia/Irkutsk");
  await page.locator('form [type="submit"]').click();
  await page.locator('nav [data-section="workout"]').tap();
  await saved(page, page.locator("[data-start]"));
  await expect(page.locator("[data-session]")).toHaveAttribute(
    "data-session",
    "active",
  );
}
async function read(page: Page): Promise<TrainingLog> {
  const response = await page.request.get("/api/v1/training");
  expect(response.status()).toBe(200);
  return response.json();
}
test.beforeEach(({ baseURL }) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires local migrated API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
});
test("T01–T05 · save, restore, pause, complete once, revise and repeat", async ({
  page,
}) => {
  test.setTimeout(80000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.name));
  const dialog = page.getByRole("dialog");
  const button = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const choice = (name: string) =>
    dialog.locator(".exercise-row").filter({ hasText: name });
  const add = async (name: string) => {
    await page.locator("[data-add-exercise]").tap();
    await saved(page, choice(name));
    await expect(page.locator(".exercise-name h2")).toHaveText(name);
  };
  const rows = page.locator(".working-set");
  const name = "Жим штанги лёжа";
  await account(page);
  await add("Отжимания от пола");
  await add(name);
  await button("Настроить упражнение").click();
  await saved(page, button("Выше"));
  await expect(page.locator(".exercise-order button").first()).toContainText(
    name,
  );
  await rows.first().locator(".check-line").tap();
  await dialog.locator("[name=weight]").fill("72,5");
  await dialog.locator("[name=reps]").fill("0");
  await dialog.locator("[type=submit]").tap();
  await expect(dialog.locator("[aria-invalid=true]").first()).toBeVisible();
  await dialog.locator("[name=reps]").fill("8");
  await dialog.locator("[name=rir]").fill("0");
  const logged = await saved(page, dialog.locator("[type=submit]"));
  await expect(rows.first()).toHaveAttribute("data-done", "true");
  await expect(page.locator("[data-rest]")).toBeVisible();
  const extended = await saved(page, button("+15 с · Добавить 15 секунд"));
  const addedSeconds =
    (Date.parse(extended.data.restUntil ?? "") -
      Date.parse(logged.data.restUntil ?? "")) /
    1000;
  expect(addedSeconds).toBeCloseTo(15, 0);
  await saved(page, page.locator("[data-pause]"));
  await expect(page.locator("[data-session]")).toHaveAttribute(
    "data-session",
    "paused",
  );
  const atPause = await page.locator("[data-rest]").textContent();
  const elapsed = await page.locator("[data-elapsed]").textContent();
  await page.reload();
  await expect(page.locator("[data-session]")).toHaveAttribute(
    "data-session",
    "paused",
  );
  await expect(page.locator("[data-rest]")).toHaveText(atPause!);
  await expect(page.locator("[data-elapsed]")).toHaveText(elapsed!);
  await expect(page.locator("[data-add-set]")).toBeDisabled();
  await saved(page, page.locator("[data-pause]"));
  await saved(page, button("Пропустить"));
  await expect(page.locator("[data-rest]")).toHaveCount(0);
  // A reload selects the first exercise with pending sets. Return to the
  // completed bench press before adding another set at the same weight.
  await expect(page.locator(".exercise-name h2")).toHaveText(
    "Отжимания от пола",
  );
  await button("Предыдущее упражнение").tap();
  await expect(page.locator(".exercise-name h2")).toHaveText(name);
  await saved(page, page.locator("[data-add-set]"));
  await expect(rows.nth(1).locator("strong")).toHaveText("72,5 кг × 8");
  const commands: number[] = [];
  page.on("request", (r) => {
    if (r.url().endsWith("/training/operations")) commands.push(1);
  });
  const quick = rows.nth(1).locator(".check-line");
  const reply = page.waitForResponse(operation);
  await quick.evaluate((x: HTMLButtonElement) => {
    x.click();
    x.click();
  });
  expect((await reply).status()).toBe(200);
  await expect(rows.nth(1)).toHaveAttribute("data-done", "true");
  expect(commands).toHaveLength(1);
  if (await dialog.isVisible()) await page.keyboard.press("Escape");
  await quick.click();
  await saved(page, dialog.locator("[data-confirm]"));
  await expect(rows.nth(1)).toHaveAttribute("data-done", "false");

  const second = rows.nth(1);
  const edit = second.locator(".edit-line");
  const more = dialog.locator("[data-editor-more]");
  await edit.press("Enter");
  await dialog.locator("[name=weight]").fill("52,5");
  await dialog.locator("[name=reps]").fill("6");
  await more.click();
  await dialog.locator("[name=notes]").fill("Сохранить для следующего подхода");
  await more.click();
  await expect(dialog.locator("[name=notes]")).toBeHidden();
  await saved(page, dialog.locator("[data-skip-set]"));
  await expect(second).toHaveAttribute("data-state", "skipped");
  await expect(edit).toBeFocused();
  await expect(page.locator("[data-rest]")).toHaveCount(0);
  const skipped = (await read(page)).active?.data.entries[0]?.sets[1];
  expect(skipped).toMatchObject({
    done: false,
    skipped: true,
    weight: 52.5,
    reps: 6,
    notes: "Сохранить для следующего подхода",
  });
  await page.reload();
  await expect(page.locator(".exercise-name h2")).toHaveText(
    "Отжимания от пола",
  );
  await page.locator(".exercise-order button").first().click();
  await expect(second).toHaveAttribute("data-state", "skipped");
  await saved(page, quick);
  await expect(second).toHaveAttribute("data-state", "current");
  await expect(page.locator("[data-rest]")).toHaveCount(0);
  await edit.press("Enter");
  await expect(dialog.locator("[name=weight]")).toHaveValue("52,5");
  await dialog.locator("[name=weight]").fill("52.5");
  await dialog.locator("[name=reps]").fill("7");
  await saved(page, button("Черновик"));
  await expect(edit).toBeFocused();
  const draft = (await read(page)).active?.data.entries[0]?.sets[1];
  expect(draft).toMatchObject({
    done: false,
    weight: 52.5,
    reps: 7,
    notes: "Сохранить для следующего подхода",
  });
  expect(draft?.skipped ?? null).toBeNull();

  await page.locator(".exercise-order button").nth(1).click();
  await rows.first().locator(".edit-line").click();
  await expect(dialog.locator("[name=weight]")).toHaveCount(0);
  await expect(more).toHaveAttribute("aria-expanded", "false");
  await expect(dialog.locator("[name=durationSeconds]")).toBeHidden();
  await more.click();
  await expect(more).toHaveAttribute("aria-expanded", "true");
  await dialog.locator("[name=durationSeconds]").fill("32");
  await dialog.locator("[name=distanceMeters]").fill("12,5");
  await dialog.locator("[name=notes]").fill("Проверка точности");
  await more.click();
  await expect(dialog.locator("[name=notes]")).toBeHidden();
  await saved(page, dialog.locator("[type=submit]"));
  const measured = (await read(page)).active?.data.entries[1]?.sets[0];
  expect(measured).toMatchObject({
    durationSeconds: 32,
    distanceMeters: 12.5,
    notes: "Проверка точности",
    done: true,
  });
  await rows.first().locator(".edit-line").press("Enter");
  await expect(dialog.locator("[name=durationSeconds]")).toHaveValue("32");
  await expect(dialog.locator("[name=distanceMeters]")).toHaveValue("12,5");
  await expect(dialog.locator("[data-skip-set]")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await expect(rows.first().locator(".edit-line")).toBeFocused();
  await button("Настроить упражнение").click();
  await button("Заменить").click();
  await choice("Приседания без отягощения").click();
  await saved(page, dialog.locator("[data-confirm]"));
  await expect(page.locator(".exercise-name h2")).toHaveText(
    "Приседания без отягощения",
  );
  await expect(rows.first()).toHaveAttribute("data-done", "false");
  await expect(rows.first()).not.toContainText("12,5");
  await button("Настроить упражнение").click();
  await button("Убрать").click();
  await saved(page, dialog.locator("[data-confirm]"));
  await expect(page.locator(".exercise-order button")).toHaveCount(1);
  const original = (await read(page)).active!;
  expect(original.data.entries[0]!.sets[0]).toMatchObject({
    weight: 72.5,
    reps: 8,
    rir: 0,
    done: true,
  });
  await page.locator("[data-finish]").click();
  const finishing = page.waitForResponse(operation);
  await dialog.locator("[data-confirm]").evaluate((el: HTMLButtonElement) => {
    el.click();
    el.click();
  });
  expect((await finishing).status()).toBe(200);
  await expect(dialog).toContainText("Пропущено · 1");
  await button("К истории").click();
  await expect(page.locator(".history-row")).toHaveCount(1);
  await page.locator(".history-row").click();
  await expect(page.locator(".history-set[data-done=true]")).toHaveCount(1);
  await button("Исправить").click();
  await rows.first().locator(".edit-line").click();
  await dialog.locator("[name=reps]").fill("9");
  await saved(page, dialog.locator("[type=submit]"));
  await button("К истории").click();
  await page.reload();
  await page.locator(".history-row").click();
  await saved(page, button("Повторить"));
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toHaveAttribute("data-done", "false");
  await expect(rows.first()).toContainText("× 9");
  const log = await read(page);
  expect(log.history).toHaveLength(1);
  expect(log.active?.repeatedFrom).toBe(original.id);
  expect(log.active?.id).not.toBe(original.id);
  expect(log.active?.data.entries[0]?.sets.every((s) => !s.done)).toBe(true);
  await button("Отменить тренировку").click();
  await saved(page, dialog.locator("[data-confirm]"));
  await expect(page.locator(".history-row")).toHaveCount(1);
  await page.locator('[data-section="home"]').click();
  await expect(page.locator(".last-workout")).toContainText(
    "Свободная тренировка",
  );
  await page.locator('[data-section="profile"]').tap();
  await page.locator("[data-signout]").click();
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "login",
  );
  expect(errors).toEqual([]);
});

test("T02 · lost response reuses the operation and stale tab cannot overwrite it", async ({
  page,
  context,
}) => {
  test.setTimeout(45000);
  await account(page);
  const another = await context.newPage();
  await another.goto("/#workout");
  await expect(another.locator("[data-session]")).toBeVisible();
  let lost = true;
  const ids: string[] = [];
  await page.route(operation, async (route) => {
    const body = route.request().postDataJSON();
    ids.push(body.operationId);
    if (!lost) return route.continue();
    const response = await route.fetch();
    expect(response.status()).toBe(200);
    lost = false;
    await route.abort("failed");
  });
  await page.locator("[data-add-exercise]").click();
  await page.locator(".picker-list .exercise-row").first().click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Сохранение не подтверждено",
  );
  await page.getByRole("button", { name: "Повторить отправку" }).click();
  await expect(page.locator(".working-set")).toHaveCount(1);
  expect(ids).toHaveLength(2);
  expect(ids[0] === ids[1]).toBe(true);
  const active = (await read(page)).active!;
  expect(active.revision).toBe(2);
  expect(active.data.entries).toHaveLength(1);
  await another.locator("[data-pause]").click();
  await expect(another.getByRole("main").getByRole("alert")).toContainText(
    "Данные изменились",
  );
  await another.getByRole("button", { name: "Загрузить с сервера" }).click();
  await expect(another.locator(".working-set")).toHaveCount(1);
  await expect(another.locator("[data-session]")).toHaveAttribute(
    "data-session",
    "active",
  );
  await another.close();
  await page.locator(".work-discard").click();
  await saved(page, page.locator("[data-confirm]"));
  await expect(page.locator("[data-start]")).toBeVisible();
  await page.locator('[data-section="profile"]').click();
  await page.locator("[data-signout]").click();
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "login",
  );
});
