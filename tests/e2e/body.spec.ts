import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { testPattern } from "../fixtures/pixels";
import type { BodyBook, PhotoUpload, Profile } from "@enix/api-client";
test.use({
  serviceWorkers: "block",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  trace: "off",
  screenshot: "off",
  video: "off",
  actionTimeout: 9500,
});
test.describe.configure({ timeout: 105000 });
async function createOwner(page: Page) {
  await page.goto("/#register");
  const field = (k: string) => page.locator('[name="' + k + '"]');
  const submit = () => page.locator('form [type="submit"]').click();
  await field("email").fill(randomUUID() + "@example.invalid");
  await field("password").fill(randomUUID());
  await submit();
  await field("displayName").fill("Анна");
  await field("timeZone").selectOption("Asia/Irkutsk");
  await submit();
  await page.locator("nav [data-section=progress]").click();
  await page.locator("[data-open-body]").click();
  await expect(page.locator("[data-body-empty]")).toBeVisible();
  const profile: Profile = await (
    await page.request.get("/api/v1/profile")
  ).json();
  return { "X-Expected-Actor": profile.id };
}
async function shot(p: Page, name: string, anchor = "[data-body]") {
  if (process.env.ENIX_SHOTS !== "1") return;
  await p
    .locator(anchor)
    .first()
    .evaluate(async (el) => {
      await document.fonts.ready;
      if (!el.closest("[role=dialog]"))
        window.scrollTo({
          top: el.getBoundingClientRect().top + scrollY - 20,
          behavior: "instant",
        });
    });
  await p.screenshot({
    path: "test-results/body/live-" + name + "-dark-ru-390.png",
    animations: "disabled",
    scale: "css",
  });
}
test("B01 · measurements, goals, lost upload receipt, ownership and deletion", async ({
  page: p,
  context,
  browser,
  baseURL,
}) => {
  test.skip(
    process.env.ENIX_LIVE !== "1",
    "Requires local migrated API and loopback S3",
  );
  expect(["http://127.0.0.1:3000", "http://localhost:3000"]).toContain(
    new URL(baseURL!).origin,
  );
  const el = (key: string) => p.locator("[data-" + key + "]");
  const tap = (key: string) => el(key).click();
  const b = (key: string) => el("body-" + key);
  const headers = await createOwner(p);
  await expect(p.locator("[data-section=progress]")).toHaveAttribute(
    "aria-current",
    "page",
  );
  const api = "/api/v1/body";
  const book = async (): Promise<BodyBook> => {
    const res = await p.request.get(api, { headers });
    expect(res.status()).toBe(200);
    expect(res.headers()["cache-control"]).toContain("no-store");
    return res.json();
  };
  expect(
    (await book()).photosEnabled,
    "Start loopback S3 and run the local API with BodyPhotos settings",
  ).toBe(true);
  async function submit(
    action = "body-submit",
    path = "/operations",
  ): Promise<BodyBook> {
    const result = p.waitForResponse("**" + api + path);
    await tap(action);
    const response = await result;
    expect(response.status()).toBe(200);
    await expect(p.getByRole("dialog")).toHaveCount(0);
    return response.json();
  }
  async function start(day: string, value: string, unit?: string) {
    await b("add-entry").click();
    await b("date").fill(day);
    if (unit) await b("unit").selectOption(unit);
    await b("value").fill(value);
  }
  await start("2026-03-03", "165", "lb");
  const first = (await submit()).entries[0]!;
  expect(first).toMatchObject({ metric: "weight", unit: "lb", value: 165 });
  await expect(b("converted").first()).toContainText("74,8427");
  await start("2026-03-03", "72,125");
  await tap("body-submit");
  await expect(b("duplicate")).toBeVisible();
  await b("date").fill("2026-03-04");
  const second = (await submit()).entries.find((x) => x.id !== first.id)!;
  expect(second).toMatchObject({ value: 72.125, unit: "kg" });
  await b('edit="' + first.id + '"').click();
  await expect(b("unit")).toHaveValue("lb");
  await b("date").fill("2026-03-02");
  await b("value").fill("164,5");
  await submit();
  await b("set-goal").click();
  await b("value").fill("70");
  expect((await submit()).goals).toEqual([
    { metric: "weight", value: 70, unit: "kg" },
  ]);
  await expect(b("chart")).toBeVisible();
  await shot(p, "weight");
  await start("2026-03-05", "158,125", "lb");
  const actual = (await submit()).entries.find((x) => x.date === "2026-03-05")!;
  expect(actual).toMatchObject({ value: 158.125, unit: "lb" });
  await expect(b("current")).toHaveText("71,7 кг");
  await b("details-toggle").click();
  await expect(b("detail-current")).toContainText("71,72429350625 кг");
  await expect(b("detail-current")).toContainText("158,125 lb");
  await b('edit="' + actual.id + '"').click();
  await expect(b("value")).toHaveValue("158,125");
  await expect(b("unit")).toHaveValue("lb");
  await tap("body-cancel");
  await b('remove="' + actual.id + '"').click();
  await submit();
  await expect(b("current")).toHaveText("72,1 кг");
  await b("metric").selectOption("fat");
  await start("2026-03-05", "100,1");
  await tap("body-submit");
  await expect(b("form-error")).toBeVisible();
  await b("value").fill("21,5");
  expect((await submit()).entries).toContainEqual(
    expect.objectContaining({ metric: "fat", value: 21.5, unit: "percent" }),
  );
  await b("add-metric").click();
  await b("name").fill("Обхват талии");
  const key = (await submit()).metrics[0]!.key;
  await expect(b("metric")).toHaveValue(key);
  await start("2026-03-03", "30", "in");
  await submit();
  await expect(b("converted").first()).toContainText("76,2");
  await start("2026-03-05", "75,7", "cm");
  await submit();
  await shot(p, "custom");
  await b("metric").selectOption("weight");
  await b('remove="' + second.id + '"').click();
  await tap("body-cancel");
  expect((await book()).entries).toHaveLength(5);
  await b('remove="' + second.id + '"').click();
  expect((await submit()).goals).toHaveLength(1);
  await b("clear-goal").click();
  expect((await submit()).goals).toHaveLength(0);

  const upload = api + "/photos/upload";
  let accepted = 0;
  const captures: PhotoUpload[] = [];
  await p.route("**" + upload, async (route) => {
    captures.push(route.request().postDataJSON() as PhotoUpload);
    if (captures.length === 1) {
      const res = await route.fetch();
      accepted = res.status();
      return route.abort("failed");
    }
    await route.continue();
  });
  let reads = 0;
  p.on("request", (r) => {
    if (r.method() === "GET" && r.url().includes(api + "/photos/")) reads++;
  });
  await b('tab="photos"').click();
  await tap("photo-add");
  const file = el("photo-file");
  await file.setInputFiles({
    name: "broken.png",
    mimeType: "image/png",
    buffer: Buffer.from("not an image"),
  });
  await expect(el('photo-error="format"')).toBeVisible();
  await expect(el("photo-submit")).toBeDisabled();
  const jpeg = await testPattern(1600, 800)
    .withMetadata({ orientation: 6 })
    .jpeg({ progressive: true })
    .toBuffer();
  await file.setInputFiles({
    name: "private-example.jpg",
    mimeType: "image/jpeg",
    buffer: jpeg,
  });
  const img = p.locator(".progress-photo");
  await expect(img).toHaveJSProperty("naturalHeight", 1280);
  await expect(img).toHaveJSProperty("naturalWidth", 640);
  await el("photo-date").fill("2026-03-07");
  await shot(p, "preview", "[data-photo-editor]");
  await tap("photo-submit");
  await expect(el('photo-error="lost"')).toBeVisible({ timeout: 30000 });
  expect(accepted).toBe(200);
  const initial = (await book()).photos;
  expect(initial).toHaveLength(1);
  const result = await submit("photo-submit", "/photos/upload");
  expect(captures).toHaveLength(2);
  expect(captures[1]).toEqual(captures[0]);
  const payload = captures[0]!;
  expect(Object.keys(payload).sort()).toEqual([
    "baseRevision",
    "date",
    "height",
    "operationId",
    "rgb",
    "width",
  ]);
  const pixels = Buffer.from(payload.rgb, "base64");
  expect(pixels.length).toBe(640 * 1280 * 3);
  expect(result.photos).toEqual(initial);
  const photo = initial[0]!;
  expect(photo).toMatchObject({ width: 640, height: 1280, date: "2026-03-07" });
  const direct = api + "/photos/" + photo.id;
  expect(reads).toBe(0);
  await tap("photo-toggle");
  await expect(img).toHaveJSProperty("naturalHeight", 1280);
  await shot(p, "opened", "[data-photos]");
  const png = await p.request.get(direct, { headers });
  expect(png.status()).toBe(200);
  expect(png.headers()["cache-control"]).toContain("no-store");
  expect(png.headers()["content-type"]).toBe("image/png");
  expect(png.headers()["x-content-type-options"]).toBe("nosniff");
  const decoded = sharp(await png.body());
  expect((await decoded.metadata()).exif).toBeUndefined();
  expect((await decoded.raw().toBuffer()).equals(pixels)).toBe(true);
  const other = await browser.newContext({ baseURL, serviceWorkers: "block" });
  try {
    const otherPage = await other.newPage();
    const otherHeaders = await createOwner(otherPage);
    expect(
      (await other.request.get(direct, { headers: otherHeaders })).status(),
    ).toBe(404);
    expect((await other.request.get(direct, { headers })).status()).toBe(403);
    expect((await other.request.get(api, { headers })).status()).toBe(403);
  } finally {
    await other.close();
  }
  await tap("photo-edit");
  await el("photo-date").fill("2026-03-09");
  expect(
    (await submit("photo-submit", "/photos/operations")).photos[0]!.date,
  ).toBe("2026-03-09");
  await p.reload();
  await b('tab="photos"').click();
  await expect(img).toHaveCount(0);
  await tap("photo-toggle");
  await expect(img).toHaveJSProperty("naturalHeight", 1280);
  await context.setOffline(true);
  await expect(b("offline")).toBeVisible();
  await expect(img).toHaveCount(0);
  await expect(el("photo")).toHaveCount(0);
  await context.setOffline(false);
  await p.reload();
  await b('tab="photos"').click();
  await tap("photo-delete");
  await tap("photo-cancel");
  expect((await book()).photos).toHaveLength(1);
  await tap("photo-delete");
  expect(
    (await submit("photo-submit", "/photos/operations")).photos,
  ).toHaveLength(0);
  await expect(el("photos-empty")).toBeVisible();
  expect((await p.request.get(direct, { headers })).status()).toBe(404);
  await tap("body-back");
  await expect(el("open-body")).toBeVisible();
});
