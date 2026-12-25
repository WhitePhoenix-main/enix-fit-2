import { test, expect, type Page } from "@playwright/test";
import { example } from "../fixtures/engine";
import { exampleReport } from "../fixtures/analytics";
import { reviewMatrix, styles, type Style } from "./review-layout";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  viewport: { width: 390, height: 844 },
  actionTimeout: 8500,
});
test.describe.configure({ mode: "parallel", timeout: 110000 });

async function open(page: Page, style: Style) {
  const { profile, library } = example(style.locale, style.theme);
  const ru = style.locale === "ru";
  const userId = profile.id;
  profile.entitlements = {
    tier: "free",
    pro: false,
    trainer: false,
    expiresAt: null,
  };
  const extra = "длинное название для тренировки мышц спины и рук";
  const longName = ru
    ? "Тяга гантелей в наклоне · " + extra
    : "Dumbbell bent-over row · long name for the back and arms workout";
  const replies = new Map<string, unknown>([
    ["profile", profile],
    ["library", library],
    ["training", { userId, active: null, history: [] }],
    ["programs", { userId, programs: [] }],
  ]);
  const writes: string[] = [];
  await page.route("**/api/**", (route) => {
    const req = route.request(),
      url = new URL(req.url()),
      path = url.pathname.slice("/api/v1/".length);
    if (req.method() !== "GET") writes.push(path);
    if (path !== "analytics")
      return route.fulfill(
        replies.has(path) ? { json: replies.get(path) } : { status: 404 },
      );
    expect(url.searchParams.has("compareFrom")).toBe(false);
    url.searchParams.set("compareFrom", "2026-03-01");
    url.searchParams.set("compareTo", "2026-03-07");
    const report = exampleReport(userId, url.toString(), style.locale);
    report.previous = null;
    const bench = report.series[0]!;
    bench.observation = "disabled";
    delete bench.recoveryObservation;
    const weights = ru ? [10, 10, 12.5] : [20, 20, 25];
    const entry = library.exercises.find((x) => x.media === "dumbbellRow")!;
    const points = bench.points.map((p, i) => ({
      ...p,
      entryId: crypto.randomUUID(),
      setId: crypto.randomUUID(),
      weight: weights[i]!,
      estimate: null,
    }));
    const row = {
      ...bench,
      ru: longName,
      en: longName,
      exerciseId: entry.id,
      equipment: ["dumbbell"],
      unit: style.unit,
      load: "perDumbbell",
      points,
      records: [{ metric: "weight" as const, source: points.at(-1)! }],
    };
    const only = {
      ...row,
      exerciseId: crypto.randomUUID(),
      ru: "Рабочий подход с нулём",
      en: "Recorded zero",
      points: [{ ...points[0]!, weight: 0 }],
      records: [],
    };
    report.series = [bench, row, only];
    for (const [i, w] of report.current.workouts.entries()) {
      if (i === 1) {
        w.durationMs = 0;
        w.durationUnknown = true;
        report.current.activity[i]!.durationMs = 0;
      }
      w.workSets = i === 0 ? 3 : 2;
      report.current.activity[i]!.workSets = w.workSets;
    }
    report.current.durationMs = 78 * 60000;
    report.current.workSets = 7;
    report.current.volumes.push({
      load: "perDumbbell",
      work: points.reduce((s, p) => s + p.weight * p.reps, 0),
      warmup: null,
      unit: style.unit,
      workSets: 4,
      warmupSets: 0,
      reps: 33,
      durationSeconds: 0,
      distanceMeters: 0,
      sessionIds: points.map((p) => p.sessionId),
    });
    return route.fulfill({ json: report });
  });
  await page.goto("/#progress");
  await expect(page.locator("[data-report-result]")).toBeVisible();
  return { writes, longName };
}

