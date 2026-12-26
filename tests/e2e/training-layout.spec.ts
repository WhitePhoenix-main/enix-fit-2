import { checkCurrent } from "./current-set";
import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { Profile, WorkoutSession } from "@enix/api-client";
import { endpoint, prepare, profile, workout } from "./training-fixture";
import { libraryText } from "../../packages/i18n/library";
import { workoutText } from "../../packages/i18n/training";
import { capture } from "./capture";

const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
type Screen = "log" | "history" | "active" | "set" | "paused";

test.use({ serviceWorkers: "block", reducedMotion: "reduce" });
test.describe.configure({ mode: "parallel", timeout: 90_000 });

async function audit(page: Page, info: TestInfo, label: string) {
  const { violations, incomplete } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  await info.attach(`axe-${label}.json`, {
    contentType: "application/json",
    body: JSON.stringify({ violations, incomplete }, null, 2),
  });
  const issues = violations.flatMap(({ id, helpUrl, nodes }) =>
    nodes.map(
      ({ target, failureSummary }) =>
        `${id} · ${target} · ${failureSummary} · ${helpUrl}`,
    ),
  );
  expect.soft(issues, label).toEqual([]);
}

async function layout(
  page: Page,
  info: TestInfo,
  screen: Screen,
  user: Profile,
) {
  const { theme, locale } = user;
  const sheet = screen === "history" || screen === "set";
  const app = page.locator('[data-account="workout"]');
  await expect(app).toHaveAttribute("lang", locale);
  await expect(app).toHaveAttribute("data-theme", theme);
  await expect(app.locator("h1")).toHaveText(/\S/);
  if (sheet) {
    const dialog = page
      .locator(`[lang="${locale}"][data-theme="${theme}"]`)
      .getByRole("dialog");
    await expect(
      dialog.getByRole("button", {
        name: libraryText[locale].close,
        exact: true,
      }),
    ).toBeFocused();
  } else {
    await expect(app.locator("h1")).toBeFocused();
  }
  for (const [width, height] of sizes) {
    const label = `${screen}-${theme}-${locale}-${width}`;
    await test.step(label, async () => {
      await page.setViewportSize({ width, height });
      await page.mouse.move(0, 0);
      if (sheet) await expect(page.getByRole("dialog")).toBeVisible();
      const overflow = await page.evaluate(async () => {
        await document.fonts.ready;
        window.scrollTo({ top: 0, behavior: "instant" });
        const dialog = document.querySelector<HTMLElement>('[role="dialog"]');
        if (dialog) dialog.scrollTop = 0;
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        const doc = document.documentElement;
        const issues: string[] = [];
        if (doc.scrollWidth > doc.clientWidth)
          issues.push(`document +${doc.scrollWidth - doc.clientWidth}px`);
        const box = dialog?.getBoundingClientRect();
        if (box && (box.top < -1 || box.bottom > doc.clientHeight + 1))
          issues.push("dialog outside viewport");
        const controls = dialog
          ? dialog.querySelectorAll(".set-editor button, .sheet-head button")
          : document.querySelectorAll(
              ".work-controls button, .working-set button, .exercise-bar button, [data-add-set], [data-add-exercise]",
            );
        for (const control of controls) {
          if (!control.getClientRects().length) continue;
          const { width, height } = control.getBoundingClientRect();
          if (width < 44 || height < 44) {
            const name =
              control.getAttribute("aria-label") ?? control.textContent?.trim();
            issues.push(`touch · ${name} · ${width} × ${height}`);
          }
        }
        if (
          !dialog &&
          innerWidth >= 1280 &&
          document.querySelector("[data-session]")
        ) {
          const stack = document
            .querySelector(".exercise-stack")
            ?.getBoundingClientRect();
          const board = document
            .querySelector(".set-board")
            ?.getBoundingClientRect();
          if (
            !stack ||
            !board ||
            stack.right > board.left ||
            stack.width >= board.width ||
            Math.abs(stack.top - board.top) > 2
          )
            issues.push(
              "work area must be wider and next to the exercise order",
            );
        }
        for (const el of document.querySelectorAll(
          'main :is(h1,h2,h3), [role="dialog"], [role="dialog"] :is(h2,h3), .work-controls, .working-set, .history-days',
        )) {
          const { left, right } = el.getBoundingClientRect();
          const bounds = el !== dialog && dialog?.contains(el) ? box : null;
          if (
            left < (bounds?.left ?? 0) - 1 ||
            right > (bounds?.right ?? doc.clientWidth) + 1 ||
            el.scrollWidth > el.clientWidth + 1 ||
            (el !== dialog &&
              getComputedStyle(el).overflowY === "hidden" &&
              el.scrollHeight > el.clientHeight + 1)
          ) {
            issues.push(
              `${el.tagName}.${el.className} · ${el.textContent?.trim().slice(0, 60)}`,
            );
          }
        }
        return issues;
      });
      expect.soft(overflow, label).toEqual([]);
      if ([390, 1440].includes(width))
        await capture(page, `test-results/training/${label}`, {
          width,
          height,
        });
      if (
        (width === 390 && locale === "ru" && theme === "dark") ||
        (width === 1440 && locale === "en" && theme === "light")
      ) {
        await audit(page, info, label);
      }
    });
  }
}

