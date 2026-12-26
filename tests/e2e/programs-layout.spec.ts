import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { randomUUID } from "node:crypto";
import type { Library, PlanSlot, Profile, ProgramView } from "@enix/api-client";
import { template } from "../../apps/web/app/programs/model";
import { todayInZone } from "../../apps/web/app/programs/schedule";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";
import { scheduleText } from "../../packages/i18n/schedule";
import { programText } from "../../packages/i18n/programs";

test.use({ serviceWorkers: "block", reducedMotion: "reduce" });
test.describe.configure({ mode: "parallel", timeout: 100_000 });
const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
type Screen =
  | "list"
  | "detail"
  | "move"
  | "builder"
  | "day"
  | "picker"
  | "empty"
  | "loading"
  | "error";

function fixture(profile: Profile, library: Library, now: Date): ProgramView {
  const plan = template(profile, library, "body");
  const block = plan.blocks[0]!;
  const ru = profile.locale === "ru";
  plan.name = ru ? "Силовой сплит" : "Strength split";
  block.priorities = ["quads", "chest"];
  block.days[0]!.name = ru ? "A · Ноги и грудь" : "A · Legs and chest";
  block.days[1]!.name = ru ? "B · Корпус и ноги" : "B · Core and legs";
  block.weeks[3] = { weightDeltaPct: -15, deload: true };
  const exercise = library.exercises.find((item) => item.media === "goblet")!;
  const item = block.days[0]!.items[0]!;
  item.alternativeId = item.exerciseId;
  item.exerciseId = exercise.id;
  item.strategy = "double";
  Object.assign(item.sets[0]!, { kind: "warmup", weight: 12.5 });
  Object.assign(item.sets[1]!, { weight: 25, rir: 2, rpe: 8 });

  // Place the next session on the upcoming Monday in the program's own zone.
  const today = new Date(todayInZone(plan.timeZone, now) + "T00:00:00Z");
  const start =
    today.getTime() + (((8 - today.getUTCDay()) % 7) - 21) * 86400000;
  const dateAt = (offset: number) =>
    new Date(start + offset * 86400000).toISOString().slice(0, 10);
  plan.startOn = dateAt(0);
  const slots: PlanSlot[] = [];
  for (const [week] of block.weeks.entries()) {
    for (const day of block.days) {
      const date = dateAt(week * 7 + day.weekday! - 1);
      const status =
        week === 3 ? "pending" : slots.length === 2 ? "skipped" : "done";
      slots.push({
        id: randomUUID(),
        ordinal: slots.length + 1,
        blockId: block.id,
        dayId: day.id,
        week: week + 1,
        date,
        originalDate: date,
        status,
        sessionId: status === "done" ? randomUUID() : null,
      });
    }
  }
  return {
    id: randomUUID(),
    revision: 8,
    version: 2,
    plan,
    slots,
    next: slots.find((slot) => slot.status === "pending")!,
  };
}

async function prepare(page: Page, user: Profile) {
  const now = new Date();
  await page.clock.setFixedTime(now);
  const userId = user.id;
  const library: Library = {
    userId,
    exercises: catalog.map((exercise) => ({ ...exercise, custom: false })),
    gyms: [],
    notes: [],
  };
  const program = fixture(user, library, now);
  const responses = new Map<string, unknown>([
    ["/api/v1/profile", user],
    ["/api/v1/library", library],
    ["/api/v1/programs", { userId, programs: [program] }],
    ["/api/v1/engine", { userId, mode: "manual", revision: 0, cards: [] }],
    ["/api/v1/training", { userId, active: null, history: [] }],
  ]);
  await page.route("**/api/**", (route) => {
    const request = route.request();
    const body = responses.get(new URL(request.url()).pathname);
    return route.fulfill(
      request.method() !== "GET"
        ? { status: 405 }
        : body
          ? { json: body }
          : { status: 404 },
    );
  });
  return program;
}

