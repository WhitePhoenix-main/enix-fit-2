import { testTier } from "./testTier";
import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type {
  CoachBook,
  CoachCommand,
  CoachRoom,
  ProgramBook,
  ProgramView,
  TrainingLog,
} from "@enix/api-client";
const mobile = { width: 390, height: 844 };
test.use({
  serviceWorkers: "block",
  trace: "off",
  screenshot: "off",
  video: "off",
  viewport: mobile,
  hasTouch: true,
  actionTimeout: 10000,
});
test.describe.configure({ timeout: 150000 });
const root = "/api/v1/coaching",
  operations = "**" + root + "/operations";
const el = (p: Page, k: string) => p.locator("[data-" + k + "]");
const ui = (p: Page, k: string) => el(p, "coach-" + k);
const nav = (p: Page, k: string) =>
  p.locator("nav [data-section=" + k + "]").click();
const click = (p: Page, k: string) => ui(p, k).click();
const field = (p: Page, k: string) => p.locator("[name=" + k + "]");
const named = (p: Page, key: string, id: string) =>
  ui(p, key + '="' + id + '"');
const wake = (p: Page) =>
  p.evaluate(() => window.dispatchEvent(new Event("focus")));
async function photo(p: Page, view: string, anchor = "[data-coach]") {
  if (process.env.ENIX_SHOTS !== "1") return;
  await expect(ui(p, "token")).toHaveCount(0);
  await expect(ui(p, "code")).toHaveCount(0);
  await p
    .locator(anchor)
    .first()
    .evaluate(async (e) => {
      await document.fonts.ready;
      if (!e.closest("[role=dialog]"))
        window.scrollTo({
          top: e.getBoundingClientRect().top + scrollY - 16,
          behavior: "instant",
        });
    });
  await p.mouse.move(0, 0);
  await p.screenshot({
    path: "test-results/coach/live-" + view + "-dark-ru-390.png",
    animations: "disabled",
    scale: "css",
  });
}
async function coaching(p: Page) {
  await nav(p, "profile");
  await el(p, "open-coach").click();
  await expect(ui(p, "book")).toBeVisible();
}
async function account(p: Page, zone: string, trainer = false) {
  await p.goto("/#register");
  await field(p, "email").fill(randomUUID() + "@example.invalid");
  await field(p, "password").fill(randomUUID());
  await p.locator('form [type="submit"]').click();
  await field(p, "displayName").fill("Личное имя");
  await field(p, "timeZone").selectOption(zone);
  await p.locator('form [type="submit"]').click();
  if (trainer) await testTier(p, "trainer");
  await coaching(p);
  await expect(ui(p, "empty")).toBeVisible();
  return {
    "X-Expected-Actor": (await (await p.request.get("/api/v1/profile")).json())
      .id as string,
  };
}
async function send(
  p: Page,
  action: CoachCommand["action"],
  button = "submit",
) {
  const wait = p.waitForResponse(operations);
  await click(p, button);
  const result = await wait;
  expect(result.status(), action).toBe(200);
  expect(result.headers()["cache-control"]).toContain("no-store");
  const body = result.request().postDataJSON() as CoachCommand;
  expect(body.action).toBe(action);
  if (action !== "invite") await expect(p.getByRole("dialog")).toHaveCount(0);
  return (await result.json()) as CoachBook;
}
async function refresh(p: Page, id?: string) {
  const wait = p.waitForResponse("**" + root + (id ? "/links/" + id : ""));
  await click(p, "refresh");
  const result = await wait;
  expect(result.status()).toBe(200);
  await expect(ui(p, id ? "room" : "book")).toBeVisible();
  return result;
}
async function room(p: Page, id: string): Promise<CoachRoom> {
  const result = await refresh(p, id);
  expect(result.headers()["cache-control"]).toContain("no-store");
  return result.json();
}
async function open(p: Page, id: string) {
  await named(p, "link", id).locator("[data-coach-open]").click();
  await expect(named(p, "room", id)).toBeVisible();
}
async function list(p: Page) {
  const result = await p.request.get("/api/v1/programs");
  expect(result.status()).toBe(200);
  return ((await result.json()) as ProgramBook).programs;
}
async function log(p: Page): Promise<TrainingLog> {
  const result = await p.request.get("/api/v1/training");
  expect(result.status()).toBe(200);
  return result.json();
}
async function publish(p: Page) {
  await nav(p, "plans");
  await el(p, 'template="cycle"').click();
  await el(p, "builder-name").fill("Силовая программа");
  await el(p, "builder-delta").fill("-20");
  await el(p, 'builder-day="0"').click();
  await el(p, 'goal="weight"').first().fill("62,5");
  await el(p, "builder-day-done").click();
  const saved = p.waitForResponse("**/api/v1/programs/operations");
  await el(p, "builder-save").click();
  const result = await saved;
  expect(result.status()).toBe(200);
  await expect(el(p, "plan-detail")).toBeVisible();
  await expect(el(p, "goal").first()).toContainText("50 кг");
  await coaching(p);
  return (await result.json()) as ProgramView;
}
async function connect(a: Page, b: Page, alias: string, results: boolean) {
  await click(a, "invite");
  await ui(a, "alias").fill("Север");
  const reply = await send(a, "invite");
  const code = await ui(a, "token").inputValue();
  expect(
    /^[a-f0-9]{64}$/.test(code) &&
      !JSON.stringify(reply).includes(code) &&
      !a.url().includes(code),
  ).toBe(true);
  await click(a, "close");
  await click(b, 'side="client"');
  await click(b, "claim");
  await ui(b, "alias").fill(alias);
  await ui(b, "code").fill(code);
  await expect(ui(b, "results")).not.toBeChecked();
  await expect(ui(b, "feedback")).toBeDisabled();
  if (results) {
    await ui(b, "results").check();
    await ui(b, "feedback").check();
  }
  const pending = await send(b, "claim");
  const id = pending.links[0]!.id;
  expect(pending.links[0]).toMatchObject({
    status: "pending",
    alias: "Север",
    asCoach: false,
    results,
    feedback: results,
  });
  await refresh(a);
  const item = named(a, "link", id);
  await expect(item).toHaveAttribute("data-status", "pending");
  await expect(item).not.toContainText("Личное имя");
  await expect(item.locator("[data-coach-open]")).toHaveCount(0);
  if (results) await photo(a, "pending", "[data-coach-link]");
  return id;
}
async function assign(a: Page, b: Page, id: string, source: ProgramView) {
  await click(a, "accept");
  const saved = await send(a, "accept");
  expect(saved.links.find((l) => l.id === id)).toMatchObject({
    asCoach: true,
    status: "active",
  });
  await open(a, id);
  await click(a, "assign");
  await ui(a, "program").selectOption(source.id);
  await expect(ui(a, "consent")).not.toBeChecked();
  await ui(a, "consent").check();
  await send(a, "assign");
  await expect(ui(a, "assignment")).toBeVisible();
  expect(await list(b)).toHaveLength(0);
  await refresh(b);
  await open(b, id);
  await click(b, "details");
  await click(b, "take");
  await send(b, "take");
  await expect(ui(b, "copy")).toBeVisible();
  const plans = await list(b);
  expect(plans).toHaveLength(1);
  const copy = plans[0]!;
  expect(copy.id).not.toBe(source.id);
  await expect(ui(b, "copy")).toHaveAttribute("href", "#plans/" + copy.id);
  const data = await room(a, id);
  expect(data.assignments[0]).toMatchObject({
    taken: true,
    copyId: null,
    version: 1,
  });
  expect(data.upcoming.length).toBeGreaterThan(0);
  for (const hidden of [
    copy.id,
    "sessionId",
    "Личное имя",
    "@example.invalid",
    "displayName",
    "notes",
  ])
    expect(JSON.stringify(data).includes(hidden)).toBe(false);
  return copy;
}
async function suggest(a: Page) {
  await click(a, "propose");
  await expect(ui(a, "weight")).toHaveValue("50");
  await ui(a, "weight").fill("52,5");
  await expect(ui(a, "diff")).toContainText("52,5");
  await send(a, "propose");
  await expect(ui(a, "proposal")).toBeVisible();
}
async function record(p: Page, weight: string) {
  await el(p, "start-plan").click();
  const row = p.locator(".working-set").first();
  await row.locator(".edit-line").click();
  const modal = p.getByRole("dialog");
  await expect(modal.locator("[name=weight]")).toHaveValue(weight);
  await modal.locator("[name=reps]").fill("9");
  await modal.locator("[type=submit]").click();
  await expect(row).toHaveAttribute("data-done", "true");
  await el(p, "finish").click();
  await el(p, "confirm").click();
  await p.getByRole("button", { name: "К истории", exact: true }).click();
  await expect(p.locator(".history-row").first()).toBeVisible();
}
async function enableOffline(p: Page, id: string) {
  const phrase = randomUUID();
  await p.goto("/#profile");
  await el(p, "enable-offline").click();
  await field(p, "passphrase").fill(phrase);
  await field(p, "repeatPhrase").fill(phrase);
  await el(p, "create-vault").click();
  await expect(el(p, "device-ready")).toBeVisible({ timeout: 35000 });
  await nav(p, "plans");
  await el(p, 'open-program="' + id + '"').click();
  await expect(el(p, "goal").first()).toContainText("50 кг");
  await p.context().setOffline(true);
  await record(p, "50");
}
async function preserveOffline(p: Page) {
  await p.context().setOffline(false);
  const status = el(p, "sync");
  await expect(status).toHaveAttribute("data-sync", "conflict", {
    timeout: 15000,
  });
  await status.getByRole("button").click();
  await el(p, "keep-free").click();
  await expect(el(p, "free-warning")).toBeVisible();
  await photo(p, "offline-choice", "[role=dialog]");
  await el(p, "confirm-version").click();
  await expect(status).toHaveAttribute("data-sync", "ready", {
    timeout: 15000,
  });
  const history = (await log(p)).history;
  expect(history).toHaveLength(1);
  expect(history[0]!.plan ?? null).toBeNull();
  expect(history[0]!.data.entries[0]!.sets[0]).toMatchObject({
    weight: 50,
    reps: 9,
    done: true,
  });
}