for (const style of styles) {
  test(
    "R05 · Free distinguishes missing duration, selected exercise, units, zero and no estimate · " +
      style.locale +
      " · " +
      style.theme,
    async ({ page }, info) => {
      const { writes, longName } = await open(page, style);
      const ru = style.locale === "ru";
      const matrix = reviewMatrix({ page, info, group: "period", style });
      const root = page.locator(".progress-screen");
      const controls =
        ".report-presets button,.stats-tabs button,[data-open-strength],select,.stats-metrics button,.stats-best button,.stats-sources summary,[data-report-refresh],[data-open-body]";
      const result = page.locator("[data-report-result]");
      await expect(result.locator("h2")).toHaveText(
        ru ? "3 тренировки за 28 дней" : "3 workouts in 28 days",
      );
      await page.locator('[data-period="7"]').click();
      await expect(result.locator("h2")).toHaveText(
        ru ? "3 тренировки за 7 дней" : "3 workouts in 7 days",
      );
      await expect(result.locator("[data-report-time]")).toHaveText(
        ru ? "1 ч 18 мин" : "1 h 18 min",
      );
      await expect(result.locator("small")).toHaveText(
        ru ? "Учтено 2 из 3" : "Timed 2 of 3",
      );
      await expect(result.locator("[data-report-work]")).toHaveText("7");
      await expect(page.locator("[data-overview-metric=reps]")).toContainText(
        ru ? "50 кг" : "50 kg",
      );
      await expect(page.locator("[data-overview-endpoints]")).toHaveText(
        ru ? "9 повт. → 7 повт." : "9 reps → 7 reps",
      );
      const series = page.locator("[data-overview-series]");
      const openStrength = page.locator("[data-open-strength]");
      await matrix("week", {
        root,
        controls,
        onSize: async () => {
          await expect(result).toBeInViewport({ ratio: 1 });
          await expect(series).toBeInViewport({ ratio: 1 });
          const box = await openStrength.boundingBox(),
            input = await series.boundingBox();
          expect
            .soft(
              box!.y + box!.height,
              "records button must not overlap series",
            )
            .toBeLessThanOrEqual(input!.y);
        },
      });
      await series.selectOption("1");
      await expect(page.locator("[data-overview-metric=weight]")).toHaveCount(
        1,
      );
      await expect(
        page.locator("[data-overview-exercise] p").first(),
      ).toHaveText(longName);
      const values = page.locator("[data-overview-values]");
      await values.locator("summary").press("Space");
      await expect(values.locator("tbody td")).toHaveText(
        ru ? ["10 кг", "10 кг", "12,5 кг"] : ["20 lb", "20 lb", "25 lb"],
      );
      await matrix("days", {
        root,
        controls,
        anchor: page.locator("[data-overview-exercise]"),
      });
      await openStrength.press("Enter");
      await expect(
        page.locator('[data-analytics-tab="strength"]'),
      ).toBeFocused();
      const selected = page.locator("[data-analytics-series]");
      await expect(selected).toHaveValue("1");
      await expect(page.locator(".stats-selector .stats-sub")).toContainText(
        longName,
      );
      await expect(page.locator("[data-strength-change] dd")).toHaveText(
        ru ? "+2,5 кг" : "+5 lb",
      );
      await matrix("selected", {
        root,
        controls,
        anchor: page.locator("[data-strength-trend]"),
      });
      await selected.selectOption("2");
      await expect(
        page.locator('[data-strength-point="single"] dd'),
      ).toHaveText(ru ? "0 кг" : "0 lb");
      await expect(page.locator("[data-strength-change]")).toHaveCount(0);
      await page.locator('[data-analytics-metric="estimate"]').click();
      await expect(page.locator("[data-strength-trend]")).toHaveCount(0);
      await expect(page.locator("[data-analytics-chart]")).toHaveCount(0);
      await page.locator('[data-analytics-tab="overview"]').click();
      await expect(series).toHaveValue("2");
      await expect(page.locator("[data-overview-chart]")).toHaveCount(0);
      await expect(page.locator("[data-overview-endpoints]")).toHaveCount(0);
      await expect(page.locator("[data-analytics-period]")).toHaveCount(0);
      expect(writes).toEqual([]);
    },
  );
}
