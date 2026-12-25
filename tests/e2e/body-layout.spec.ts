import { test, expect } from "@playwright/test";
import { auditScreen } from "./auditScreen";
import { example } from "../fixtures/engine";
import { testPattern } from "../fixtures/pixels";
import type { BodyBook, BodyCommand } from "@enix/api-client";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 8500,
});
test.describe.configure({ mode: "parallel", timeout: 140000 });
const inspect =
  "[data-body], [data-body-chart] svg text, [data-body] :is(button,h1,h2,h3,label,p,article,li,fieldset,dl,dd,strong,table,th,td), [role=dialog] :is(form,fieldset,label,input,button,p)";
for (const locale of ["ru", "en"] as const)
  for (const theme of ["dark", "light"] as const) {
    test(
      "body · " + locale + " · " + theme,
      async ({ page, context }, info) => {
        const { profile } = example(locale, theme);
        const failures: string[] = [];
        page.on("pageerror", (error) => failures.push(error.message));
        const id = () => crypto.randomUUID();
        const userId = profile.id,
          custom = id(),
          photo = id();
        const blank: BodyBook = {
          userId,
          revision: 0,
          metrics: [],
          entries: [],
          photos: [],
          photosEnabled: false,
          goals: [],
        };
        const full: BodyBook = {
          userId,
          revision: 13,
          photosEnabled: true,
          metrics: [
            {
              key: custom,
              name:
                locale === "ru"
                  ? "Обхват плеча в расслабленном состоянии справа"
                  : "Right upper arm circumference · relaxed",
            },
          ],
          entries: [
            ...[72, 72.7, 72.1, 71.8, 72.15, 71.9, 71.8, 71.5].map(
              (value, index) => ({
                id: id(),
                date: "2026-03-" + (index < 4 ? 11 + index : 14 + index),
                unit: "kg" as const,
                value,
                metric: "weight",
              }),
            ),
            {
              id: id(),
              metric: "weight",
              unit: "lb",
              date: "2026-03-22",
              value: 158.125,
            },
            {
              id: id(),
              metric: custom,
              unit: "in",
              date: "2026-02-14",
              value: 11.625,
            },
            {
              id: id(),
              metric: custom,
              unit: "cm",
              date: "2026-02-26",
              value: 30.246,
            },
          ],
          goals: [{ metric: "weight", value: 70, unit: "kg" }],
          photos: [{ id: photo, date: "2026-03-22", width: 420, height: 280 }],
        };
        const captures: BodyCommand[] = [];
        let release!: () => void;
        const hold = new Promise<void>((ok) => (release = ok));
        const image = await testPattern(420, 280).png().toBuffer();
        let reads = 0,
          photos = 0,
          expire = false;
        await page.route("**/api/**", async (route) => {
          const req = route.request(),
            path = new URL(req.url()).pathname;
          if (path === "/api/v1/profile")
            return expire
              ? route.fulfill({ status: 401 })
              : route.fulfill({ json: profile });
          if (path === "/api/v1/auth/csrf")
            return route.fulfill({ json: { id: userId, token: "fixture" } });
          if (
            path.startsWith("/api/v1/body") &&
            req.headers()["x-expected-actor"] !== userId
          )
            failures.push(path);
          if (path === "/api/v1/body") {
            reads++;
            if (reads === 1) {
              await hold;
              return route.fulfill({ status: 503 });
            }
            return route.fulfill({ json: reads === 2 ? blank : full });
          }
          if (path === "/api/v1/body/operations") {
            captures.push(req.postDataJSON() as BodyCommand);
            if (captures.length === 1) return route.fulfill({ status: 503 });
            return route.fulfill({
              status: 409,
              json: { code: "stale_revision" },
            });
          }
          if (path === "/api/v1/body/photos/" + photo) {
            photos++;
            if (expire) return route.fulfill({ status: 403 });
            if (photos === 1) return route.fulfill({ status: 503 });
            return route.fulfill({ contentType: "image/png", body: image });
          }
          if (path === "/api/v1/body/photos/operations")
            return route.fulfill({
              status: 409,
              json: { code: "stale_revision" },
            });
          if (req.method() !== "GET") failures.push(path);
          return route.fulfill({ status: 404 });
        });
        const b = (k: string) => page.locator("[data-body-" + k + "]");
        const p = (k: string) => page.locator("[data-photo-" + k + "]");
        const audit = (name: string, anchor = "[data-body]") =>
          auditScreen("body", inspect, page, info, profile, name, anchor);
        const dialog = '[role="dialog"]';
        await page.goto("/#body");
        await expect(page.locator("[data-body] h1")).toBeFocused();
        await expect(b("loading")).toBeVisible();
        try {
          await audit("loading");
        } finally {
          release();
        }
        await expect(b("error")).toBeVisible();
        await audit("error");
        await b("retry").focus();
        await page.keyboard.press("Enter");
        await expect(b("empty")).toBeVisible();
        await audit("empty");
        await b('tab="photos"').click();
        await expect(page.locator("[data-photos-disabled]")).toBeVisible();
        await expect(p("add")).toHaveCount(0);
        await b('tab="metrics"').click();
        await b("refresh").click();
        await expect(b("chart")).toBeVisible();
        const ru = locale === "ru";
        await expect(b("current")).toHaveText(ru ? "71,7 кг" : "158.1 lb");
        await expect(b("delta")).toHaveText(ru ? "−0,3 кг" : "−0.6 lb");
        await expect(b("remaining")).toHaveText(ru ? "−1,7 кг" : "−3.8 lb");
        await expect(b("detail-current")).toBeHidden();
        await audit("trend");
        await b("details-toggle").press("Enter");
        await expect(b("detail-current")).toContainText(
          ru ? "158,125 lb" : "158.125 lb",
        );
        await expect(b("detail-current")).toContainText(
          ru ? "71,72429350625 кг" : "158.125 lb",
        );
        if (ru) await expect(b("detail-delta")).toHaveText("−0,27570649375 кг");
        else
          await expect(b("detail-first")).toContainText("≈ 158.73282877311 lb");
        await audit("reading", "[data-body-current]");
        await b("details-toggle").press("Space");
        await expect(b("detail-current")).toBeHidden();
        await b("goal-toggle").press("Enter");
        if (ru)
          await expect(b("detail-remaining")).toHaveText("−1,72429350625 кг");
        else await expect(b("detail-goal")).toContainText("70 kg");
        await audit("goal-reading", "[data-body-goal]");
        await b("goal-toggle").press("Enter");
        for (const key of ["edit", "remove", "details-toggle", "goal-toggle"]) {
          const box = await b(key).first().boundingBox();
          expect(box?.width).toBeGreaterThanOrEqual(44);
          expect(box?.height).toBeGreaterThanOrEqual(44);
        }
        await audit("history", "[data-body-history]");
        await b("metric").selectOption(custom);
        await audit("custom");
        await b("details-toggle").click();
        await expect(b("detail-current")).toContainText(
          ru ? "30,246 см" : "30.246 cm",
        );
        if (!ru)
          await expect(b("detail-current")).toContainText(
            "≈ 11.90787401575 in",
          );
        await b("details-toggle").click();
        await b("add-entry").click();
        await b("date").fill("2026-02-14");
        await b("value").fill("28.456");
        await b("submit").click();
        await expect(b("duplicate")).toBeVisible();
        await audit("duplicate", dialog);
        await b("date").fill("2026-03-12");
        await b("submit").click();
        await expect(b("resend")).toBeVisible();
        await b("resend").click();
        await expect(b("conflict")).toBeVisible();
        expect(captures[1]).toEqual(captures[0]);
        await audit("conflict", dialog);
        await b("reload").click();
        await b("set-goal").click();
        await audit("goal", dialog);
        await page.keyboard.press("Escape");
        await b('tab="photos"').click();
        await expect(p("toggle")).toBeVisible();
        expect(photos).toBe(0);
        await audit("photos");
        await p("add").click();
        await p("file").setInputFiles({
          name: "fixture.png",
          mimeType: "image/png",
          buffer: image,
        });
        const img = page.locator(".progress-photo");
        await expect(img).toHaveJSProperty("naturalWidth", 420);
        await audit("preview", dialog);
        await p("cancel").click();
        await p("toggle").click();
        await expect(page.locator("[data-photos] [role=alert]")).toBeVisible();
        await page.locator("[data-photos] [role=alert] button").click();
        await expect(img).toHaveJSProperty("naturalWidth", 420);
        await audit("opened", "[data-photos]");
        await p("delete").click();
        await audit("delete", dialog);
        await p("submit").click();
        await expect(p('error="conflict"')).toBeVisible();
        await p("reload").click();
        await expect(page.locator(dialog)).toHaveCount(0);
        await context.setOffline(true);
        await expect(b("offline")).toBeVisible();
        await expect(img).toHaveCount(0);
        await expect(b("history")).toHaveCount(0);
        await audit("offline");
        await context.setOffline(false);
        await b('tab="photos"').click();
        expire = true;
        await p("toggle").click();
        await expect(page.locator("[data-account=login]")).toBeVisible();
        await expect(img).toHaveCount(0);
        expect(failures).toEqual([]);
      },
    );
  }
