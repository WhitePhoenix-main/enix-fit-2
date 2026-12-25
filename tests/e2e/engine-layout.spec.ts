import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { example } from "../fixtures/engine";
import { capture } from "./capture";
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
            "[data-engine-panel], [data-engine-panel] :is(button,h2,h3,h4,label,p,article,li,fieldset,dl,dd,strong,summary),[data-accepted-targets],.once-actions,.schedule-actions",
          )) {
            if (!item.getClientRects().length) continue;
            const box = item.getBoundingClientRect();
            if (
              item.matches(
                "[data-engine-accept],[data-engine-reject],[data-engine-settings],[data-engine-details],[data-engine-evaluate],[data-engine-gym-setup]",
              ) &&
              (box.width < 44 || box.height < 44)
            )
              issues.push("Small control · " + item.textContent?.trim());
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
      if (view === "suggestion") {
        const accept = page.locator(
          "[data-engine-current] [data-engine-accept]",
        );
        await expect(accept).toBeInViewport({ ratio: 0.99 });
        const reachable = await accept.evaluate((button) => {
          const box = button.getBoundingClientRect();
          return [box.top + 4, box.bottom - 4].every((y) =>
            button.contains(
              document.elementFromPoint(box.left + box.width / 2, y),
            ),
          );
        });
        expect
          .soft(reachable, label + " · decision covered by navigation")
          .toBe(true);
      }
      if (process.env.ENIX_SHOTS === "1" && (width === 390 || width === 1440))
        await capture(page, "test-results/engine/" + label, { width, height });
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
      const settings = panel.locator("[data-engine-settings]");
      const details = result.locator("[data-engine-details]");
      await expect(result.locator("[data-engine-target]")).toContainText(
        locale === "ru" ? "52,5 кг × 6" : "115 lb × 6",
      );
      await expect(result.locator("[data-engine-accept]")).toBeEnabled();
      await expect(result.locator("[data-engine-reject]")).toBeEnabled();
      await expect(details).toHaveAttribute("aria-expanded", "false");
      await expect(settings).toHaveAttribute("aria-expanded", "false");
      await audit(page, info, profile, "suggestion", "[data-engine-current]");
      await details.press("Enter");
      await expect(details).toHaveAttribute("aria-expanded", "true");
      await expect(result.locator("[data-engine-source]")).toHaveCount(2);
      await expect(result.locator("[data-counted=true]")).toHaveCount(2);
      await expect(result.locator("[data-engine-rule]")).toHaveText(
        "ENIX-PROG-02",
      );
      await audit(page, info, profile, "evidence", ".engine-evidence");
      await details.press("Space");
      await expect(details).toHaveAttribute("aria-expanded", "false");
      await settings.press("Enter");
      await expect(settings).toHaveAttribute("aria-expanded", "true");
      await expect(panel.locator("[data-engine-gym]")).toHaveValue(
        library.gyms[0]!.id,
      );
      await audit(page, info, profile, "controls", "[data-engine-settings]");
      await panel.locator("[data-engine-strategy]").selectOption("custom");
      await panel.locator("[data-engine-metric]").selectOption("minRir");
      await panel.locator("[data-engine-threshold]").fill("1.2");
      await panel.locator("[data-engine-evaluate]").click();
      await expect(panel.locator("[data-engine-threshold]")).toHaveAttribute(
        "aria-invalid",
        "true",
      );
      await expect(panel.locator("[data-engine-threshold]")).toBeFocused();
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
      await expect(panel.locator("[data-engine-accept]")).toBeEnabled();
      await panel.locator("[data-engine-accept]").click();
      await page.locator("[data-retry-decision]").click();
      await expect(page.locator("[data-accepted-targets]")).toBeVisible();
      expect(commands).toHaveLength(2);
      expect(commands[0]).toEqual(commands[1]);
      expect(commands[0]).toMatchObject({
        action: "accept",
        cardId: card.id,
        weight: null,
      });
      await audit(page, info, profile, "accepted", "[data-slot-detail]");
      expect(failures).toEqual([]);
    });

    test(
      "engine · consent for the next personal weight · " +
        locale +
        " · " +
        theme,
      async ({ page }, info) => {
        const { profile, library, program, engine, card } = example(
          locale,
          theme,
        );
        const userId = profile.id;
        card.sessionId = crypto.randomUUID();
        card.decision = "applied";
        card.acceptedWeight = card.result.proposedWeight;
        card.baseline = {
          status: "available",
          sessionRevision: 7,
          programVersion: program.version,
        };
        card.reference = { ...card.reference, slotId: crypto.randomUUID() };
        const data = new Map<string, unknown>([
          ["/api/v1/profile", profile],
          ["/api/v1/library", library],
          ["/api/v1/programs", { userId, programs: [program] }],
          ["/api/v1/training", { userId, active: null, history: [] }],
          ["/api/v1/engine", engine],
        ]);
        const writes: string[] = [];
        await page.route("**/api/**", (route) => {
          const request = route.request();
          if (request.method() !== "GET") writes.push(request.method());
          const path = new URL(request.url()).pathname;
          return data.has(path)
            ? route.fulfill({ json: data.get(path) })
            : route.fulfill({ status: 404 });
        });
        await page.goto("/#plans");
        await page.locator("[data-open-program]").click();
        const open = page.locator("[data-open-base]");
        await expect(open).toBeEnabled();
        await audit(page, info, profile, "base", "[data-base]");
        await open.click();
        const dialog = page.getByRole("dialog");
        await expect(dialog).toHaveAccessibleName(
          engineText[locale].baseQuestion,
        );
        for (const [width, height] of sizes) {
          await page.setViewportSize({ width, height });
          await expect(dialog.locator("[data-confirm-base]")).toBeInViewport();
          expect(
            await dialog.evaluate((el) => el.scrollWidth - el.clientWidth),
          ).toBeLessThanOrEqual(1);
          if ([390, 1440].includes(width))
            await capture(
              page,
              `test-results/engine/confirm-base-${theme}-${locale}-${width}`,
              { width, height },
            );
        }
        await page.keyboard.press("Escape");
        await expect(open).toBeFocused();
        await open.click();
        await dialog.locator("[data-cancel-base]").click();
        await expect(dialog).toHaveCount(0);

        // A second tab saved a fresh version while this one still shows v1.
        card.baseline.status = "saved";
        card.baseline.programVersion++;
        await page.locator("[data-open-engine]").click();
        const refresh = page.locator("[data-engine-refresh]");
        await refresh.click();
        await expect(
          page.getByText(engineText[locale].newVersion),
        ).toBeVisible();
        await expect(page.locator("[data-start-plan]")).toBeDisabled();
        await expect(refresh).toBeEnabled();
        program.version++;
        program.revision++;
        await refresh.click();
        await expect(page.locator("[data-start-plan]")).toBeEnabled();
        await expect(page.locator('[data-base="saved"]')).toBeVisible();
        expect(writes).toEqual([]);
      },
    );
  }
