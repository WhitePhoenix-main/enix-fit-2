import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { example } from "../fixtures/engine";
import { engineText } from "../../packages/i18n/engine";
import { adjustmentText } from "../../packages/i18n/adjustment";
import type { EngineCommand, Profile } from "@enix/api-client";
test.use({
  serviceWorkers: "block",
  reducedMotion: "reduce",
  actionTimeout: 8000,
});
test.describe.configure({ mode: "parallel", timeout: 100000 });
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
          window.scrollTo({ top, behavior: "instant" });
          await new Promise<void>((ok) =>
            requestAnimationFrame(() => requestAnimationFrame(() => ok())),
          );
          const issues: string[] = [];
          const doc = document.documentElement;
          if (doc.scrollWidth > doc.clientWidth) issues.push("document");
          for (const item of document.querySelectorAll(
            "[data-engine-panel], [data-engine-panel] :is(button,h2,h3,h4,label,p,article,li,fieldset,dl,dd,strong),[data-accepted-targets],.once-actions,.schedule-actions",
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
          path: "test-results/engine/" + label + ".png",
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
    test("engine · " + locale + " · " + theme, async ({ page }, info) => {
      const { profile, library, program, engine, card } = example(
        locale,
        theme,
      );
      const failures: string[] = [];
      page.on("pageerror", (err) => failures.push(err.message));
      library.gyms[0]!.name =
        locale === "ru"
          ? "Тренировочный зал на набережной · Стойки и свободные веса"
          : "Riverside training centre · Free weights and squat racks";
      const userId = profile.id;
      const commands: EngineCommand[] = [];
      const data = new Map<string, unknown>([
        ["/api/v1/profile", profile],
        ["/api/v1/library", library],
        ["/api/v1/programs", { userId, programs: [program] }],
        ["/api/v1/training", { userId, active: null, history: [] }],
        ["/api/v1/auth/csrf", { id: userId, token: "fixture" }],
      ]);
      let release!: () => void;
      const delayed = new Promise<void>((resolve) => {
        release = resolve;
      });
      let tries = 0;
      await page.route("**/api/**", async (route) => {
        const req = route.request(),
          path = new URL(req.url()).pathname;
        if (path === "/api/v1/engine") {
          if (++tries === 1) {
            await delayed;
            return route.fulfill({ status: 503 });
          }
          return route.fulfill({ json: engine });
        }
        if (path === "/api/v1/engine/operations") {
          const cmd = req.postDataJSON() as EngineCommand;
          commands.push(cmd);
          if (commands.length === 1) return route.abort("failed");
          return route.fulfill({
            json: {
              ...engine,
              revision: 2,
              cards: [
                {
                  ...card,
                  decision: "accepted",
                  acceptedWeight: card.result.proposedWeight,
                },
              ],
            },
          });
        }
        return data.has(path)
          ? route.fulfill({ json: data.get(path) })
          : route.fulfill({ status: 404 });
      });
      await page.goto("/#plans");
      await page.locator("[data-open-program]").click();
      await page.locator("[data-open-engine]").click();
      const panel = page.locator("[data-engine-panel]");
      await expect(panel.locator("h2")).toBeFocused();
      await expect(panel).toContainText(engineText[locale].loading);
      try {
        await audit(page, info, profile, "loading", "[data-engine-panel]");
      } finally {
        release();
      }
      await expect(panel).toContainText(adjustmentText[locale].unavailable);
      await audit(page, info, profile, "error", "[data-engine-panel]");
      await panel.locator("[data-engine-refresh]").click();
      const result = panel.locator("[data-engine-current]");
      await expect(result.locator("[data-engine-source]")).toHaveCount(2);
      await expect(result.locator("[data-engine-rule]")).toHaveText(
        "ENIX-PROG-01",
      );
      await panel
        .locator("[data-engine-gym]")
        .selectOption(library.gyms[0]!.id);
      await audit(page, info, profile, "controls", "[data-engine-panel]");
      await audit(page, info, profile, "suggestion", "[data-engine-current]");
      await audit(page, info, profile, "evidence", ".engine-evidence");
      await panel.locator("[data-engine-strategy]").selectOption("custom");
      await panel.locator("[data-engine-metric]").selectOption("minRir");
      await panel.locator("[data-engine-threshold]").fill("1.2");
      await panel.locator("[data-engine-evaluate]").click();
      await expect(panel.locator("[data-engine-threshold]")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      expect(commands).toHaveLength(0);
      await audit(page, info, profile, "custom", "[data-engine-strategy]");
      await expect(panel.locator("[data-engine-previous]")).toBeVisible();
      await expect(panel.locator("[data-engine-accept]")).toBeDisabled();
      await panel.locator("[data-engine-threshold]").fill("1.5");
      await panel.locator("[data-engine-restore]").click();
      await expect(panel.locator("[data-engine-strategy]")).toHaveValue(
        "double",
      );
      await expect(panel.locator("[data-engine-previous]")).toHaveCount(0);
      await panel.locator("[data-engine-accept]").click();
      await page.locator("[data-retry-decision]").click();
      await expect(page.locator("[data-accepted-targets]")).toBeVisible();
      expect(commands).toHaveLength(2);
      expect(commands[0]).toEqual(commands[1]);
      await audit(page, info, profile, "accepted", "[data-slot-detail]");
      expect(failures).toEqual([]);
    });
  }
