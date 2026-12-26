import { capture } from "./capture";
import { checkCurrent } from "./current-set";
import { reviewMatrix, styles } from "./review-layout";
import { offlineText } from "../../packages/i18n/offline";
import { workout, profile } from "./training-fixture";
import { AxeBuilder } from "@axe-core/playwright";
import { randomUUID } from "node:crypto";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { Profile } from "@enix/api-client";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";

test.use({
  serviceWorkers: "allow",
  reducedMotion: "reduce",
  trace: "off",
  screenshot: "off",
  video: "off",
});
test.describe.configure({ mode: "parallel", timeout: 90_000 });

const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
const screens = {
  setup: "[data-setup-offline]",
  ready: "[data-sync]",
  unlock: "[data-unlock]",
};

async function mockAccount(
  page: Page,
  profile: Profile,
  disconnected = () => false,
) {
  const signedIn = Date.now();
  const userId = profile.id;
  await page.context().route("**/api/**", (route) => {
    if (disconnected()) return route.abort("internetdisconnected");
    const request = route.request();
    if (request.method() !== "GET") return route.fulfill({ status: 405 });
    switch (new URL(request.url()).pathname) {
      case "/api/v1/profile":
        return route.fulfill({ json: profile });
      case "/api/v1/library":
        return route.fulfill({
          json: {
            userId,
            exercises: catalog.map((exercise) => ({
              ...exercise,
              custom: false,
            })),
            notes: [],
            gyms: [],
          },
        });
      case "/api/v1/training":
        return route.fulfill({ json: { userId, active: null, history: [] } });
      case "/api/v1/programs":
        return route.fulfill({ json: { userId, programs: [] } });
      case "/api/v1/engine":
        return route.fulfill({
          json: { userId, revision: 0, mode: "manual", cards: [] },
        });
      case "/api/v1/offline/access":
        return route.fulfill({
          json: {
            userId,
            signedInAt: new Date(signedIn).toISOString(),
            validUntil: new Date(signedIn + 24 * 60 * 60 * 1000).toISOString(),
            serverTime: new Date().toISOString(),
          },
        });
      default:
        return route.fulfill({ status: 404 });
    }
  });
}

async function audit(page: Page, info: TestInfo, label: string) {
  const { violations, incomplete } = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
    .analyze();
  // Keep the actionable selectors, omit captured HTML and form values.
  const summarize = (items: typeof violations) =>
    items.flatMap(({ id, helpUrl, nodes }) =>
      nodes.map(({ target, failureSummary }) => ({
        id,
        target,
        failureSummary,
        helpUrl,
      })),
    );
  const issues = summarize(violations);
  await info.attach(`axe-${label}.json`, {
    contentType: "application/json",
    body: JSON.stringify(
      { violations: issues, incomplete: summarize(incomplete) },
      null,
      2,
    ),
  });
  expect.soft(issues, label).toEqual([]);
}

async function layout(
  page: Page,
  info: TestInfo,
  screen: keyof typeof screens,
  user: Profile,
) {
  const selector = screens[screen];
  const section = page.locator(selector);
  await expect(section).toBeVisible();
  const { locale, theme } = user;
  expect(
    await section.evaluate((el) => [
      el.closest("[lang]")?.getAttribute("lang"),
      el.closest("[data-theme]")?.getAttribute("data-theme"),
    ]),
  ).toEqual([locale, theme]);
  // Screenshots and axe run only when no phrase is present in any form.
  expect(
    await page.evaluate(() =>
      Array.from(
        document.querySelectorAll<HTMLInputElement>(
          'input[type="password"], input[name=passphrase], input[name=repeatPhrase]',
        ),
      ).every((input) => input.value === ""),
    ),
  ).toBe(true);
  for (const [width, height] of sizes) {
    const label = `${screen}-${theme}-${locale}-${width}`;
    await test.step(label, async () => {
      await page.setViewportSize({ width, height });
      await page.mouse.move(0, 0);
      const overflow = await section.evaluate(async (panel) => {
        await document.fonts.ready;
        window.scrollTo({ top: 0, behavior: "instant" });
        if (panel.matches("[data-setup-offline]"))
          (panel.closest(".device-panel") ?? panel).scrollIntoView({
            block: "center",
            behavior: "instant",
          });
        await new Promise<void>((resolve) =>
          requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
        );
        const doc = document.documentElement;
        const issues: string[] = [];
        if (doc.scrollWidth > doc.clientWidth)
          issues.push(
            "document +" + (doc.scrollWidth - doc.clientWidth) + "px",
          );
        for (const el of [
          panel,
          ...document.querySelectorAll(
            "main :is(h1,h2,h3), .device-panel, .device-panel :is(button,input,label,p), [data-sync] :is(button,span)",
          ),
        ]) {
          const box = el.getBoundingClientRect();
          if (
            box.left < -1 ||
            box.right > doc.clientWidth + 1 ||
            el.scrollWidth > el.clientWidth + 1 ||
            (getComputedStyle(el).overflowY === "hidden" &&
              el.scrollHeight > el.clientHeight + 1)
          )
            issues.push(el.tagName + "." + el.className);
        }
        return issues;
      });
      expect.soft(overflow, label).toEqual([]);
      await expect(section).toBeInViewport();
      if (process.env.ENIX_SHOTS === "1" && [390, 1440].includes(width)) {
        await page.screenshot({
          path: `test-results/offline/${label}.png`,
          animations: "disabled",
        });
      }
      if (width === 390) await audit(page, info, label);
    });
  }
}

