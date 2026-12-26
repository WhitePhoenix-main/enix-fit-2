import { expect, test, type Page, type BrowserContext } from "@playwright/test";
import { capture } from "./capture";
import { randomUUID } from "node:crypto";
import type { TrainingLog } from "@enix/api-client";
test.use({
  serviceWorkers: "allow",
  trace: "off",
  screenshot: "off",
  video: "off",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  actionTimeout: 12000,
});
test.describe.configure({ timeout: 75000 });
test.beforeEach(async ({ context }) => {
  // Capture the route family only, never actor IDs, credentials or command bodies.
  context.on("response", (response) => {
    if (response.status() === 429)
      console.warn(
        "HTTP 429 on",
        new URL(response.url()).pathname.split("/")[3],
      );
  });
});
const operation = "**/api/v1/training/operations";
const user = () => ({
  email: randomUUID() + "@example.invalid",
  password: randomUUID(),
  phrase: randomUUID(),
});
type User = ReturnType<typeof user>;
const section = (page: Page, id: string) =>
  page.locator('nav [data-section="' + id + '"]').click();
const input = (page: Page, name: string) =>
  page.locator('[name="' + name + '"]');
const submit = (page: Page) => page.locator('form [type="submit"]').click();
const sync = (page: Page) => page.locator("[data-sync]");
const synced = async (page: Page) => {
  await expect(sync(page)).toHaveAttribute("data-sync", "ready", {
    timeout: 15000,
  });
  await expect(sync(page)).toHaveAttribute("data-pending", "0");
};
async function read(page: Page): Promise<TrainingLog> {
  const response = await page.request.get("/api/v1/training");
  expect(response.status()).toBe(200);
  return response.json();
}
async function auth(page: Page, person: User, create = false) {
  await page.goto(create ? "/#register" : "/#login");
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    create ? "register" : "login",
  );
  await input(page, "email").fill(person.email);
  await input(page, "password").fill(person.password);
  await submit(page);
  if (create) {
    await input(page, "displayName").fill("Кира");
    await input(page, "timeZone").selectOption("Asia/Irkutsk");
    await submit(page);
  }
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    /home|unlock/,
  );
}
async function prepare(page: Page, person: User) {
  await auth(page, person, true);
  await section(page, "profile");
  await page.locator("[data-enable-offline]").click();
  await input(page, "passphrase").fill(person.phrase);
  await input(page, "repeatPhrase").fill(person.phrase);
  await page.locator("[data-create-vault]").click();
  await expect(page.locator("[data-device-ready]")).toBeVisible({
    timeout: 35000,
  });
  await section(page, "workout");
  await synced(page);
}
async function unlock(page: Page, phrase: string) {
  await input(page, "passphrase").fill(phrase);
  await page.locator("[data-unlock]").click();
}
async function reopen(context: BrowserContext, person: User) {
  const tab = await context.newPage();
  await tab.goto("/#workout");
  await expect(tab.locator("[data-unlock]")).toBeVisible();
  await unlock(tab, person.phrase);
  await expect(sync(tab)).toBeVisible();
  return tab;
}
async function append(page: Page) {
  await page.locator("[data-add-exercise]").tap();
  await page
    .locator(".picker-list .exercise-row")
    .filter({ hasText: "Жим штанги лёжа" })
    .click();
  await expect(page.locator(".working-set")).toHaveCount(1);
}
async function lift(page: Page, reps: string) {
  const dialog = page.getByRole("dialog");
  await page.locator(".working-set .edit-line").click();
  await dialog.locator("[name=weight]").fill("72,5");
  await dialog.locator("[name=reps]").fill(reps);
  await dialog.locator("[type=submit]").tap();
  await expect(page.locator(".working-set")).toHaveAttribute(
    "data-done",
    "true",
  );
  await expect(page.locator(".working-set")).toContainText("× " + reps);
}
test.beforeEach(({ baseURL }) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires local migrated API");
  expect([
    "http://127.0.0.1:3000",
    "http://localhost:3000",
    "https://127.0.0.1:35443",
  ]).toContain(new URL(baseURL!).origin);
});
test("S01–S02 · encrypted restart, paused timer, unavailable service and lost receipt", async ({
  page,
  context,
}) => {
  const person = user();
  await prepare(page, person);
  await context.setOffline(true);
  await page.close();
  const first = await context.newPage();
  await first.goto("/#workout");
  await unlock(first, randomUUID());
  await expect(first.getByRole("main").getByRole("alert")).toContainText(
    "Проверьте парольную фразу",
  );
  await expect(first.getByText("Кира")).toHaveCount(0);
  await unlock(first, person.phrase);
  await first.locator("[data-start]").tap();
  await append(first);
  await lift(first, "8");
  await first.locator("[data-pause]").tap();
  await expect(sync(first)).toHaveAttribute("data-pending", "4");
  await expect
    .soft(sync(first))
    .toContainText("На устройстве", { timeout: 1000 });
  const remaining = await first.locator("[data-rest]").textContent();
  await first.close();
  // Install before the API client captures fetch when the offline shell hydrates.
  if (new URL(first.url()).port === "35443")
    await context.addInitScript(() => {
      const original = window.fetch.bind(window);
      let withheld = false;
      window.fetch = async (input, init) => {
        const result = await original(input, init);
        if (
          !withheld &&
          result.status === 200 &&
          new URL(result.url).pathname === "/api/v1/training/operations"
        ) {
          withheld = true;
          await result.arrayBuffer();
          throw new TypeError("Simulated lost receipt");
        }
        return result;
      };
    });
  const second = await reopen(context, person);
  await expect(second.locator("[data-session]")).toHaveAttribute(
    "data-session",
    "paused",
  );
  await expect(second.locator("[data-rest]")).toHaveText(remaining!);
  await expect(second.locator(".working-set")).toContainText("× 8");
  await capture(second, "test-results/offline/paused-dark-ru-390", {
    width: 390,
    height: 844,
  });
  await second.locator("[data-pause]").tap();
  await second.locator("[data-finish]").tap();
  await second.locator("[data-confirm]").tap();
  await second.getByRole("button", { name: "К истории" }).click();
  await expect(sync(second)).toHaveAttribute("data-pending", "6");
  const events: string[] = [];
  let service = false;
  if (new URL(second.url()).port === "35443") {
    // The local HTTPS test server emits an actual 503. On the first successful
    // retry read the server's reply but simulate losing it before the app sees it.
    second.on("request", (r) => {
      if (
        service &&
        new URL(r.url()).pathname === "/api/v1/training/operations"
      )
        events.push(r.postDataJSON().operationId);
    });
  } else
    await second.route(operation, async (route) => {
      if (!service) return route.fulfill({ status: 503 });
      events.push(route.request().postDataJSON().operationId);
      if (events.length === 1) {
        expect((await route.fetch()).status()).toBe(200);
        return route.abort("failed");
      }
      return route.continue();
    });
  const unavailable = second.waitForResponse(operation, { timeout: 10000 });
  await context.setOffline(false);
  expect((await unavailable).status()).toBe(503);
  await expect(sync(second)).toContainText("Нет ответа сервера");
  expect((await read(second)).active).toBeNull();
  service = true;
  await second.locator("[data-sync-retry]").click();
  await expect.poll(() => events.length, { timeout: 10000 }).toBeGreaterThan(0);
  await expect(sync(second)).toContainText("Нет ответа сервера");
  await second.locator("[data-sync-retry]").click();
  await synced(second);
  await expect(sync(second)).toContainText("Синхронизировано");
  await capture(second, "test-results/offline/synced-dark-ru-390", {
    width: 390,
    height: 844,
  });
  expect(events).toHaveLength(7);
  expect(events[0] === events[1]).toBe(true);
  const log = await read(second);
  expect(log.active).toBeNull();
  expect(log.history).toHaveLength(1);
  expect(log.history[0]?.revision).toBe(6);
  expect(log.history[0]?.data.entries[0]?.sets[0]).toMatchObject({
    weight: 72.5,
    reps: 8,
    done: true,
  });
  expect(log.history[0]!.pausedMs).toBeGreaterThan(0);
  await section(second, "profile");
  await second.locator("[data-signout]").click();
  await expect(second.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "login",
  );
  await context.setOffline(true);
  await second.reload();
  await expect(second.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "error",
  );
  await expect(second.locator("[data-unlock]")).toHaveCount(0);
});