for (const locale of ["ru", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`training · ${locale} · ${theme}`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.message));
      const user = { ...profile, locale, theme };
      const t = workoutText[locale];
      const ru = locale === "ru";
      const title = ru ? "Верх тела A" : "Upper body A";
      const history = [
        // The first session crosses midnight in its original zone.
        workout(
          "completed",
          title,
          "2026-12-10T07:45:00Z",
          "America/Los_Angeles",
        ),
        workout(
          "completed",
          ru ? "Верх тела B" : "Upper body B",
          "2026-12-06T09:00:00Z",
        ),
        workout("completed", t.free, "2026-11-30T09:00:00Z"),
      ];
      let active: WorkoutSession | null = null;
      await prepare(page, user);
      await page.route(endpoint, (route) =>
        route.fulfill(
          route.request().method() === "GET"
            ? { json: { userId: user.id, history, active } }
            : { status: 405 },
        ),
      );
      await page.goto("/#workout");
      const rows = page.locator(".history-row");
      const dialog = page.getByRole("dialog");
      await expect(rows).toHaveCount(3);
      await expect(page.locator("[data-start]")).toBeEnabled();
      await layout(page, info, "log", user);

      const previousMonth = page.getByRole("button", {
        name: ru ? "Предыдущий месяц" : "Previous month",
      });
      await previousMonth.click();
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(t.free);
      await page
        .getByRole("button", { name: ru ? "Следующий месяц" : "Next month" })
        .click();
      await expect(rows).toHaveCount(2);
      await expect(page.locator('[data-date="2026-12-10"]')).toBeDisabled();
      const localDay = page.locator('[data-date="2026-12-09"]');
      await localDay.click();
      await expect(localDay).toHaveAttribute("aria-pressed", "true");
      await expect(rows).toHaveCount(1);
      await expect(rows).toContainText(title);
      await rows.click();
      await expect(dialog).toHaveAccessibleName(title);
      await expect(dialog).toContainText("23:45");
      await expect(dialog).toContainText("RIR 0");
      await expect(
        dialog.locator('.history-set[data-done="false"]'),
      ).toHaveCount(1);
      await expect(
        dialog.locator('.history-set[data-done="true"]'),
      ).toHaveCount(9);
      await layout(page, info, "history", user);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(rows).toBeFocused();

      active = workout("active", title);
      await page.reload();
      const session = page.locator("[data-session]");
      await expect(session).toHaveAttribute("data-session", "active");
      await expect(page.locator("[data-elapsed]")).toHaveText("18:12");
      await expect(page.locator("[data-rest]")).toHaveText("01:18");
      await expect(page.locator('.working-set[data-done="true"]')).toHaveCount(
        1,
      );
      const sets = page.locator(".working-set");
      for (const [i, state] of [
        "done",
        "current",
        "future",
        "future",
      ].entries())
        await expect(sets.nth(i)).toHaveAttribute("data-state", state);
      const edit = sets.nth(1).locator(".edit-line");
      await expect(edit).toHaveAccessibleName(new RegExp(t.set + " 2"));
      await layout(page, info, "active", user);
      for (const [width, height] of [
        [390, 664],
        [393, 727],
      ] as const) {
        const name = `short-${theme}-${locale}-${width}x${height}`;
        await page.setViewportSize({ width, height });
        await page.evaluate(() => window.scrollTo(0, 0));
        await capture(page, `test-results/training/${name}`, { width, height });
        await checkCurrent(page, name);
        if (width === 390) await audit(page, info, name);
      }
      await expect(page.locator('.record-status [role="status"]')).toHaveText(
        locale === "ru" ? "Синхронизировано" : "Synced",
        { timeout: 900 },
      );

      await edit.click();
      await expect(dialog).toHaveAccessibleName(t.set + " 2");
      await expect(dialog.locator('[name="weight"]')).toHaveValue("80");
      await expect(dialog.locator('[name="reps"]')).toHaveValue("8");
      await layout(page, info, "set", user);
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
      await expect(edit).toBeFocused();

      active = workout("paused", title);
      await page.reload();
      await expect(session).toHaveAttribute("data-session", "paused");
      await expect(session).toContainText(t.pausedInfo);
      await expect(page.locator("[data-pause]")).toHaveAccessibleName(t.resume);
      await expect(page.locator("[data-elapsed]")).toHaveText("18:12");
      await expect(page.locator("[data-rest]")).toHaveText("01:18");
      await expect(edit).toBeDisabled();
      await expect(page.locator("[data-add-set]")).toBeDisabled();
      await layout(page, info, "paused", user);
      expect(errors).toEqual([]);
    });
  }
}