for (const locale of ["ru", "en"] as const) {
  for (const theme of ["dark", "light"] as const) {
    test(`offline setup, sync and unlock · ${locale} · ${theme}`, async ({
      page,
    }, info) => {
      const user: Profile = {
        id: "11111111-2222-4333-8444-555555555555",
        email: "alex@example.invalid",
        displayName: "Alex",
        locale,
        theme,
        unit: locale === "ru" ? "kg" : "lb",
        timeZone: "Asia/Irkutsk",
        onboarded: true,
      };
      const faults: string[] = [];
      page.on("pageerror", (error) => faults.push(error.name));
      await mockAccount(page, user);
      await page.goto("/#profile");
      await page.locator("[data-enable-offline]").click();
      await layout(page, info, "setup", user);
      // The ephemeral value never crosses the browser boundary or Playwright logs.
      await page.evaluate(() => {
        const phrase = crypto.randomUUID();
        const set = Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        )!.set!;
        for (const name of ["passphrase", "repeatPhrase"]) {
          const input = document.querySelector<HTMLInputElement>(
            `[name="${name}"]`,
          )!;
          set.call(input, phrase);
          input.dispatchEvent(new Event("input", { bubbles: true }));
        }
      });
      await page.locator("[data-create-vault]").click();
      await expect(page.locator("[data-device-ready]")).toBeVisible({
        timeout: 35_000,
      });
      await page.locator('[data-section="workout"]').click();
      await expect(page.locator("[data-start]")).toBeEnabled();
      await layout(page, info, "ready", user);
      await page.reload();
      await layout(page, info, "unlock", user);
      expect(faults).toEqual([]);
    });
  }
}

test("S01 · offline mobile shell keeps encrypted sets across windows with synthetic GETs", async ({
  page,
  context,
  hasTouch,
}) => {
  let offline = false;
  await mockAccount(
    page,
    {
      id: "11111111-2222-4333-8444-555555555555",
      displayName: "Саша",
      email: "alex@example.invalid",
      locale: "ru",
      theme: "dark",
      unit: "kg",
      timeZone: "Asia/Irkutsk",
      onboarded: true,
    },
    () => offline,
  );
  const phrase = randomUUID();
  await page.goto("/#profile");
  await page.locator("[data-enable-offline]").click();
  await page.locator("[name=passphrase]").fill(phrase);
  await page.locator("[name=repeatPhrase]").fill(phrase);
  await page.locator("[data-create-vault]").click();
  await expect(page.locator("[data-device-ready]")).toBeVisible({
    timeout: 35000,
  });
  await page.locator("[data-section=workout]").click();
  await expect(page.locator("[data-sync]")).toHaveAttribute(
    "data-sync",
    "ready",
  );
  await page.evaluate(async () => {
    await document.fonts.ready;
  });
  offline = true;
  await context.setOffline(true);
  await page.locator("[data-start]").click();
  await page.locator("[data-add-exercise]").click();
  await page
    .locator(".picker-list .exercise-row")
    .filter({ hasText: "Жим штанги лёжа" })
    .click();
  await page.locator(".working-set .edit-line").click();
  const form = page.getByRole("dialog");
  await form.locator("[name=weight]").fill("72,5");
  await form.locator("[name=reps]").fill("8");
  await form.locator("[type=submit]").click();
  await expect(page.locator("[data-sync]")).toHaveAttribute(
    "data-pending",
    "3",
  );
  await page.close();
  const restored = await context.newPage();
  await restored.goto("/#workout", { waitUntil: "domcontentloaded" });
  await restored.locator("[name=passphrase]").fill(phrase);
  const unlock = restored.locator("[data-unlock]");
  if (hasTouch) await unlock.tap();
  else await unlock.click();
  await expect(restored.locator(".working-set")).toContainText("72,5 кг × 8");
  await expect(restored.locator("[data-sync]")).toHaveAttribute(
    "data-pending",
    "3",
  );
  expect(
    await restored.evaluate(async () => {
      const loaded = await Promise.all(
        ["Manrope Variable", "Roboto Condensed Variable"].map((name) =>
          document.fonts.load('600 18px "' + name + '"', "Тренировка Log"),
        ),
      );
      return (
        !navigator.onLine &&
        !!navigator.serviceWorker.controller &&
        loaded.every(
          (group) =>
            group.length > 0 && group.every((font) => font.status === "loaded"),
        ) &&
        document.documentElement.scrollWidth <= innerWidth
      );
    }),
  ).toBe(true);
});

