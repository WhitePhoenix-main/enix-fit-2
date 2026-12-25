import { expect, test, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

test.use({
  trace: "off",
  screenshot: "off",
  video: "off",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
});

async function freshMember(page: Page) {
  await page.goto("/#register");
  const account = page.locator("[data-account]");
  await expect(account).toHaveAttribute("data-account", "register");
  await page
    .locator("form [name=email]")
    .fill(randomUUID() + "@example.invalid");
  await page.locator("form [name=password]").fill(randomUUID());
  await page.locator("form [type=submit]").click();
  await expect(account).toHaveAttribute("data-account", "setup");
  await page.locator("[name=displayName]").fill("Саша");
  await page.locator("form [type=submit]").click();
  await expect(account).toHaveAttribute("data-account", "home");
  await page.locator('nav [data-section="workout"]').tap();
  await page.getByRole("link", { name: "Открыть упражнения" }).tap();
  await expect(account).toHaveAttribute("data-account", "library");
  await expect(page.locator(".exercise-row")).toHaveCount(14);
}
async function logout(page: Page) {
  await page.locator('[data-section="profile"]').tap();
  await page.locator("[data-signout]").click();
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "login",
  );
}

test("X01–X03 · search, animation, private notes, equipment and two owners through the web origin", async ({
  page,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires local migrated API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  test.setTimeout(60_000);
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.name));
  await freshMember(page);
  const search = page.getByRole("searchbox");
  const list = page.locator(".exercise-row");
  const sheet = page.getByRole("dialog");
  const submit = sheet.locator("[type=submit]");
  const close = sheet.getByRole("button", { name: "Закрыть", exact: true });
  const note = sheet.locator("[name=note]");
  const barbell = list.filter({ hasText: "Жим штанги лёжа" });
  await search.fill("bench PRESS");
  await expect(list).toHaveCount(2);
  await page.locator(".lib-filters select").first().selectOption("chest");
  await page.locator(".lib-filters select").nth(1).selectOption("barbell");
  await expect(list).toHaveCount(1);
  await search.fill("тяга");
  await expect(page.getByText("Ничего не найдено")).toBeVisible();
  await page.getByRole("button", { name: "Сбросить фильтры" }).tap();
  await search.fill("Romanian deadlift");
  await expect(list).toHaveCount(2);
  await list.filter({ hasText: "Румынская тяга с гантелями" }).tap();
  await expect(sheet.locator("[data-motion=dumbbellRdl]")).toBeVisible();
  await expect(sheet).toContainText("Вес одной гантели");
  await sheet.locator(".exercise-alt").click();
  await expect(sheet.locator("[data-motion=romanianDeadlift]")).toBeVisible();
  await expect(sheet).toContainText("Общий вес снаряда");
  await close.click();
  await search.fill("штанги лежа");
  await barbell.tap();
  await expect(sheet).toContainText("Общий вес снаряда");
  await expect(sheet).toContainText("Частые ошибки");
  const diagram = sheet.locator("[data-motion=bench] svg").first();
  const diagramBefore = await diagram.evaluate((el) => el.innerHTML);
  await sheet.getByRole("button", { name: "Воспроизвести" }).click();
  await expect
    .poll(() =>
      diagram
        .evaluate((el) => el.innerHTML)
        .then((html) => html !== diagramBefore),
    )
    .toBe(true);
  await sheet.getByRole("button", { name: "Пауза" }).click();
  await note.fill("Стойка 7");
  await submit.click();
  await expect(sheet.getByRole("status")).toHaveText("Сохранено");
  await sheet.locator(".exercise-alt").click();
  await expect(sheet).toContainText("Вес одной гантели");
  await expect(note).toHaveValue("");
  await note.fill("Черновик");
  await sheet.locator(".exercise-alt").click();
  await expect(note).toHaveValue("Стойка 7");
  await sheet.locator(".exercise-alt").click();
  await expect(note).toHaveValue("Черновик");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await page.getByRole("button", { name: "Своё упражнение" }).tap();
  await sheet.locator("input[name=name]").fill("Моя тяга");
  await sheet.locator("[name=equipment]").selectOption("dumbbell");
  await sheet.locator("[name=muscle]").selectOption("back");
  await sheet.locator("[name=movement]").selectOption("pull");
  await sheet.locator("[name=load]").selectOption("perDumbbell");
  await sheet.locator("[name=instructions]").fill("Тестовая инструкция");
  await submit.tap();
  await expect(sheet).toHaveCount(0);
  await expect(list).toHaveCount(1);
  await expect(list).toContainText("Моя тяга");
  await page.getByRole("button", { name: "Мои залы" }).tap();
  await sheet.getByRole("button", { name: "Добавить зал" }).click();
  await sheet.locator("[name=name]").fill("Дом");
  const weights = sheet.locator("[name=weights]").first();
  await weights.fill("5 7,5 7.5");
  await submit.tap();
  await expect(sheet.getByRole("alert")).toBeVisible();
  await weights.fill("10 7,5 5");
  await submit.tap();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByText("Зал сохранён")).toBeVisible();
  await expect(barbell).toHaveCount(0);
  await expect(list.filter({ hasText: "Жим гантелей лёжа" })).toHaveCount(0);
  await expect(list.filter({ hasText: "Моя тяга" })).toHaveCount(1);
  await page.reload();
  await expect(list).toHaveCount(15);
  await page.getByRole("button", { name: "Мои залы" }).click();
  await sheet.locator(".gym-link").click();
  await expect(weights).toHaveValue("5 7.5 10");
  await sheet.getByRole("button", { name: "Добавить инвентарь" }).click();
  await sheet
    .locator(".gym-item")
    .nth(1)
    .locator("select")
    .first()
    .selectOption("bench");
  await submit.click();
  await expect(sheet).toHaveCount(0);
  await expect(list.filter({ hasText: "Жим гантелей лёжа" })).toHaveCount(1);
  await page.getByRole("button", { name: "Сбросить фильтры" }).click();
  await barbell.click();
  await expect(note).toHaveValue("Стойка 7");
  await close.click();
  await logout(page);
  await freshMember(page);
  await expect(page.locator(".lib-filters select")).toHaveCount(2);
  await search.fill("Моя тяга");
  await expect(list).toHaveCount(0);
  await search.fill("barbell");
  await barbell.click();
  await expect(note).toHaveValue("");
  await close.click();
  await logout(page);
  expect(errors).toEqual([]);
});