test("S03 · concurrent set, deliberate replacement and no resurrection after cancellation", async ({
  page,
  context,
  browser,
  baseURL,
}) => {
  const person = user();
  await prepare(page, person);
  await page.locator("[data-start]").click();
  await append(page);
  await lift(page, "8");
  await synced(page);
  const another = await browser.newContext({
    baseURL,
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    serviceWorkers: "block",
  });
  try {
    const other = await another.newPage();
    await auth(other, person);
    await section(other, "workout");
    await expect(other.locator(".working-set")).toContainText("× 8");
    await context.setOffline(true);
    await lift(page, "10");
    const save = other.waitForResponse(operation);
    await lift(other, "9");
    expect((await save).status()).toBe(200);
    await context.setOffline(false);
    await expect(sync(page)).toHaveAttribute("data-sync", "conflict");
    await sync(page).getByRole("button").click();
    const versions = page.locator(".conflict-version");
    await expect(versions).toHaveCount(2);
    await expect(versions.first()).toContainText("10");
    await expect(versions.last()).toContainText("9");
    await capture(page, "test-results/offline/compare-dark-ru-390", {
      width: 390,
      height: 844,
    });
    await page.locator("[data-keep-local]").click();
    await page.locator("[data-confirm-version]").click();
    await synced(page);
    const updated = await read(page);
    expect(updated.active?.data.entries[0]?.sets[0]?.reps).toBe(10);
    expect(updated.active?.revision).toBe(5);
    await other.reload();
    await expect(other.locator(".working-set")).toContainText("× 10");
    await context.setOffline(true);
    await lift(page, "11");
    await other.locator(".work-discard").click();
    const cancel = other.waitForResponse(operation);
    await other.locator("[data-confirm]").click();
    expect((await cancel).status()).toBe(200);
    await context.setOffline(false);
    await expect(sync(page)).toHaveAttribute("data-sync", "conflict");
    await sync(page).getByRole("button").click();
    await expect(versions.last()).toContainText("отменена");
    await expect(page.locator("[data-keep-local]")).toHaveCount(0);
    await page.locator("[data-keep-remote]").click();
    await page.locator("[data-confirm-version]").click();
    await synced(page);
    await expect(page.locator("[data-start]")).toBeEnabled();
    expect((await read(page)).active).toBeNull();
  } finally {
    await another.close();
  }
});
test("S04 · defer worker, retry failed local commit and recover only server data after storage loss", async ({
  page,
  context,
}) => {
  const person = user();
  await prepare(page, person);
  await page.locator("[data-start]").tap();
  await expect(page.locator("[data-session]")).toBeVisible();
  await synced(page);
  await page.reload();
  await unlock(page, person.phrase);
  await synced(page);
  await page.evaluate(async () => {
    await navigator.serviceWorker.register("/sw.js?pending=1", {
      scope: "/",
      updateViaCache: "none",
    });
  });
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await navigator.serviceWorker.getRegistration())?.waiting?.state,
      ),
    )
    .toBe("installed");
  await context.setOffline(true);
  await page.evaluate(() => {
    const save = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (
      this: IDBObjectStore,
      value: unknown,
      key?: IDBValidKey,
    ) {
      if (this.name === "entries") {
        IDBObjectStore.prototype.put = save;
        throw new DOMException("Test quota", "QuotaExceededError");
      }
      return save.apply(this, key === undefined ? [value] : [value, key]);
    };
  });
  await page.locator("[data-pause]").tap();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Запись не сохранилась",
  );
  await expect(sync(page)).toHaveAttribute("data-pending", "0");
  await expect(page.locator("[data-session]")).toHaveAttribute(
    "data-session",
    "active",
  );
  await section(page, "profile");
  await expect(page.locator('[data-account="profile"]')).toBeVisible();
  await section(page, "workout");
  await expect(page.locator('[data-session="active"]')).toBeVisible();
  await capture(
    page,
    "test-results/offline/retry-after-navigation-dark-ru-390",
    { width: 390, height: 844 },
  );
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "Запись не сохранилась",
  );
  await expect.soft(sync(page)).toContainText("Не сохранено", { timeout: 950 });
  await expect(sync(page)).not.toContainText("Синхронизировано");
  await expect(
    page.getByRole("main").getByRole("alert").getByRole("button"),
  ).toHaveText("Повторить сохранение", { timeout: 1000 });
  await page.getByRole("main").getByRole("alert").getByRole("button").click();
  await expect(page.locator("[data-session]")).toHaveAttribute(
    "data-session",
    "paused",
  );
  await expect(sync(page)).toHaveAttribute("data-pending", "1");
  await expect
    .soft(sync(page))
    .toContainText("На устройстве", { timeout: 950 });
  await expect(sync(page)).not.toContainText("Не сохранено");
  expect(
    await page.evaluate(
      async () =>
        (await navigator.serviceWorker.getRegistration())?.waiting?.state,
    ),
  ).toBe("installed");
  await page.close();
  await context.setOffline(false);
  const fresh = await context.newPage();
  await fresh.goto("/demo");
  await fresh.evaluate(
    () =>
      new Promise<void>((resolve, reject) => {
        const request = indexedDB.deleteDatabase("enix-offline");
        request.onsuccess = () => resolve();
        request.onerror = () => reject(request.error);
        request.onblocked = () => reject(new Error("storage in use"));
      }),
  );
  await fresh.goto("/#workout");
  await expect(fresh.locator("[data-session]")).toHaveAttribute(
    "data-session",
    "active",
  );
  await expect(sync(fresh)).toHaveCount(0);
  expect((await read(fresh)).active?.revision).toBe(1);
});
test("S05 · revoked A, unrelated B, same owner resumes and sees a deletion warning", async ({
  page,
  context,
}) => {
  const a = user(),
    b = user();
  await prepare(page, a);
  await context.setOffline(true);
  await page.locator("[data-start]").click();
  await append(page);
  await expect(sync(page)).toHaveAttribute("data-pending", "2");
  await context.clearCookies();
  await context.setOffline(false);
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "login",
  );
  await auth(page, b, true);
  await section(page, "workout");
  await expect(page.locator("[data-start]")).toBeEnabled();
  await expect(sync(page)).toHaveCount(0);
  await expect(page.locator(".working-set")).toHaveCount(0);
  expect((await read(page)).active).toBeNull();
  await section(page, "profile");
  await expect(page.locator("[data-enable-offline]")).toBeVisible();
  await page.locator("[data-signout]").click();
  await expect(page.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "login",
  );
  await auth(page, a);
  await page.route(operation, (r) => r.fulfill({ status: 503 }));
  await unlock(page, a.phrase);
  await section(page, "profile");
  await expect(sync(page)).toHaveAttribute("data-pending", "2");
  await page.locator("[data-remove-offline]").click();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(
    "без возможности восстановления",
  );
  await page
    .locator(".device-panel")
    .getByRole("button", { name: "Вернуться" })
    .click();
  await page.unroute(operation);
  await page.locator("[data-sync-retry]").click();
  await synced(page);
  expect((await read(page)).active?.revision).toBe(2);
  await page.locator("[data-remove-offline]").click();
  await page.locator("[data-remove-confirm]").click();
  await expect(page.locator("[data-enable-offline]")).toBeVisible();
  await page.reload();
  await expect(page.locator("[data-enable-offline]")).toBeVisible();
});
test("24h · an offline restart cannot extend a sign-in or discard pending data", async ({
  page,
  context,
}) => {
  const person = user();
  await prepare(page, person);
  const grant = await (await page.request.get("/api/v1/offline/access")).json();
  expect(Date.parse(grant.validUntil) - Date.parse(grant.signedInAt)).toBe(
    86400000,
  );
  await context.setOffline(true);
  await page.locator("[data-start]").click();
  await expect(sync(page)).toHaveAttribute("data-pending", "1");
  await page.close();
  const late = await context.newPage();
  await late.clock.setFixedTime(new Date(Date.parse(grant.validUntil) + 1));
  await late.goto("/#workout");
  await expect(late.locator("[data-account]")).toHaveAttribute(
    "data-account",
    "error",
  );
  await expect(late.locator("[data-unlock]")).toHaveCount(0);
  await expect(late.locator("[data-session]")).toHaveCount(0);
  await late.close();
  await context.setOffline(false);
  await context.clearCookies();
  const login = await context.newPage();
  await auth(login, person);
  await unlock(login, person.phrase);
  await synced(login);
  expect((await read(login)).active?.revision).toBe(1);
});

