import { expect, test, type Page } from "@playwright/test";
import { AxeBuilder } from "@axe-core/playwright";
import { homeExample, homeTime } from "../fixtures/home";
import { capture } from "./capture";

test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  viewport: { width: 390, height: 844 },
  hasTouch: true,
  actionTimeout: 8000,
});
test.describe.configure({ mode: "parallel", timeout: 90000 });
const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
type Example = ReturnType<typeof homeExample>;
async function prepare(page: Page, ex: Example) {
  const { profile, library, book, log, engine } = ex;
  const data = new Map<string, unknown>([
    ["profile", profile],
    ["library", library],
    ["programs", book],
    ["training", log],
    ["engine", engine],
    ["auth/csrf", { id: profile.id, token: "fixture" }],
  ]);
  await page.clock.setFixedTime(new Date(homeTime));
  const commands: unknown[] = [];
  await page.route("**/api/**", (route) => {
    const req = route.request(),
      key = new URL(req.url()).pathname.slice("/api/v1/".length);
    if (req.method() !== "GET") commands.push(req.postDataJSON());
    return data.has(key)
      ? route.fulfill({ json: data.get(key) })
      : route.fulfill({ status: 404 });
  });
  return { commands, data };
}
async function audit(page: Page, ex: Example, view: string, full = false) {
  for (const [width, height] of sizes) {
    await page.setViewportSize({ width, height });
    await page.mouse.move(0, 0);
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    const label = [view, ex.profile.theme, ex.profile.locale, width].join("-");
    await capture(
      page,
      "test-results/today/" + label,
      { width, height },
      full && [390, 1440].includes(width),
    );
    const issues = await page.evaluate(() => {
      const errors: string[] = [];
      if (document.documentElement.scrollWidth > innerWidth)
        errors.push("page");
      document
        .querySelectorAll<HTMLElement>("main :is(h1,h2,h3,button,a,p,dd,dt)")
        .forEach((el) => {
          if (!el.getClientRects().length) return;
          const r = el.getBoundingClientRect();
          if (
            r.left < -1 ||
            r.right > innerWidth + 1 ||
            (el.scrollWidth > el.clientWidth + 1 &&
              getComputedStyle(el).display !== "inline")
          )
            errors.push(el.outerHTML.slice(0, 100));
          if (
            el.matches(
              "[data-home-start],[data-home-resume],[data-home-programs],[data-home-import],.last-workout",
            ) &&
            (r.height < 44 || r.width < 44)
          )
            errors.push("small " + el.outerHTML.slice(0, 70));
        });
      return errors;
    });
    expect.soft(issues, label).toEqual([]);
    if (width === 390 || width === 1440) {
      const { violations } = await new AxeBuilder({ page })
        .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
        .analyze();
      expect
        .soft(
          violations.flatMap((v) =>
            v.nodes.map((n) => [v.id, n.target, n.failureSummary]),
          ),
          label,
        )
        .toEqual([]);
    }
  }
}
for (const locale of ["ru", "en"] as const)
  for (const theme of ["dark", "light"] as const) {
    test(
      "A03 · first goal and last session · " + locale + " · " + theme,
      async ({ page }) => {
        const e = homeExample(locale, theme);
        const { commands } = await prepare(page, e);
        await page.goto("/#home");
        await expect(page.locator(".last-workout")).toBeVisible();
        const btn = page.locator("[data-home-start=plan]");
        await expect(btn).toBeEnabled();
        await audit(page, e, "plan", true);
        const offlineEntry = page.locator("[data-home-offline=setup]");
        await expect(offlineEntry.locator("b")).toHaveText(
          locale === "ru" ? "Офлайн-доступ" : "Offline access",
          { timeout: 900 },
        );
        await expect(offlineEntry.locator(".lucide-wifi-off")).toHaveCount(0);
        await expect(page.locator("[data-home-target]")).toContainText(
          locale === "ru" ? "52,5 кг" : "115 lb",
        );
        await expect(page.locator("[data-home-original]")).toContainText(
          locale === "ru" ? "50 кг" : "110 lb",
        );
        await expect(page.locator("[data-home-previous]")).toContainText("8");
        await expect(page.locator("[data-home-week]")).toContainText("2");
        await expect(page.locator("main a[href^='/demo']")).toHaveCount(0);
        await expect(page.locator("nav [data-section]")).toHaveCount(5);
        const last = page.locator(".last-workout");
        await last.click();
        const sheet = page.getByRole("dialog");
        await expect(sheet).toHaveAccessibleName(e.log.history[0]!.data.title);
        await expect(sheet).toContainText(e.log.history[0]!.data.notes);
        await page.keyboard.press("Escape");
        await expect(last).toBeFocused();
        await page.locator(".earlier-workout").click();
        await expect(sheet).toHaveAccessibleName(e.log.history[1]!.data.title);
        await expect(sheet).not.toContainText(e.log.history[0]!.data.notes);
        await page.keyboard.press("Escape");
        expect(commands).toHaveLength(0);
      },
    );
  }
test("A03 · three paths without a first entry", async ({ page }) => {
  const e = homeExample();
  e.log.history = [];
  e.book.programs = [];
  await prepare(page, e);
  await page.goto("/#home");
  await expect(page.locator(".account-hero")).toBeVisible();
  await audit(page, e, "new", true);
  await expect(page.locator("[data-home-start=free]")).toHaveAccessibleName(
    "Начать тренировку",
  );
  await expect(page.locator("[data-home-programs]")).toHaveAccessibleName(
    "Выбрать программу",
  );
  await page.getByRole("link", { name: "Перенести из CSV" }).click();
  await expect(page.locator("[data-transfer-return]")).toBeVisible();
});

