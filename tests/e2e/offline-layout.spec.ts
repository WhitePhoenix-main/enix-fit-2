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