async function audit(page: Page, info: TestInfo, label: string) {
  const { violations, incomplete } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  await info.attach("axe-" + label + ".json", {
    contentType: "application/json",
    body: JSON.stringify({ violations, incomplete }, null, 2),
  });
  expect
    .soft(
      violations.flatMap(({ id, helpUrl, nodes }) =>
        nodes.map(
          ({ target, failureSummary }) =>
            `${id} · ${target} · ${failureSummary} · ${helpUrl}`,
        ),
      ),
      label,
    )
    .toEqual([]);
}

async function layout(
  page: Page,
  info: TestInfo,
  user: Profile,
  screen: Screen,
) {
  const { locale, theme } = user;
  const app = page.locator('[data-account="plans"]');
  await expect(app).toHaveAttribute("lang", locale);
  await expect(app).toHaveAttribute("data-theme", theme);
  await expect(app.locator("h1")).toHaveText(/\S/);
  const modal = ["move", "day", "picker"].includes(screen);
  const dialog = page.getByRole("dialog");
  if (modal) {
    await expect(dialog).toHaveAccessibleName(/\S/);
    const overlay = page.locator(".enix-shade").filter({ has: dialog });
    await expect(overlay).toHaveAttribute("lang", locale);
    await expect(overlay).toHaveAttribute("data-theme", theme);
    await expect(
      dialog.locator(
        screen === "picker" ? "[data-builder-search]" : ".sheet-head button",
      ),
    ).toBeFocused();
  } else {
    await expect(dialog).toHaveCount(0);
    await expect(app.locator("h1")).toBeFocused();
  }
  for (const [width, height] of sizes) {
    const label = `${screen}-${theme}-${locale}-${width}`;
    await test.step(label, async () => {
      await page.setViewportSize({ width, height });
      await page.mouse.move(0, 0);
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
        for (const motion of document.querySelectorAll(
          ".pb-thumb .motion.compact",
        )) {
          const box = motion.parentElement!.getBoundingClientRect();
          const item = motion.getBoundingClientRect();
          if (
            item.left < box.left - 1 ||
            item.right > box.right + 1 ||
            item.top < box.top - 1 ||
            item.bottom > box.bottom + 1
          ) {
            issues.push(
              "cropped motion " +
                item.width +
                "×" +
                item.height +
                " in " +
                box.width +
                "×" +
                box.height,
            );
            break;
          }
        }
        if (doc.scrollWidth > doc.clientWidth)
          issues.push(
            "document +" + (doc.scrollWidth - doc.clientWidth) + "px",
          );
        const box = dialog?.getBoundingClientRect();
        if (box && (box.top < -1 || box.bottom > doc.clientHeight + 1))
          issues.push("dialog outside viewport");
        for (const node of document.querySelectorAll(
          '.program-screen :is(h1,h2,h3,.panel,.book-card,.book-template,[data-slot],[data-slot-detail],li[data-goal]), [role="dialog"], [role="dialog"] :is(h2,h3,.pb-goal,.pb-item,[data-builder-pick]), .schedule-change',
        )) {
          if (!node.getClientRects().length) continue;
          const bounds = node !== dialog && dialog?.contains(node) ? box : null;
          const { left, right } = node.getBoundingClientRect();
          if (
            left < (bounds?.left ?? 0) - 1 ||
            right > (bounds?.right ?? doc.clientWidth) + 1 ||
            node.scrollWidth > node.clientWidth + 1 ||
            (node !== dialog &&
              getComputedStyle(node).overflowY === "hidden" &&
              node.scrollHeight > node.clientHeight + 1)
          )
            issues.push(
              `${node.tagName}.${node.className} · ${node.textContent?.trim().slice(0, 60)}`,
            );
        }
        return issues;
      });
      expect.soft(overflow, label).toEqual([]);
      if (process.env.ENIX_SHOTS === "1" && (width === 390 || width === 1440))
        await page.screenshot({
          path: `test-results/programs/${label}.png`,
          animations: "disabled",
          fullPage: false,
        });
      if (
        (width === 390 && locale === "ru" && theme === "dark") ||
        (width === 1440 && locale === "en" && theme === "light")
      )
        await audit(page, info, label);
    });
  }
}