test("C01–C04 · two clients, explicit single edit, independent offline facts, discussion and immediate revocation", async ({
  page: a,
  browser,
  baseURL,
}) => {
  test.skip(process.env.ENIX_LIVE !== "1", "Requires local migrated API");
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  const settings = {
    baseURL,
    viewport: mobile,
    hasTouch: true,
    serviceWorkers: "block" as const,
  };
  const one = await browser.newContext(settings),
    two = await browser.newContext(settings);
  try {
    const b = await one.newPage(),
      c = await two.newPage();
    const coach = await account(a, "Asia/Irkutsk", true),
      client = await account(b, "Europe/London"),
      other = await account(c, "UTC");
    const source = await publish(a);
    const first = await connect(a, b, "Александра", true);
    const path = root + "/links/" + first;
    expect((await a.request.get(path, { headers: coach })).status()).toBe(404);
    const copy = await assign(a, b, first, source);
    expect(
      (await a.request.get("/api/v1/body", { headers: client })).status(),
    ).toBe(403);
    expect((await c.request.get(path, { headers: other })).status()).toBe(404);
    await click(a, "return");
    const second = await connect(a, c, "Матвей", false);
    const isolated = await assign(a, c, second, source);
    await expect(ui(a, "stats")).toHaveCount(0);
    await click(a, "return");
    await open(a, first);
    await suggest(a);
    await refresh(b, first);
    await expect(ui(b, "diff")).toContainText("50 кг");
    await expect(ui(b, "diff")).toContainText("52,5 кг");
    await photo(b, "proposal", "[data-coach-proposal]");
    expect((await list(b))[0]).toEqual(copy);
    await click(b, "reject");
    await send(b, "reject");
    expect((await list(b))[0]).toEqual(copy);
    await refresh(a, first);
    await suggest(a);
    await refresh(b, first);
    await expect(ui(b, "approve")).toBeEnabled();

    // The same client starts on a disconnected device before giving consent on another.
    const old = await browser.newContext({
      ...settings,
      serviceWorkers: "allow",
      storageState: await one.storageState(),
    });
    try {
      const device = await old.newPage();
      await enableOffline(device, copy.id);
      await b.bringToFront();
      await click(b, "approve");
      await photo(b, "approve", "[role=dialog]");
      const attempts: CoachCommand[] = [];
      let saved = false;
      await b.route(operations, async (route) => {
        attempts.push(route.request().postDataJSON());
        if (attempts.length === 1) {
          saved = (await route.fetch()).status() === 200;
          return route.abort("failed");
        }
        return route.continue();
      });
      await click(b, "submit");
      await expect(ui(b, "resend")).toBeVisible();
      expect(saved).toBe(true);
      await send(b, "approve", "resend");
      expect(attempts).toHaveLength(2);
      expect(attempts[0]).toEqual(attempts[1]);
      await b.unroute(operations);
      const updated = (await list(b))[0]!;
      expect(updated.version).toBe(2);
      expect(updated.plan).toEqual(copy.plan);
      expect(updated.next!.coachDay!.items[0]!.sets[0]!.weight).toBe(52.5);
      expect(updated.slots.slice(1)).toEqual(copy.slots.slice(1));
      await preserveOffline(device);
      expect((await list(b))[0]).toEqual(updated);
    } finally {
      await old.close();
    }
    expect((await list(c))[0]).toEqual(isolated);
    expect((await list(a))[0]).toEqual(source);
    expect((await room(a, first)).workouts).toHaveLength(0);
    await click(a, "upcoming");
    const future = ui(a, "upcoming-slot").locator("xpath=ancestor::details[1]");
    await expect(future).toContainText("52,5 кг");
    await ui(a, "upcoming-slot").selectOption({ index: 1 });
    await expect(future).not.toContainText("52,5 кг");
    await click(a, "upcoming");
    await click(b, "copy");
    await expect(el(b, "coach-adjusted")).toBeVisible();
    await expect(el(b, "goal").first()).toContainText("52,5 кг");
    await photo(b, "adjusted", "[data-slot-detail]");
    await el(b, "edit-plan").click();
    await expect(el(b, "builder-save")).toBeDisabled();
    await expect(el(b, "tier-simplify")).toBeVisible();
    // The client is on Free. Reset the advanced weekly adjustment in the draft only.
    await el(b, "builder-delta").fill("0");
    await expect(el(b, "tier-simplify")).toHaveCount(0);
    await expect(el(b, "builder-save")).toBeDisabled();
    await el(b, "confirm-coach-reset").check();
    await expect(el(b, "builder-save")).toBeEnabled();
    await el(b, "builder-cancel").click();
    await record(b, "52,5");
    const history = (await log(b)).history;
    expect(history).toHaveLength(2);
    const assigned = history.find(
      (s) => s.plan !== null && s.plan !== undefined,
    )!;
    expect(assigned.plan!.reference.version).toBe(2);
    expect(assigned.data.entries[0]!.sets[0]).toMatchObject({
      weight: 52.5,
      reps: 9,
      done: true,
    });
    const observed = await room(a, first);
    expect(observed.workouts).toHaveLength(1);
    expect(observed.workouts[0]).toMatchObject({
      reps: 9,
      completedSets: 1,
      plannedSets: 2,
    });
    expect(
      observed.upcoming.some((slot) => slot.slotId === copy.next!.id),
    ).toBe(false);
    await click(a, "session");
    await click(a, "comment");
    const comment = "Как прошёл второй подход?";
    await ui(a, "text").fill(comment);
    await send(a, "comment");
    await coaching(b);
    const inbox = await refresh(b);
    const notice = ((await inbox.json()) as CoachBook).notices.find(
      (n) => n.kind === "comment",
    )!;
    expect(notice.seen).toBe(false);
    const alert = named(b, "notice", notice.id);
    await alert.locator("[data-coach-seen]").click();
    await expect(alert.locator("[data-coach-seen]")).toHaveCount(0);
    await alert.locator("[data-coach-visit]").click();
    await click(b, "session");
    await expect(ui(b, "message")).toContainText(comment);
    await photo(b, "comment", "[data-coach-workout]");
    const someone = await room(c, second);
    expect(someone.messages).toHaveLength(0);
    expect((await c.request.get(path, { headers: other })).status()).toBe(404);
    await refresh(a, first);
    if (!(await ui(a, "comment").isVisible())) await click(a, "session");
    await click(a, "comment");
    await ui(a, "text").fill("Текст открытой формы");
    await click(b, "revoke");
    await send(b, "revoke");
    expect((await a.request.get(path, { headers: coach })).status()).toBe(404);
    await a.bringToFront();
    await wake(a);
    await expect(ui(a, "error")).toBeVisible({ timeout: 24000 });
    await expect(ui(a, "room")).toHaveCount(0);
    await expect(a.getByRole("dialog")).toHaveCount(0);
    await expect(a.getByText(comment)).toHaveCount(0);
    await photo(a, "revoked");
    expect((await log(b)).history).toEqual(history);
    expect((await list(b))[0]!.id).toBe(copy.id);
    expect((await list(c))[0]).toEqual(isolated);
    // Drop the trainer grant with a room open. The former trainer can still end the link.
    await coaching(a);
    await open(a, second);
    await testTier(a, "free", false);
    const retired = root + "/links/" + second;
    expect((await a.request.get(retired, { headers: coach })).status()).toBe(
      403,
    );
    await wake(a);
    await expect(ui(a, "room")).toHaveCount(0, { timeout: 24000 });
    await expect(ui(a, "claim")).toBeVisible({ timeout: 24000 });
    await click(a, 'side="trainer"');
    await expect(el(a, "tier-trainer")).toBeVisible();
    await expect(ui(a, "open")).toHaveCount(0);
    const retained = named(a, "link", second);
    await expect(retained).not.toContainText("Матвей");
    await photo(a, "downgraded", "[data-coach-book]");
    await retained.locator("[data-coach-revoke]").click();
    await send(a, "revoke");
    await expect(retained).toHaveCount(0);
    expect((await list(c))[0]).toEqual(isolated);
  } finally {
    await one.close();
    await two.close();
  }
});
