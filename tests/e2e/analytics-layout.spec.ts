import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { example } from "../fixtures/engine";
import { exampleReport, emptyReport } from "../fixtures/analytics";
import { reportText } from "../../packages/i18n/report";
import type { Profile } from "@enix/api-client";
test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 8000,
});
test.describe.configure({ mode: "parallel", timeout: 140000 });
const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
async function audit(
  page: Page,
  info: TestInfo,
  profile: Profile,
  view: string,
  selector: string,
) {
  const { locale, theme } = profile;
  for (const [width, height] of sizes) {
    const label = [view, theme, locale, width].join("-");
    await test.step(label, async () => {
      await page.setViewportSize({ width, height });
      await page.mouse.move(0, 0);
      const problems = await page
        .locator(selector)
        .first()
        .evaluate(async (el) => {
          await document.fonts.ready;
          const top = el.getBoundingClientRect().top + scrollY - 24;
          if (!el.closest("dialog"))
            window.scrollTo({ top, behavior: "instant" });
          await new Promise<void>((ok) =>
            requestAnimationFrame(() => requestAnimationFrame(() => ok())),
          );
          const issues: string[] = [];
          const doc = document.documentElement;
          if (doc.scrollWidth > doc.clientWidth) issues.push("document");
          for (const item of document.querySelectorAll(
            ".progress-screen, .progress-screen :is(button,h1,h2,h3,h4,label,p,article,li,fieldset,dl,dd,strong,table,th,td,summary),[data-date-form], [data-date-form] :is(button,input,label,legend,fieldset),[data-analytics-evidence]",
          )) {
            if (!item.getClientRects().length) continue;
            const box = item.getBoundingClientRect();
            if (
              box.left < -1 ||
              box.right > doc.clientWidth + 1 ||
              (item.scrollWidth > item.clientWidth + 2 &&
                getComputedStyle(item).display !== "inline")
            )
              issues.push(
                [
                  item.nodeName,
                  item.className,
                  item.textContent?.slice(0, 60),
                ].join(" "),
              );
          }
          return issues;
        });
      expect.soft(problems, label).toEqual([]);
      if (process.env.ENIX_SHOTS === "1" && (width === 390 || width === 1440))
        await page.screenshot({
          path: "test-results/analytics/" + label + ".png",
          animations: "disabled",
        });
      if (
        (width === 390 && locale === "ru" && theme === "dark") ||
        (width === 1440 && locale === "en" && theme === "light")
      ) {
        const { violations, incomplete } = await new AxeBuilder({ page })
          .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
          .analyze();
        await info.attach(label + "-axe.json", {
          body: JSON.stringify({ violations, incomplete }, null, 2),
          contentType: "application/json",
        });
        expect
          .soft(
            violations.flatMap((v) =>
              v.nodes.map((n) => [v.id, n.target, n.failureSummary]),
            ),
            label,
          )
          .toEqual([]);
      }
    });
  }
}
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
        await check("overview");
        await v('analytics-period="previous"').click();
        await v("analytics-days").locator("summary").click();
        await expect(v("analytics-days").locator("tbody tr")).toHaveCount(2);
        await check("activity", "[data-analytics-chart]");
        await check("volume", "[data-analytics-volume]");
        await v('analytics-tab="strength"').focus();
        await page.keyboard.press("Enter");
        await expect(v('analytics-trend="decline"')).toBeVisible();
        await v('analytics-metric="estimate"').click();
        await expect(v("analytics-chart")).toBeVisible();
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