for (const locale of ["ru", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`programs · ${locale} · ${theme}`, async ({ page }, info) => {
      const errors: string[] = [];
      page.on("pageerror", (error) => errors.push(error.name));
      const user: Profile = {
        id: randomUUID(),
        displayName: "Alex",
        email: "alex@example.invalid",
        locale,
        theme,
        unit: locale === "ru" ? "kg" : "lb",
        timeZone: "Asia/Irkutsk",
        onboarded: true,
        entitlements: {
          tier: "pro",
          pro: true,
          trainer: false,
          expiresAt: null,
        },
      };
      const program = await prepare(page, user);
      const text = programText[locale];
      let release!: () => void;
      const delayed = new Promise<void>((resolve) => {
        release = resolve;
      });
      let first = true;
      await page.route(
        "**/api/v1/programs",
        async (route) => {
          if (first) {
            first = false;
            await delayed;
            return route.fulfill({ status: 503 });
          }
          return route.fulfill({ json: { userId: user.id, programs: [] } });
        },
        { times: 2 },
      );
      await page.goto("/#plans");
      await expect(page.getByText(text.loading, { exact: true })).toBeVisible();
      try {
        await layout(page, info, user, "loading");
      } finally {
        release();
      }
      await expect(page.getByText(text.unavailable)).toBeVisible();
      await layout(page, info, user, "error");
      await page.getByRole("button", { name: text.retry, exact: true }).click();
      const featured = page.locator(".book-empty[data-featured]");
      await expect(
        featured.getByRole("heading", { name: text.threeDays }),
      ).toBeVisible();
      await expect(
        featured.locator('[data-template="threeDays"]'),
      ).toBeEnabled();
      await expect(featured.locator("[data-new-program]")).toBeEnabled();
      await layout(page, info, user, "empty");
      const goal = program.plan.blocks[0]!.days[0]!.items[0]!.sets[1]!;
      const t = scheduleText[locale];
      await page.reload();
      const card = page.locator("[data-open-program]");
      await expect(card).toHaveCount(1);
      await layout(page, info, user, "list");
      await card.click();
      const week = page.locator("[data-week-index]");
      const target = page.locator(`[data-goal="${goal.id}"]`);
      await expect(week).toHaveValue("4");
      await expect(page.locator("[data-deload]")).toHaveText(t.deload);
      await expect(target).toContainText(
        (21.25).toLocaleString(locale) + " " + t[user.unit],
      );
      await expect(target).toContainText("RIR 2 · RPE 8");
      await expect(page.locator("[data-start-plan]")).toBeEnabled();
      await layout(page, info, user, "detail");
      await week.selectOption("3");
      await expect(page.locator("[data-deload]")).toHaveCount(0);
      await expect(page.locator("[data-start-plan]")).toHaveCount(0);
      await expect(target).toContainText("25 " + t[user.unit]);
      await page.locator("[data-next-plan]").click();
      await page.locator("[data-move-slot]").click();
      await expect(page.locator('[name="date"]')).toHaveValue(
        program.next!.date!,
      );
      await layout(page, info, user, "move");
      await page.keyboard.press("Escape");
      await page.locator("[data-edit-plan]").click();
      const day = page.locator('[data-builder-day="0"]');
      await expect(day).toBeVisible();
      await layout(page, info, user, "builder");
      await day.click();
      await expect(page.locator("[data-builder-editor]")).toBeVisible();
      await layout(page, info, user, "day");
      await page.locator("[data-builder-add-item]").click();
      await expect(page.locator("[data-builder-pick]")).toHaveCount(
        catalog.length,
      );
      await layout(page, info, user, "picker");
      await expect(
        page.locator(".pb-thumb .motion.compact").first(),
      ).toBeVisible();
      expect(errors).toEqual([]);
    });
  }
}