for (const locale of ["ru", "en"] as const)
  for (const theme of ["dark", "light"] as const) {
    test(
      "A03 · rest, missed, pin, cycle and paused · " + locale + " · " + theme,
      async ({ page }) => {
        const e = homeExample(locale, theme),
          p = e.program;
        const ru = locale === "ru";
        e.book.programs.push(e.second);
        e.book.primaryProgramId = p.id;
        p.plan.mode = "fixed";
        p.slots.forEach(
          (s, i) => (s.date = "2026-12-" + (i === 0 ? 10 : 12 + i)),
        );
        e.engine.cards = [];
        const { commands } = await prepare(page, e);
        await page.goto("/#home");
        const cover = page.locator("[data-home-next=rest]");
        await expect(cover).toContainText(p.plan.blocks[0]!.days[1]!.name);
        await expect(cover).toContainText("13");
        await expect(page.locator("[data-week-skipped]")).toContainText("1");
        await expect(page.locator("[data-home-start=plan]")).toBeEnabled();
        await audit(page, e, "rest");
        await expect(page.locator("[data-home-previous]")).toContainText(
          ru ? "20 кг" : "45 lb",
          { timeout: 900 },
        );
        await page.locator("[data-primary-program]").click();
        const chooser = page.getByRole("dialog");
        await expect(chooser.locator("[aria-pressed=true]")).toHaveText(
          p.plan.name,
        );
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          await expect(chooser.getByRole("button").last()).toBeInViewport();
          expect(
            await chooser.evaluate((el) => el.scrollWidth - el.clientWidth),
          ).toBeLessThanOrEqual(1);
          if ([390, 1440].includes(width))
            await capture(
              page,
              "test-results/today/pin-" + theme + "-" + locale + "-" + width,
              { width, height },
            );
        }
        await page.keyboard.press("Escape");
        await expect(page.locator("[data-primary-program]")).toBeFocused();
        p.slots.forEach((s) => (s.status = "skipped"));
        p.next = null;
        await page.reload();
        await expect(page.locator("[data-home-state=end]")).toBeVisible();
        await expect(page.locator("[data-home-start=free]")).toBeEnabled();
        await audit(page, e, "end");
        e.log.active = {
          ...structuredClone(e.log.history[0]!),
          id: crypto.randomUUID(),
          finishedAt: null,
          status: "paused",
          startedAt: "2026-12-12T10:00:00Z",
          pausedAt: homeTime,
        };
        e.log.active.data.title = ru
          ? "Силовая · занятие с паузой"
          : "Strength · paused";
        await page.reload();
        await expect(page.locator("[data-home-resume]")).toBeEnabled();
        await expect(page.locator("[data-home-start]")).toHaveCount(0);
        await audit(page, e, "paused");
        e.log.active = null;
        e.book.primaryProgramId = e.second.id;
        e.second.plan.name = (ru ? "План" : "Plan").repeat(17);
        e.second.plan.blocks[0]!.days[0]!.name = (ru ? "День" : "Days").repeat(
          14,
        );
        e.log.history[0]!.data.title = (ru ? "Жим" : "Set").repeat(22);
        await page.reload();
        await expect(page.locator("[data-home-start=plan]")).toBeEnabled();
        await audit(page, e, "long");
        expect(commands).toHaveLength(0);
      },
    );
  }
test("A03 · delayed book, retry and offline without a prepared device", async ({
  page,
  context,
}) => {
  const e = homeExample();
  await prepare(page, e);
  let release!: () => void;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    "**/api/v1/programs",
    async (route) => {
      await gate;
      return route.fulfill({ status: 503 });
    },
    { times: 1 },
  );
  await page.goto("/#home");
  await expect(page.locator("[data-home-state=loading]")).toBeVisible();
  await expect(page.locator("[data-home-start]")).toHaveCount(0);
  release();
  const alert = page.locator(".today-alert");
  await expect(alert).toContainText("Не удалось загрузить программы");
  await alert.getByRole("button").click();
  await expect(page.locator("[data-home-start=plan]")).toBeEnabled();
  await context.setOffline(true);
  await expect(page.locator("[data-home-start=plan]")).toBeDisabled();
  await expect(page.locator("[data-home-offline=setup]")).toBeVisible();
  await context.setOffline(false);
  await expect(page.locator("[data-home-start=plan]")).toBeEnabled();
});

test("R03 · an open suggestion on Today is separate from the planned weight and becomes unavailable offline", async ({
  page,
  context,
}) => {
  const e = homeExample();
  e.card.decision = "open";
  e.card.acceptedWeight = null;
  const { commands } = await prepare(page, e);
  await page.goto("/#home");
  const suggestion = page.locator("[data-home-suggestion]");
  await expect(suggestion).toContainText("52,5 кг");
  await expect(page.locator("[data-home-target]")).toContainText("50 кг");
  await expect(page.locator("[data-home-original]")).toHaveCount(0);
  await context.setOffline(true);
  await expect(suggestion).toHaveCount(0);
  await context.setOffline(false);
  await suggestion.click();
  await expect(page.locator("[data-engine-accept]")).toBeInViewport();
  expect(commands).toHaveLength(0);
});
test("R03 · a recommendation for a later item is identified before start", async ({
  page,
}) => {
  const e = homeExample("en", "light");
  const days = e.program.plan.blocks[0]!.days;
  days[0]!.items.unshift(structuredClone(days[1]!.items[0]!));
  await prepare(page, e);
  await page.goto("/#home");
  await expect(page.locator("[data-home-target]")).not.toContainText("115 lb");
  await page.locator("[data-home-adjustments] summary").press("Enter");
  await expect(page.locator("[data-home-adjustments]")).toContainText(
    "Barbell bench press",
  );
  await expect(page.locator("[data-home-adjustments]")).toContainText("115 lb");
});
