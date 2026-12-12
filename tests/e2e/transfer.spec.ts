import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import { crc32, inflateRawSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import type {
  BodyBook,
  ImportReport,
  ImportCommit,
  TrainingLog,
} from "@enix/api-client";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";
import { testPattern } from "../fixtures/pixels";

test.use({
  serviceWorkers: "block",
  trace: "off",
  screenshot: "off",
  video: "off",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  actionTimeout: 10000,
});
test.describe.configure({ timeout: 135000 });
const root = "/api/v1/training/import/";
const el = (p: Page, k: string) => p.locator("[data-" + k + "]");
const ui = (p: Page, k: string) => el(p, "transfer-" + k);
const nav = (p: Page, k: string) =>
  p.locator("nav [data-section=" + k + "]").click();
const click = (p: Page, k: string) => ui(p, k).click();
const field = (p: Page, k: string) => p.locator("[name=" + k + "]");
const bench = catalog.find((e) => e.media === "bench")!.id;

async function shot(p: Page, name: string, anchor = "[data-transfer]") {
  if (process.env.ENIX_SHOTS !== "1") return;
  // Password controls must be empty. Never capture the account editor.
  expect(
    await p
      .locator("input[type=password]")
      .evaluateAll((inputs) =>
        inputs.every((i) => !(i as HTMLInputElement).value),
      ),
  ).toBe(true);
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
    path: "test-results/transfer/live-" + name + "-dark-ru-390.png",
    animations: "disabled",
    scale: "css",
  });
}
async function data(p: Page) {
  await nav(p, "profile");
  await el(p, "open-data").click();
  await expect(ui(p, "open-import")).toBeVisible();
}
async function history(p: Page) {
  const result = await p.request.get("/api/v1/training");
  expect(result.status()).toBe(200);
  return ((await result.json()) as TrainingLog).history;
}
async function file(p: Page, csv: string | Buffer) {
  await ui(p, "file").setInputFiles({
    name: "log.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await expect(ui(p, "consent")).not.toBeChecked();
  await ui(p, "consent").check();
}
async function check(p: Page, action = "preview"): Promise<ImportReport> {
  const wait = p.waitForResponse(
    "**" + root + (action === "resend" ? "commit" : action),
  );
  await click(p, action);
  const result = await wait;
  expect(result.status()).toBe(200);
  expect(result.headers()["cache-control"]).toContain("no-store");
  await expect(ui(p, "report")).toBeVisible();
  return result.json();
}
async function addPhoto(p: Page) {
  await nav(p, "progress");
  await el(p, "open-body").click();
  await el(p, 'body-tab="photos"').click();
  await el(p, "photo-add").click();
  await el(p, "photo-file").setInputFiles({
    name: "synthetic.png",
    mimeType: "image/png",
    buffer: await testPattern(240, 320).png().toBuffer(),
  });
  await el(p, "photo-date").fill("2026-03-07");
  const reply = p.waitForResponse("**/api/v1/body/photos/upload");
  await el(p, "photo-submit").click();
  const result = await reply;
  expect(result.status()).toBe(200);
  await expect(p.getByRole("dialog")).toHaveCount(0);
  return ((await result.json()) as BodyBook).photos[0]!.id;
}

// Read only this test's small, server-generated ZIP. Keep every entry in memory.
function inspectArchive(buffer: Buffer) {
  const end = buffer.lastIndexOf(Buffer.from([0x50, 0x4b, 5, 6]));
  expect(end).toBeGreaterThan(0);
  const total = buffer.readUInt16LE(end + 10);
  let pos = buffer.readUInt32LE(end + 16);
  const files = new Map<string, Buffer>();
  for (let i = 0; i < total; i++) {
    expect(buffer.readUInt32LE(pos)).toBe(0x02014b50);
    const method = buffer.readUInt16LE(pos + 10),
      length = buffer.readUInt32LE(pos + 20),
      rawSize = buffer.readUInt32LE(pos + 24),
      nameLength = buffer.readUInt16LE(pos + 28);
    const name = buffer.toString("utf8", pos + 46, pos + 46 + nameLength);
    const local = buffer.readUInt32LE(pos + 42);
    expect(buffer.readUInt32LE(local)).toBe(0x04034b50);
    const from =
      local +
      30 +
      buffer.readUInt16LE(local + 26) +
      buffer.readUInt16LE(local + 28);
    expect([0, 8]).toContain(method);
    const bytes = buffer.subarray(from, from + length);
    const entry =
      method === 0
        ? bytes
        : inflateRawSync(bytes, { maxOutputLength: 4 * 1024 * 1024 });
    expect(entry.length).toBe(rawSize);
    expect(crc32(entry)).toBe(buffer.readUInt32LE(pos + 16));
    expect(files.has(name)).toBe(false);
    files.set(name, entry);
    pos +=
      46 +
      nameLength +
      buffer.readUInt16LE(pos + 30) +
      buffer.readUInt16LE(pos + 32);
  }
  return files;
}
const fitnotes = [
  "Date,Exercise,Category,Weight (kg),Weight (lbs),Reps,Distance,Distance Unit,Time,Notes,Kind",
  '2025-01-03,Bench Press,Chest,,100,8,,,,"=1+2",wr',
  '2025-01-03,Bench Press,Chest,45,,7,,,,"@example, note",wr',
  "2025-01-04,Bench Press,Chest,broken,,10,,,,,wr",
].join("\r\n");
const liftosaur = [
  "Workout DateTime,Program,Day Name,Exercise,Is Warmup Set?,Required Reps,Completed Reps,Is AMRAP?,Required RPE,Completed RPE,Log RPE?,Required Weight Value,Required Weight Unit,Completed Weight Value,Completed Weight Unit,Ask Weight?,Completed Reps Time,Target Muscles,Synergist Muscles,Notes",
  '2025-05-04T06:00:00.123Z,Block,Day,"Press, bench",0,9,7,0,9,8.5,1,120,kg,100,lb,0,2025-05-05T05:10:02Z,"Chest,Delts",,',
].join("\r\n");

test("I01–I03 · mapped sets, duplicate filtering, lost response, private ZIP, suspension and cancellation", async ({
  page: p,
  context,
  baseURL,
}) => {
  test.skip(
    process.env.ENIX_LIVE !== "1",
    "Requires migrated local server and isolated S3",
  );
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  const email = randomUUID() + "@example.invalid",
    password = randomUUID();
  const credentials = async () => {
    await field(p, "email").fill(email);
    await field(p, "password").fill(password);
    await p.locator('form [type="submit"]').click();
  };
  await p.goto("/#register");
  await credentials();
  await field(p, "displayName").fill("Анна");
  await field(p, "timeZone").selectOption("Asia/Irkutsk");
  await p.locator('form [type="submit"]').click();
  const photo = await addPhoto(p);
  await data(p);
  await click(p, "open-import");
  await expect(ui(p, "empty")).toBeVisible();
  await file(p, "bogus,data\r\n1,2");
  const error = p.waitForResponse("**" + root + "preview");
  await click(p, "preview");
  expect((await error).status()).toBe(400);
  await expect(ui(p, "error")).toBeVisible();
  await file(p, fitnotes);
  const initial = await check(p);
  expect(initial.format).toBe("fitnotes");
  expect(initial.movements).toEqual(["Bench Press"]);
  await expect(ui(p, "mapping")).toHaveCount(1);
  await ui(p, "mapping").selectOption(bench);
  await shot(p, "mapping", "[data-transfer-mapping]");
  const ready = await check(p);
  expect(ready.workouts.filter((w) => w.status === "ready")).toHaveLength(1);
  const good = ready.workouts.find((w) => w.status === "ready")!;
  expect(good.sets.map((s) => s.weight)).toEqual([45.359, 45]);
  expect(ready.issues.some((i) => i.line === 4)).toBe(true);
  expect(await history(p)).toHaveLength(0);
  await expect(ui(p, "confirm")).not.toBeChecked();
  await p
    .locator(
      '[data-transfer-workout][data-status="ready"] [data-transfer-details]',
    )
    .click();
  await expect(ui(p, 'set="2"')).toBeVisible();
  await shot(p, "ready", "[data-transfer-workout]");
  const url = "**" + root + "commit";
  const attempts: ImportCommit[] = [];
  let committed = false;
  await p.route(url, async (route) => {
    attempts.push(route.request().postDataJSON());
    if (attempts.length === 1) {
      committed = (await route.fetch()).status() === 200;
      return route.abort("failed");
    }
    return route.continue();
  });
  await ui(p, "confirm").check();
  await click(p, "commit");
  await expect(ui(p, "resend")).toBeVisible();
  expect(committed).toBe(true);
  await shot(p, "lost", "[data-transfer-resend]");
  const result = await check(p, "resend");
  expect(attempts).toHaveLength(2);
  expect(attempts[1]).toEqual(attempts[0]);
  await p.unroute(url);
  await expect(ui(p, "finished")).toBeVisible();
  expect(result.workouts.filter((w) => w.status === "imported")).toHaveLength(
    1,
  );
  const saved = await history(p);
  expect(saved).toHaveLength(1);
  expect(saved[0]!.data.entries[0]!.sets.map((s) => s.weight)).toEqual([
    45.359, 45,
  ]);
  await click(p, "again");
  await file(p, fitnotes);
  await check(p);
  await ui(p, "mapping").selectOption(bench);
  const duplicates = await check(p);
  expect(
    duplicates.workouts.filter((w) => w.status === "duplicate"),
  ).toHaveLength(1);
  await shot(p, "duplicates", "[data-transfer-report]");
  await click(p, "return");
  await click(p, "open-export");
  await ui(p, "password").fill(password);
  const exported = p.waitForResponse("**/api/v1/account/export");
  const downloaded = p.waitForEvent("download").catch(() => null);
  await click(p, "download");
  const zip = await exported;
  expect(zip.status()).toBe(200);
  expect(zip.headers()["cache-control"]).toContain("no-store");
  expect(zip.headers()["content-type"]).toBe("application/zip");
  const fileReply = await downloaded;
  if (!fileReply) throw Error("ZIP download was not started");
  expect(fileReply.suggestedFilename()).toBe("enix-fit.zip");
  await expect(ui(p, "downloaded")).toBeVisible();
  const archive = inspectArchive(await readFile(await fileReply.path()));
  await fileReply.delete();
  for (const part of [
    "manifest.json",
    "profile.json",
    "library.json",
    "training.json",
    "workouts.csv",
    "programs.json",
    "progression.json",
    "body.json",
    "social.json",
    "coaching.json",
    "photos/" + photo + ".png",
  ])
    expect(archive.has(part), part).toBe(true);
  expect(
    archive
      .get("photos/" + photo + ".png")!
      .subarray(1, 4)
      .toString(),
  ).toBe("PNG");
  const profile = JSON.parse(archive.get("profile.json")!.toString());
  expect(profile.email).toBe(email);
  const all = [...archive.values()].map((b) => b.toString()).join("");
  expect(
    all.includes(password) || /passwordHash|securityStamp|csrfToken/i.test(all),
  ).toBe(false);
  const csv = archive.get("workouts.csv")!;
  expect(csv.toString()).toContain(',"fitnotes","2025-01-03"');
  expect(csv.toString()).toContain("txt:=1+2");
  expect(csv.toString()).toContain("txt:@example, note");
  await click(p, "cancel");
  await click(p, "open-import");
  await file(p, csv);
  const fromArchive = await check(p);
  expect(fromArchive.format).toBe("enix");
  await ui(p, "mapping").selectOption(bench);
  const same = await check(p);
  expect(same.workouts[0]!.status).toBe("duplicate");
  await click(p, "return");
  await click(p, "open-import");
  await file(p, liftosaur);
  expect((await check(p)).format).toBe("liftosaur");
  await ui(p, "mapping").selectOption(bench);
  const verified = await check(p);
  expect(verified.workouts[0]!.sets[0]).toMatchObject({
    weight: 45.359,
    reps: 7,
  });
  await ui(p, "confirm").check();
  await check(p, "commit");
  await expect(ui(p, "finished")).toBeVisible();
  const both = await history(p);
  expect(both).toHaveLength(2);
  expect(both[0]!.importSource).toBe("liftosaur");
  expect(both[1]).toEqual(saved[0]);
  await click(p, "return");
  const tab = await context.newPage();
  await tab.goto("/#profile");
  await expect(tab.locator("[data-open-data]")).toBeVisible();
  await p.bringToFront();
  await el(p, "open-delete").click();
  await expect(el(p, "delete-submit")).toBeDisabled();
  await el(p, "delete-consent").check();
  await field(p, "password").fill(password);
  const request = p.waitForResponse("**/api/v1/account/deletion");
  await el(p, "delete-submit").click();
  const response = await request;
  expect(response.status()).toBe(200);
  const deadline = (await response.json()).deleteAt;
  expect(
    Math.abs(Date.parse(deadline) - Date.now() - 7 * 86400000),
  ).toBeLessThan(60000);
  await expect(el(p, "delete-pending").locator("time")).toHaveAttribute(
    "datetime",
    deadline,
  );
  await expect(tab.locator("[data-account=login]")).toBeVisible();
  expect((await p.request.get("/api/v1/profile")).status()).toBe(401);
  await shot(p, "pending", "[data-delete-pending]");
  await el(p, "leave-deletion").click();
  await credentials();
  await expect(el(p, "delete-pending").locator("time")).toHaveAttribute(
    "datetime",
    deadline,
  );
  expect((await p.request.get("/api/v1/profile")).status()).toBe(401);
  await credentials();
  await expect(el(p, "account-restored")).toBeVisible();
  await shot(p, "restored", "[data-account=login]");
  expect((await p.request.get("/api/v1/profile")).status()).toBe(401);
  await credentials();
  await expect(p.locator("[data-account=home]")).toBeVisible();
  expect(await history(p)).toEqual(both);
});
