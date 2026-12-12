import { test, expect } from "@playwright/test";
import { auditScreen } from "./auditScreen";
import { plannerExample } from "../fixtures/planner";
import type { PlannerRequest } from "@enix/api-client";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 8500,
});
test.describe.configure({ mode: "parallel", timeout: 140000 });
const inspect =
  ".program-screen, .program-screen :is(h1,h2,h3,h4,label,p,article,li,fieldset,dl,dd,strong,button,summary,legend,table,th,td),[data-analytics-evidence]";
for (const locale of ["ru", "en"] as const)
  for (const theme of ["dark", "light"] as const) {
    test(
      "planner · " + locale + " · " + theme,
      async ({ page, context }, info) => {
        const { profile, program, paths, result, press, gym, record } =
          plannerExample(locale, theme);
        const failures: string[] = [];
        page.on("pageerror", (error) => failures.push(error.message));
        const captures: PlannerRequest[] = [];
        let changed = false;
        let release!: () => void;
        const hold = new Promise<void>((ok) => (release = ok));
        await page.route("**/api/**", async (route) => {
          const req = route.request(),
            path = new URL(req.url()).pathname;
          if (path === "/api/v1/engine/preview") {
            const body = req.postDataJSON() as PlannerRequest;
            captures.push(body);
            if (changed)
              return route.fulfill({
                status: 409,
                json: { code: "plan_changed" },
              });
            if (captures.length === 1) {
              await hold;
              return route.fulfill({ status: 503 });
            }
            return route.fulfill({ json: result(body) });
          }
          if (req.method() !== "GET") failures.push(path);
          return paths.has(path)
            ? route.fulfill({ json: paths.get(path) })
            : route.fulfill({ status: 404 });
        });
        const v = (key: string) => page.locator("[data-" + key + "]");
        const p = (key: string) => v("planner-" + key);
        const audit = (name: string, anchor = "[data-planner]") =>
          auditScreen("planner", inspect, page, info, profile, name, anchor);
        await page.goto("/#plans");
        await v("generate-program").focus();
        await page.keyboard.press("Enter");
        await expect(v('planner="generate"').locator("h1")).toBeFocused();
        await audit("settings");
        await p('mode="fixed"').click();
        await p('weekday="3"').uncheck();
        await p("gym").selectOption(gym.id);
        await p('priority="chest"').check();
        await p('priority="back"').check();
        await p("minutes").fill("181");
        await p("preview").click();
        await expect(p("minutes")).toHaveAttribute("aria-invalid", "true");
        expect(captures).toHaveLength(0);
        await audit("invalid", "[data-planner-settings]");
        await p("minutes").fill("45");
        await p("filters").locator("summary").click();
        await p("search").fill("Bench");
        await p('prefer="' + press.id + '"').click();
        await p('movement="pull"').check();
        await audit("filters", "[data-planner-filters]");
        await p("preview").click();
        await expect(p("loading")).toBeVisible();
        try {
          await audit("loading", "[data-planner-loading]");
        } finally {
          release();
        }
        await expect(p("error")).toBeVisible();
        await audit("error", "[data-planner-error]");
        await p("retry").click();
        await expect(p('issue="priority"')).toBeVisible();
        expect(captures[0]).toEqual(captures[1]);
        expect(captures[0]).toMatchObject({
          mode: "fixed",
          weekdays: [1, 5],
          frequency: 2,
          cycleDays: 2,
          gymId: gym.id,
          equipment: [],
          preferredIds: [press.id],
          excludedMovements: ["pull"],
        });
        await audit("conflict", "[data-planner-result]");
        await p('priority="back"').uncheck();
        await expect(p("result")).toHaveCount(0);
        await p("preview").click();
        await expect(p("day")).toHaveCount(2);
        await expect(p("edit")).toBeEnabled();
        await audit("preview", "[data-planner-result]");
        await audit("days", "[data-planner-days]");
        await p('source="' + record.id + '"')
          .first()
          .click();
        await expect(page.locator(".history-set")).toHaveCount(1);
        await audit("source", "[data-analytics-evidence]");
        await page.keyboard.press("Escape");
        await p("back").click();
        await v("open-program").click();
        await v("optimize-program").click();
        await expect(v('planner="optimize"')).toBeVisible();
        for (const key of ["barbell", "dumbbell", "bench"])
          await p('equipment="' + key + '"').check();
        await p("preview").click();
        await expect(p("patch")).toHaveCount(4);
        await expect(p("select").first()).not.toBeChecked();
        await audit("options", "[data-planner-patches]");
        await p("select").first().check();
        await expect(p("stale")).toBeVisible();
        await audit("stale", "[data-planner-stale]");
        await p("recompute").click();
        await expect(p("edit")).toBeEnabled();
        expect(captures.at(-1)).toMatchObject({
          programId: program.id,
          baseRevision: program.revision,
          selectedIds: [
            await p("select").first().getAttribute("data-planner-select"),
          ],
        });
        await audit("confirmed", "[data-planner-result]");
        await context.setOffline(true);
        await expect(p("offline")).toBeVisible();
        await audit("offline");
        await context.setOffline(false);
        await expect(p("offline")).toHaveCount(0);
        changed = true;
        const newTitle = locale === "ru" ? "Обновлённый план" : "Updated plan";
        paths.set("/api/v1/programs", {
          userId: profile.id,
          programs: [
            {
              ...program,
              revision: program.revision + 1,
              plan: { ...program.plan, name: newTitle },
            },
          ],
        });
        await p("preview").click();
        await expect(p("error")).toBeVisible();
        await expect(p("result")).toHaveCount(0);
        await p("refresh").click();
        await expect(v("open-program")).toContainText(newTitle);
        expect(failures).toEqual([]);
      },
    );
  }