// Use the actual encrypted store and uploader. Only the API replies are fixtures.
// The first write runs out of space. The retry stays offline until a server edit
// arrives on the same row, alongside a warm-up and other, unchanged exercises.
for (const style of styles) {
  test(
    "R08 · sync states and a named choice · " +
      style.locale +
      " · " +
      style.theme,
    async ({ page, context }, info) => {
      const { locale, unit } = style,
        ru = locale === "ru";
      const text = offlineText[locale];
      const user = { ...profile, ...style };
      const date = "2026-12-26T10:18:12.000Z";
      const until = "2026-12-27T10:00:00.000Z";
      await page.clock.setFixedTime(new Date(date));
      const local = workout(
        "active",
        ru
          ? "Силовая тренировка · первое занятие"
          : "Strength training · first workout",
        "2026-12-26T10:10:00.000Z",
      );
      local.unit = unit;
      local.data.restUntil = null;
      const bench = local.data.entries[0]!;
      bench.sets[0]!.kind = "warmup";
      bench.sets[0]!.weight = 20;
      bench.sets[1]!.weight = 30;
      const remote = structuredClone(local);
      remote.revision++;
      remote.data.entries[0]!.sets[1]!.weight = 60;
      let active = local;
      const errors: string[] = [];
      const calls: string[] = [];
      page.on("pageerror", (error) => errors.push(error.name));
      await mockAccount(page, user);
      await page.route("**/api/v1/offline/access", (route) =>
        route.fulfill({
          json: {
            userId: user.id,
            signedInAt: "2026-12-26T10:00:00.000Z",
            validUntil: until,
            serverTime: date,
          },
        }),
      );
      await page.route("**/api/v1/auth/csrf", (route) =>
        route.fulfill({ json: { id: user.id, token: "fixture" } }),
      );
      await page.route("**/api/v1/training", (route) =>
        route.fulfill({ json: { userId: user.id, active, history: [] } }),
      );
      await page.route("**/api/v1/training/" + local.id, (route) =>
        route.fulfill({ json: remote }),
      );
      await page.route("**/api/v1/training/operations", (route) => {
        calls.push(route.request().method());
        return route.fulfill({ status: 409, json: { code: "stale_revision" } });
      });
      const check = reviewMatrix({ page, info, group: "sync", style });
      await page.goto("/#home");
      const status = page.locator("[data-sync]");
      const access = page.locator("[data-home-offline]");
      await expect(access).toHaveAttribute("data-home-offline", "setup");
      await access.press("Enter");
      await expect(page).toHaveURL(/#profile\/device$/);
      await page.locator("[data-enable-offline]").click();
      const phrase = randomUUID();
      await page.locator("[name=passphrase]").fill(phrase);
      await page.locator("[name=repeatPhrase]").fill(phrase);
      await page.locator("[data-create-vault]").click();
      await expect(page.locator("[data-device-ready]")).toBeVisible({
        timeout: 35000,
      });
      await page.locator("nav [data-section=home]").click();
      await expect(page.locator("[name=passphrase]")).toHaveCount(0);
      await expect(access).toHaveAttribute("data-home-offline", "ready");
      await expect(access.locator("time")).toHaveAttribute("datetime", until);
      await expect(access).toContainText(text.until);
      await expect(status).toHaveAttribute("data-sync", "ready");
      await expect(status).toContainText(text.synced);
      await check("ready", {
        root: page.getByRole("main"),
        controls: "[data-home-offline],[data-home-resume]",
        onSize: async () => {
          await expect(access).toBeInViewport({ ratio: 1 });
          await expect(page.locator("[data-home-resume]")).toBeInViewport({
            ratio: 1,
          });
        },
      });
      await page.locator("[data-home-resume]").click();
      const draft = page.locator(".working-set").nth(1);
      await expect(draft).toContainText("30");
      await context.setOffline(true);
      await expect(status).toContainText(text.offline);
      await draft.locator(".edit-line").click();
      const sheet = page.getByRole("dialog");
      await sheet.locator("[name=weight]").fill("40");
      await page.evaluate(() => {
        const put = IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put = function (
          this: IDBObjectStore,
          value: unknown,
          key?: IDBValidKey,
        ) {
          if (this.name === "entries") {
            IDBObjectStore.prototype.put = put;
            throw new DOMException("Test quota", "QuotaExceededError");
          }
          return put.apply(this, key === undefined ? [value] : [value, key]);
        };
      });
      await sheet
        .getByRole("button", { name: ru ? "Черновик" : "Draft", exact: true })
        .click();
      const warning = page.getByRole("main").getByRole("alert");
      await expect(warning).toBeVisible();
      await expect(status).toHaveAttribute("data-pending", "0");
      await expect(draft).toContainText("30");
      await check("failed", {
        root: page.getByRole("main"),
        controls: '[role="alert"] button',
        onSize: async () =>
          await expect(warning.getByRole("button")).toBeInViewport({
            ratio: 1,
          }),
      });
      await expect
        .soft(status)
        .toContainText(ru ? "Не сохранено" : "Not saved", { timeout: 900 });
      await warning.getByRole("button").click();
      await expect(status).toHaveAttribute("data-pending", "1");
      await expect(status).toContainText(text.offline);
      await expect(status).not.toContainText(text.synced);
      await expect(draft).toContainText("40");
      await expect(warning).toHaveCount(0);
      expect(calls).toEqual([]);
      await check("queued", {
        root: page.getByRole("main"),
        controls: ".edit-line,.check-line",
      });
      for (const [width, height] of [
        [390, 664],
        [393, 727],
      ] as const) {
        const name = `queued-${style.theme}-${style.locale}-${width}x${height}`;
        await page.setViewportSize({ width, height });
        await page.evaluate(() => window.scrollTo(0, 0));
        await capture(page, `test-results/sync/${name}`, { width, height });
        await checkCurrent(page, name);
      }
      active = remote;
      await context.setOffline(false);
      await expect(status).toHaveAttribute("data-sync", "conflict", {
        timeout: 15000,
      });
      await status.getByRole("button").press("Enter");
      const choice = page.locator("[data-keep-remote]");
      const mine = page.locator("[data-keep-local]");
      const value = ru ? /60\s*кг.*сервер/i : /60\s*lb.*server/i;
      const own = ru ? /40\s*кг.*устройств/i : /40\s*lb.*device/i;
      await expect(page.locator(".conflict-version")).toHaveCount(2);
      await check("compare", { root: sheet, controls: "button" });
      await expect.soft(mine).toHaveAccessibleName(own, { timeout: 850 });
      await expect.soft(choice).toHaveAccessibleName(value, { timeout: 850 });
      await choice.press("Enter");
      const confirm = page.locator("[data-confirm-version]");
      await expect.soft(confirm).toHaveAccessibleName(value, { timeout: 850 });
      await check("confirm", { root: sheet, controls: "button" });
      await confirm.press("Enter");
      await expect(sheet).toHaveCount(0);
      await expect(status).toHaveAttribute("data-sync", "ready");
      await expect(status).toHaveAttribute("data-pending", "0");
      await expect(status).toContainText(text.synced);
      await expect(draft).toContainText("60");
      await check("synced", {
        root: page.getByRole("main"),
        controls: ".edit-line,.check-line",
      });
      expect(calls).toEqual(["POST"]);
      expect(errors).toEqual([]);
    },
  );
}