test("T02 · compare working sets after a warm-up without shifting skipped slots", async ({
  page,
}) => {
  const viewport = { width: 390, height: 844 };
  await prepare(page, profile, viewport);
  const previous = workout("completed", "Жим лёжа", "2026-12-10T07:45:00Z");
  const active = workout("active", "Жим лёжа");
  const before = previous.data.entries[0]!.sets;
  Object.assign(before[0]!, { kind: "warmup", weight: 20, reps: 10 });
  Object.assign(before[1]!, { weight: 50, reps: 8 });
  Object.assign(before[2]!, { weight: 50, reps: 7 });
  before.splice(3);
  const work = active.data.entries[0]!.sets;
  work.splice(2);
  for (const set of work)
    Object.assign(set, { weight: 50, reps: 8, done: false });
  active.data.restUntil = null;
  await page.route(endpoint, (route) =>
    route.fulfill({
      json: { userId: profile.id, history: [previous], active },
    }),
  );
  await page.goto("/#workout");
  const cells = page.locator(".working-set .edit-line [data-previous]");
  await expect(cells.first()).toBeVisible();
  await capture(page, "test-results/training/compare-dark-ru-390", viewport);
  expect(await cells.allTextContents()).toEqual(["50 кг × 8", "50 кг × 7"]);
  before[1]!.done = false;
  previous.revision++;
  await page.reload();
  await expect(cells).toHaveText(["—", "50 кг × 7"]);
});

test("training · loading, 503 and successful retry", async ({ page }) => {
  await prepare(page, profile);
  const pending = Promise.withResolvers<void>();
  let calls = 0;
  await page.route(endpoint, async (route) => {
    if (route.request().method() !== "GET")
      return route.fulfill({ status: 405 });
    if (++calls === 1) {
      await pending.promise;
      return route.fulfill({ status: 503 });
    }
    return route.fulfill({
      json: { userId: profile.id, history: [], active: null },
    });
  });
  await page.goto("/#workout");
  const main = page.getByRole("main");
  const t = workoutText.ru;
  try {
    await expect(main.getByRole("status")).toHaveText(t.loading);
    await expect(main.locator("[data-start]")).toHaveCount(0);
  } finally {
    pending.resolve();
  }
  await expect(main.getByRole("alert")).toContainText(t.failed);
  await main.getByRole("button", { name: t.again, exact: true }).click();
  await expect(main.locator("[data-start]")).toBeEnabled();
  await expect(main.getByRole("alert")).toHaveCount(0);
  expect(calls).toBe(2);
});

test("T06 · an edit may only refer to an earlier workout", async ({ page }) => {
  const viewport = { width: 390, height: 844 };
  const history = [
    workout("completed", "День C", "2026-12-10T07:45:00Z"),
    workout("completed", "День B", "2026-12-06T09:00:00Z"),
    workout("completed", "День A", "2026-12-03T09:00:00Z"),
  ];
  for (const [index, s] of history.entries()) {
    const sets = s.data.entries[0]!.sets;
    for (const set of sets) set.weight = [80, 70, 60][index]!;
    if (index === 1) sets.splice(1);
  }
  await prepare(page, profile, viewport);
  await page.route(endpoint, (route) =>
    route.fulfill({ json: { userId: profile.id, history, active: null } }),
  );
  await page.goto("/#workout");
  await page.locator(".history-row").filter({ hasText: "День B" }).click();
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Исправить", exact: true })
    .click();
  const row = page.locator(".working-set .edit-line").first();
  await expect(row.locator("strong")).toContainText("70");
  if (process.env.ENIX_SHOTS === "1") {
    await row.evaluate(async (el) => {
      await document.fonts.ready;
      el.scrollIntoView({ block: "center" });
    });
  }
  await capture(
    page,
    "test-results/training/revise-prior-dark-ru-390",
    viewport,
    true,
  );
  await expect(row.locator("[data-previous]")).toContainText("60");
});
for (const lang of ["ru", "en"] as const) {
  test("A03 · sample limit and original date · " + lang, async ({ page }) => {
    const theme = lang === "ru" ? "dark" : "light";
    const width = lang === "ru" ? 390 : 1440;
    const viewport = { width, height: width === 390 ? 844 : 900 };
    const history = Array.from({ length: 50 }, (_, i) =>
      workout(
        "completed",
        "A — 50",
        new Date(
          Date.parse("2026-12-11T20:00:00Z") - i * 3600000,
        ).toISOString(),
        "America/Los_Angeles",
      ),
    );
    await prepare(page, { ...profile, locale: lang, theme }, viewport);
    await page.route("**/api/v1/programs", (r) =>
      r.fulfill({ json: { userId: profile.id, programs: [] } }),
    );
    await page.route(endpoint, (route) =>
      route.fulfill({ json: { userId: profile.id, history, active: null } }),
    );
    await page.goto("/#home");
    await expect(page.locator(".last-workout")).toBeVisible();
    await expect(page.locator("[data-home-start=free]")).toBeEnabled();
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    await capture(
      page,
      `test-results/training/sample-week-${theme}-${lang}-${width}`,
      viewport,
      true,
    );
    await expect(page.locator(".account-week p")).toContainText(
      lang === "ru" ? "последних 50" : "last 50",
    );
    const date = page.locator(".last-workout time");
    await expect(date).toHaveAttribute("datetime", "2026-12-11");
    await expect(date).toHaveText(lang === "ru" ? /11 дек/ : /Dec 11/);
  });
}
