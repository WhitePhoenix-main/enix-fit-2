import { test, expect } from "@playwright/test";
import { auditScreen } from "./auditScreen";
import { example } from "../fixtures/engine";
import { exampleReport } from "../fixtures/analytics";
import { billingText } from "../../packages/i18n/billing";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 10000,
  trace: "off",
});
test.describe.configure({ mode: "parallel", timeout: 180000 });
const inspect =
  "main :is(h1,h2,h3,p,strong,td,th,table,button,a,time,label,summary),[role=dialog] :is(fieldset,legend,input,label,p,button)";
for (const locale of ["ru", "en"] as const)
  for (const theme of ["light", "dark"] as const) {
    test(
      "L01 · plans and single period · " + locale + " · " + theme,
      async ({ page, context }, info) => {
        const { profile, library, program } = example(locale, theme);
        const userId = profile.id,
          t = billingText[locale];
        const blank = {
          userId,
          revision: 0,
          invite: null,
          links: [],
          notices: [],
        };
        const records = new Map<string, unknown>([
          ["/api/v1/library", library],
          ["/api/v1/training", { userId, active: null, history: [] }],
          ["/api/v1/programs", { userId, programs: [program] }],
          [
            "/api/v1/engine",
            { userId, mode: "manual", cards: [], revision: 0 },
          ],
          ["/api/v1/coaching", blank],
        ]);
        const failures: string[] = [];
        page.on("pageerror", (error) => failures.push(error.message));
        let mode: "free" | "pro" | "trainer" | "error" | "loading" = "free";
        let resume!: () => void;
        const hold = new Promise<void>((ok) => {
          resume = ok;
        });
        await page.route("**/api/**", async (route) => {
          const url = new URL(route.request().url()),
            path = url.pathname;
          if (path === "/api/v1/profile") {
            if (mode === "loading") {
              await hold;
              return route.fulfill({ status: 503 });
            }
            if (mode === "error") return route.fulfill({ status: 503 });
            return route.fulfill({
              json: {
                ...profile,
                entitlements: {
                  tier: mode,
                  pro: mode !== "free",
                  trainer: mode === "trainer",
                  expiresAt: mode === "free" ? null : "2033-06-07T10:00:00Z",
                },
              },
            });
          }
          if (path === "/api/v1/analytics") {
            if (
              url.searchParams.has("compareFrom") ||
              url.searchParams.has("compareTo")
            )
              failures.push("unexpected comparison");
            const extended = new URL(url);
            extended.searchParams.set("compareFrom", "2025-01-01");
            extended.searchParams.set("compareTo", "2025-01-28");
            const result = exampleReport(userId, extended.href, locale);
            result.previous = null;
            result.series = result.series
              .filter((s) => s.points.length > 0)
              .map((s) => ({ ...s, previous: [], observation: "disabled" }));
            return route.fulfill({ json: result });
          }
          if (!records.has(path)) failures.push(path);
          return records.has(path)
            ? route.fulfill({ json: records.get(path) })
            : route.fulfill({ status: 404 });
        });
        const audit = (name: string, anchor = "[data-subscription]") =>
          auditScreen("billing", inspect, page, info, profile, name, anchor);
        const el = (key: string) => page.locator("[data-" + key + "]");
        const nav = (key: string) =>
          page.locator('nav [data-section="' + key + '"]').click();
        await page.goto("/#profile");
        const link = el("open-subscription");
        await link.focus();
        await page.keyboard.press("Enter");
        const current = el("current-tier");
        await expect(current).toHaveAttribute("data-current-tier", "free");
        await expect(page.getByRole("table").getByRole("row")).toHaveCount(12);
        await audit("free");
        mode = "loading";
        await el("refresh-tier").click();
        await expect(page.getByText(t.loading)).toBeVisible();
        try {
          await audit("loading");
        } finally {
          resume();
        }
        await expect(page.getByText(t.failed)).toBeVisible();
        await expect(current).toHaveCount(0);
        await audit("error");
        for (const option of ["pro", "trainer"] as const) {
          mode = option;
          await el("refresh-tier").click();
          await expect(current).toHaveAttribute("data-current-tier", mode);
          await expect(current.locator("time")).toBeVisible();
          await audit(option);
        }
        await context.setOffline(true);
        await expect(el("refresh-tier")).toBeDisabled();
        await expect(page.getByText(t.offline)).toBeVisible();
        await audit("offline");
        mode = "free";
        await context.setOffline(false);
        await expect(current).toHaveAttribute("data-current-tier", "free");
        await nav("progress");
        await expect(el('analytics-stat="sessions"').locator("td")).toHaveText([
          "3",
        ]);
        await expect(el("compare-range")).toHaveCount(0);
        await expect(el("analytics-period")).toHaveCount(0);
        await audit("single", ".report-heading");
        await el("custom-period").click();
        await expect(el("date-form").locator("input")).toHaveCount(2);
        await audit("dates", "[data-date-form]");
        await page.keyboard.press("Escape");
        await el('analytics-tab="strength"').click();
        await expect(el("analytics-trend")).toHaveCount(0);
        await audit("strength", "[data-analytics-view]");
        await el('analytics-tab="muscles"').click();
        await audit("muscles", "[data-analytics-view]");
        await nav("plans");
        await expect(el("tier-generate")).toBeVisible();
        await audit("programs", "[data-tier-generate]");
        await el("new-program").click();
        await expect(el("builder-add-block")).toBeDisabled();
        await expect(el("builder-delta")).toBeDisabled();
        await audit("builder", "[data-tier-periodization]");
        await nav("profile");
        await el("open-coach").click();
        await expect(el("coach-claim")).toBeVisible();
        await audit("client", "[data-coach-book]");
        await el('coach-side="trainer"').click();
        await expect(el("tier-trainer")).toBeVisible();
        await expect(el("coach-invite")).toHaveCount(0);
        await audit("restricted", "[data-coach-book]");
        await el("tier-trainer").click();
        await expect(current).toHaveAttribute("data-current-tier", "free");
        expect(failures).toEqual([]);
      },
    );
  }