test("S02 · two offline tabs reject a stale form and elect a single uploader", async ({
  page,
  context,
}) => {
  const person = user();
  await prepare(page, person);
  await page.locator("[data-start]").tap();
  // Both tabs must observe the same acknowledged starting revision before they diverge.
  await expect(page.locator("[data-add-exercise]")).toBeVisible();
  await synced(page);
  await append(page);
  await lift(page, "8");
  await synced(page);
  const another = await reopen(context, person);
  await synced(another);
  await context.setOffline(true);
  await another.locator(".working-set .edit-line").click();
  await another.locator("[name=reps]").fill("12");
  await lift(page, "9");
  await expect(another.getByRole("dialog")).toHaveCount(0);
  await expect(another.getByRole("main").getByRole("alert")).toContainText(
    "Данные изменились",
  );
  await expect(another.locator(".working-set")).toContainText("× 9");
  await expect(sync(another)).toHaveAttribute("data-pending", "1");
  let attempts = 0;
  context.on("request", (r) => {
    if (r.url().endsWith("/training/operations")) attempts++;
  });
  await context.setOffline(false);
  await synced(page);
  await synced(another);
  expect(attempts).toBe(1);
  const current = (await read(page)).active!;
  expect(current.revision).toBe(4);
  expect(current.data.entries[0]!.sets[0]!.reps).toBe(9);
});

