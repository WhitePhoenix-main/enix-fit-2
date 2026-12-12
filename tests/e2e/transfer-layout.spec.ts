import { test, expect } from "@playwright/test";
import { auditScreen } from "./auditScreen";
import { example } from "../fixtures/engine";
import type { ImportReport, ImportRequest } from "@enix/api-client";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 8500,
  trace: "off",
  screenshot: "off",
  video: "off",
});
test.describe.configure({ mode: "parallel", timeout: 180000 });
const inspect =
  "[data-transfer], [data-transfer] :is(button,h1,h2,h3,h4,label,p,article,li,fieldset,dl,dd,strong,a,summary,th,td), [role=dialog] :is(form,fieldset,label,input,button,p,strong,li), .auth-inner :is(button,h1,p,form,label,input,time)";
for (const locale of ["ru", "en"] as const)
  for (const theme of ["dark", "light"] as const) {
    test(
      "transfer · " + locale + " · " + theme,
      async ({ page, context }, info) => {
        const { profile, library } = example(locale, theme);
        const userId = profile.id;
        const failures: string[] = [];
        page.on("pageerror", (error) => failures.push(error.message));
        const movement = locale === "ru" ? "Жим штанги лёжа" : "Bench press";
        const startedAt = "2025-01-03T04:00:00Z";
        const report: ImportReport = {
          userId,
          format: "fitnotes",
          previewId: "a".repeat(64),
          unit: profile.unit,
          timeZone: profile.timeZone,
          movements: [movement],
          workouts: [
            {
              line: 2,
              startedAt,
              title: locale === "ru" ? "Грудь и спина" : "Chest and back",
              status: "ready",
              sets: [
                {
                  line: 2,
                  exercise: movement,
                  weight: profile.unit === "kg" ? 45.359 : 100,
                  reps: 9,
                  durationSeconds: null,
                  distanceMeters: null,
                  warmup: false,
                },
              ],
            },
            {
              line: 3,
              startedAt: "2025-01-04T04:00:00Z",
              title: "A".repeat(100),
              status: "duplicate",
              sets: [],
            },
            {
              line: 4,
              startedAt: null,
              title: "",
              status: "invalid",
              sets: [],
            },
          ],
          issues: [{ line: 4, code: "date" }],
        };
        let early = true,
          commit = 0,
          previews = 0,
          member = true,
          attempt = 0;
        let release!: () => void;
        const hold = new Promise<void>((ok) => (release = ok));
        await page.route("**/api/**", async (route) => {
          const req = route.request(),
            path = new URL(req.url()).pathname.slice("/api/v1".length);
          if (path === "/profile")
            return member
              ? route.fulfill({ json: profile })
              : route.fulfill({ status: 401 });
          if (path === "/auth/csrf")
            return route.fulfill({
              json: { id: member ? userId : null, token: "fixture" },
            });
          if (path === "/library") {
            if (early) {
              early = false;
              await hold;
              return route.fulfill({ status: 503 });
            }
            return route.fulfill({ json: library });
          }
          if (path === "/auth/cancel-deletion")
            return route.fulfill({ status: 204 });
          if (
            req.method() !== "POST" ||
            req.headers()["x-expected-actor"] !== userId
          )
            failures.push(path);
          if (path === "/training/import/preview") {
            previews++;
            const data = req.postDataJSON() as ImportRequest;
            if (previews === 1)
              return route.fulfill({
                status: 400,
                json: { code: "unknown_format" },
              });
            if (!data.mappings.length)
              return route.fulfill({
                json: {
                  ...report,
                  workouts: report.workouts.map((w) => ({
                    ...w,
                    status: "invalid",
                  })),
                  issues: [{ line: 2, code: "unmapped" }],
                },
              });
            return route.fulfill({ json: report });
          }
          if (path === "/training/import/commit") {
            if (++commit === 1)
              return route.fulfill({
                status: 409,
                json: { code: "stale_preview" },
              });
            return route.fulfill({
              json: {
                ...report,
                workouts: report.workouts.map((w) =>
                  w.status === "ready" ? { ...w, status: "imported" } : w,
                ),
              },
            });
          }
          if (path === "/account/export")
            return route.fulfill({
              status: 503,
              json: { code: "media_unavailable" },
            });
          if (path === "/account/deletion") {
            if (++attempt === 1)
              return route.fulfill({
                status: 400,
                json: { code: "invalid_request" },
              });
            member = false;
            return route.fulfill({
              json: { deleteAt: "2026-12-20T14:30:00Z" },
            });
          }
          failures.push(path);
          return route.fulfill({ status: 404 });
        });
        const u = (k: string) => page.locator("[data-" + k + "]");
        const s = (k: string) => u("transfer-" + k);
        const tap = (k: string) => s(k).click();
        const audit = (name: string, anchor = "[data-transfer]") =>
          auditScreen("transfer", inspect, page, info, profile, name, anchor);
        const dialog = "[role=dialog]";
        await page.goto("/#data");
        await expect(s("open-import")).toBeVisible();
        await expect(
          page.locator("nav [data-section=profile]"),
        ).toHaveAttribute("aria-current", "page");
        await audit("dashboard");
        await s("open-import").focus();
        await page.keyboard.press("Enter");
        await expect(s("loading")).toBeVisible();
        try {
          await audit("loading");
        } finally {
          release();
        }
        await expect(s("error")).toBeVisible();
        await audit("error");
        await tap("retry");
        await expect(s("empty")).toBeVisible();
        await audit("empty");
        const file = async (name: string) => {
          await s("file").setInputFiles({
            name,
            mimeType: "text/csv",
            buffer: Buffer.from("Date,Exercise\n2025-01-03,Bench press"),
          });
          await s("consent").check();
          await tap("preview");
        };
        await file("unknown.csv");
        await expect(s("error")).toBeVisible();
        await audit("unknown", "[data-transfer-error]");
        await file("M".repeat(120) + ".csv");
        await expect(s("mapping")).toHaveCount(1);
        await audit("mapping", "[data-transfer-mapping]");
        await s("mapping").selectOption(
          library.exercises.find((e) => e.media === "bench")!.id,
        );
        await tap("preview");
        await expect(s("confirm")).not.toBeChecked();
        await s('workout="2"').locator("[data-transfer-details]").click();
        await expect(s('set="2"')).toBeVisible();
        await audit("preview", "[data-transfer-report]");
        await audit("sets", '[data-transfer-workout="2"]');
        await s("confirm").check();
        await tap("commit");
        await expect(s("error")).toBeVisible();
        await audit("stale", "[data-transfer-error]");
        await tap("preview");
        await s("confirm").check();
        await tap("commit");
        await expect(s("finished")).toBeVisible();
        await audit("finished", "[data-transfer-finished]");
        await tap("return");
        await tap("open-export");
        await audit("export", dialog);
        await s("password").fill(crypto.randomUUID());
        await tap("download");
        await expect(s("export-error")).toBeVisible();
        await expect(s("password")).toHaveValue("");
        await audit("incomplete", dialog);
        await page.keyboard.press("Escape");
        await u("open-delete").click();
        await expect(u("delete-submit")).toBeDisabled();
        await audit("delete", dialog);
        await context.setOffline(true);
        await expect(s("offline")).toBeVisible();
        await expect(page.locator(dialog)).toHaveCount(0);
        await audit("offline");
        await context.setOffline(false);
        await u("open-delete").click();
        await u("delete-consent").check();
        const password = page.locator(dialog + " [type=password]");
        await password.fill(crypto.randomUUID());
        await u("delete-submit").click();
        await expect(u("delete-error")).toBeVisible();
        await expect(password).toHaveValue("");
        await audit("invalid", dialog);
        await password.fill(crypto.randomUUID());
        await u("delete-submit").click();
        await expect(u("delete-pending")).toBeVisible();
        await expect(u("delete-pending").locator("time")).toHaveAttribute(
          "datetime",
          "2026-12-20T14:30:00Z",
        );
        await audit("pending", "[data-account=login]");
        await page.locator("[name=email]").fill(profile.email);
        await page.locator("[name=password]").fill(crypto.randomUUID());
        await u("cancel-deletion").click();
        await expect(u("account-restored")).toBeVisible();
        await audit("restored", "[data-account=login]");
        expect(failures).toEqual([]);
      },
    );
  }
