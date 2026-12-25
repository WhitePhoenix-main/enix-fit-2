import { expect, test } from "@playwright/test";
import { auditScreen } from "./auditScreen";
import { example } from "../fixtures/engine";
import { exampleReport, emptyReport } from "../fixtures/analytics";
import { reportText } from "../../packages/i18n/report";
import { analyticsText } from "../../packages/i18n/analytics";
test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 8000,
});
test.describe.configure({ mode: "parallel", timeout: 140000 });
const audit = auditScreen.bind(
  null,
  "analytics",
  ".progress-screen, .progress-screen :is(a,button,h1,h2,h3,h4,label,p,article,li,fieldset,dl,dd,strong,table,th,td,summary),[data-date-form], [data-date-form] :is(button,input,label,legend,fieldset),[data-analytics-evidence]",
);
for (const locale of ["ru", "en"] as const)
  for (const theme of ["dark", "light"] as const) {
    test(
      "analytics · " + locale + " · " + theme,
      async ({ page, context }, info) => {
        const { profile, library } = example(locale, theme),
          id = profile.id,
          t = reportText[locale];
        const failures: string[] = [];
        page.on("pageerror", (e) => failures.push(e.message));
        const records = new Map<string, unknown>([
          ["/api/v1/profile", profile],
          ["/api/v1/library", library],
          ["/api/v1/programs", { userId: id, programs: [] }],
          ["/api/v1/training", { userId: id, active: null, history: [] }],
        ]);
        let release!: () => void;
        const hold = new Promise<void>((ok) => (release = ok));
        let count = 0,
          previousOnly = false;
        await page.route("**/api/**", async (route) => {
          const url = route.request().url(),
            path = new URL(url).pathname;
          if (path === "/api/v1/analytics") {
            count++;
            if (count === 1) {
              await hold;
              return route.fulfill({ status: 503 });
            }
            return route.fulfill({
              json:
                count === 2
                  ? emptyReport(id, url)
                  : exampleReport(id, url, locale, previousOnly),
            });
          }
          if (path.startsWith("/api/v1/training/"))
            return route.fulfill({
              json: {
                id: path.split("/").at(-1),
                status: "completed",
                revision: 5,
              },
            });
          return records.has(path)
            ? route.fulfill({ json: records.get(path) })
            : route.fulfill({ status: 404 });
        });
        const screen = page.locator(".progress-screen");
        const check = (name: string, anchor = ".report-heading") =>
          audit(page, info, profile, name, anchor);
        const v = (key: string) => page.locator("[data-" + key + "]");
        await page.goto("/#progress");
        await expect(screen).toContainText(t.loading);
        try {
          await check("loading");
        } finally {
          release();
        }
        await expect(screen).toContainText(t.failed);
        await check("error");
        await v("retry-report").click();
        await expect(v("report-empty")).toBeVisible();
        await check("empty");
        await v('period="7"').click();
        await expect(v('analytics-view="overview"')).toBeVisible();
        await expect(v('analytics-stat="sessions"').locator("td")).toHaveText([
          "3",
          "2",
        ]);
        await expect(
          v('analytics-stat="recovery"').locator("td").first(),
        ).toHaveText("3 / 5");
        await expect(v('analytics-volume="total"')).toHaveCount(2);
        await expect(v("analytics-effort")).toHaveCount(2);
        const result = page.locator("[data-report-result]");
        await expect(result.locator("h2")).toHaveText(
          locale === "ru" ? "3 тренировки за 7 дней" : "3 workouts in 7 days",
          { timeout: 900 },
        );
        await expect(result.locator("[data-report-time]")).toHaveText(
          locale === "ru" ? "1 ч 57 мин" : "1 h 57 min",
        );
        await expect(result.locator("[data-report-work]")).toHaveText("3");
        await expect(page.locator(".stats-periods b,.stats-peak")).toHaveCount(
          0,
        );
        await expect(page.locator("[data-overview-chart]")).toBeVisible();
        await check("overview");
        await v('analytics-period="previous"').click();
        await v("analytics-days").locator("summary").click();
        await expect(v("analytics-days").locator("tbody tr")).toHaveCount(2);
        await expect(page.locator("[data-daily-maximum]")).toContainText("1");
        await check("activity", "[data-analytics-chart]");
        await check("volume", "[data-analytics-volume]");
        await v('analytics-tab="strength"').focus();
        await page.keyboard.press("Enter");
        await expect(v('analytics-trend="decline"')).toBeVisible();
        const joint = v('analytics-recovery="bothDeclined"');
        await expect(joint).toContainText(
          analyticsText[locale].recoveryObservation.bothDeclined,
        );
        await expect(joint).toContainText("E04-1");
        await expect(page.locator(".stats-recent button")).toHaveCount(3);
        await check("recovery", "[data-analytics-trend]");
        await v('analytics-metric="estimate"').click();
        await expect(v("analytics-chart")).toBeVisible();
        const trend = v('strength-trend="current"');
        await expect(trend).toContainText(
          locale === "ru" ? "64,3 кг" : "64.3 kg",
        );
        await expect(trend).toContainText(locale === "ru" ? "60 кг" : "60 kg");
        await check("strength", "[data-analytics-view]");
        await v("analytics-method").locator("summary").click();
        await check("records", ".stats-best");
        await v('analytics-record="estimate"').click();
        await expect(v("analytics-evidence")).toContainText(t.changed);
        await check("stale", "[data-analytics-evidence]");
        await v("source-refresh").click();
        await expect(v("analytics-evidence")).toHaveCount(0);
        await expect(v("report-refresh")).toBeEnabled();
        await v('analytics-tab="muscles"').click();
        await expect(v('analytics-muscle="chest"')).toBeVisible();
        await v('analytics-sources="muscle"')
          .first()
          .locator("summary")
          .click();
        await check("muscles", "[data-analytics-view]");
        await v("custom-period").click();
        const form = v("date-form"),
          submit = form.locator("[type=submit]");
        await form.locator("[name=from]").fill("2024-01-01");
        await form.locator("[name=to]").fill("2025-01-01");
        await expect(submit).toBeDisabled();
        await expect(form).toContainText(t.rangeError);
        await check("invalid", "[data-date-form]");
        await form.locator("[name=to]").fill("2024-12-31");
        await form.locator("[name=compareFrom]").fill("2024-12-01");
        await form.locator("[name=compareTo]").fill("2024-12-31");
        await expect(form).toContainText(t.overlap);
        await expect(form).toContainText(t.lengths);
        await check("dates", "[data-date-form]");
        await form.locator("[name=compareFrom]").fill("2023-12-01");
        await form.locator("[name=compareTo]").fill("2023-12-31");
        await expect(form).not.toContainText(t.overlap);
        previousOnly = true;
        await submit.click();
        await expect(v('analytics-empty="current"')).toBeVisible();
        await expect(v("analytics-chart")).toHaveCount(0);
        await v('analytics-period="previous"').click();
        await expect(v("analytics-chart")).toBeVisible();
        await check("comparison");
        await context.setOffline(true);
        await expect(screen).toContainText(t.offline);
        await expect(v("analytics-view")).toHaveCount(0);
        await check("offline");
        expect(failures).toEqual([]);
      },
    );
  }