for (const choice of ["local", "server"] as const)
  test(
    "S03 · compare the actual draft loads before choosing a whole session · " +
      choice,
    async ({ page, context, browser, baseURL }) => {
      const person = user();
      await prepare(page, person);
      await page.locator("[data-start]").click();
      await expect(page.locator("[data-add-exercise]")).toBeVisible();
      await synced(page);
      await append(page);
      await synced(page);
      const another = await browser.newContext({
        baseURL,
        ignoreHTTPSErrors: baseURL === "https://127.0.0.1:35443",
        viewport: { width: 390, height: 844 },
        hasTouch: true,
        serviceWorkers: "block",
      });
      const draft = async (target: Page, weight: string) => {
        await target.locator(".working-set .edit-line").click();
        const form = target.getByRole("dialog");
        await form.locator("[name=weight]").fill(weight);
        await form.locator("[name=reps]").fill("8");
        await form
          .getByRole("button", { name: "Черновик", exact: true })
          .click();
        await expect(form).toHaveCount(0);
        await expect(target.locator(".working-set")).toHaveAttribute(
          "data-done",
          "false",
        );
      };
      try {
        const other = await another.newPage();
        await auth(other, person);
        await section(other, "workout");
        await expect(other.locator(".working-set")).toHaveCount(1);
        await context.setOffline(true);
        await draft(page, "40");
        await expect(sync(page)).toHaveAttribute("data-pending", "1");
        const save = other.waitForResponse(operation);
        await draft(other, "60");
        expect((await save).status()).toBe(200);
        await context.setOffline(false);
        await expect(sync(page)).toHaveAttribute("data-sync", "conflict");
        await sync(page).getByRole("button").click();
        const versions = page.locator(".conflict-version");
        await expect(versions).toHaveCount(2);
        if (choice === "local")
          await capture(
            page,
            "test-results/offline/draft-conflict-dark-ru-390",
            { width: 390, height: 844 },
          );
        for (const [side, weight] of [
          ["local", "40"],
          ["server", "60"],
        ] as const) {
          const entry = page.locator(
            '[data-conflict-version="' + side + '"] [data-conflict-draft]',
          );
          await expect(entry).toHaveAttribute("data-done", "false");
          await expect(entry).toContainText(weight);
          await expect(entry).toContainText("Черновик");
        }
        const own = page.locator("[data-keep-local]"),
          remote = page.locator("[data-keep-remote]");
        const confirm = page.locator("[data-confirm-version]");
        const mine = /40\s*кг.*устройств/i,
          theirs = /60\s*кг.*сервер/i;
        await expect.soft(own).toHaveAccessibleName(mine, { timeout: 900 });
        await expect
          .soft(remote)
          .toHaveAccessibleName(theirs, { timeout: 900 });
        const serverCopy = (await read(page)).active!;
        expect(serverCopy.data.entries[0]!.sets[0]).toMatchObject({
          weight: 60,
          reps: 8,
          done: false,
        });
        const keepMine = choice === "local";
        const weight = keepMine ? 40 : 60;
        const label = keepMine ? mine : theirs;
        const backTo = keepMine ? remote : own;
        await backTo.press("Enter");
        await expect(confirm).toHaveAccessibleName(keepMine ? theirs : mine);
        await page
          .getByRole("dialog")
          .getByRole("button", { name: "Вернуться", exact: true })
          .last()
          .click();
        await expect(backTo).toBeFocused();
        await (keepMine ? own : remote).click();
        await capture(
          page,
          "test-results/offline/confirm-" + choice + "-dark-ru-390",
          {
            width: 390,
            height: 844,
          },
        );
        await expect(confirm).toHaveAccessibleName(label);
        await confirm.click();
        await synced(page);
        const retained = await read(page);
        expect(retained.history).toEqual([]);
        expect(retained.active?.id).toBe(serverCopy.id);
        expect(retained.active?.revision).toBe(
          serverCopy.revision + (keepMine ? 1 : 0),
        );
        expect(retained.active?.data.entries[0]?.sets).toMatchObject([
          { weight, reps: 8, done: false },
        ]);
        // Verify the encrypted copy on a cold open without a network refresh.
        await context.setOffline(true);
        await page.close();
        const restarted = await reopen(context, person);
        await expect(sync(restarted)).toHaveAttribute("data-pending", "0");
        await expect(restarted.locator(".working-set")).toHaveCount(1);
        await expect(restarted.locator(".working-set")).toContainText(
          weight + " кг × 8",
        );
        await expect(restarted.locator(".working-set")).toHaveAttribute(
          "data-done",
          "false",
        );
        await context.setOffline(false);
        await synced(restarted);
        expect((await read(restarted)).active).toEqual(retained.active);
      } finally {
        await another.close();
      }
    },
  );
