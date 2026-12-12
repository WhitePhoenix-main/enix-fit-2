import { AxeBuilder } from "@axe-core/playwright";
import { expect, test, type Page, type TestInfo } from "@playwright/test";
import type { Profile } from "@enix/api-client";
const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
export async function auditScreen(
  directory: string,
  inspect: string,
  page: Page,
  info: TestInfo,
  profile: Pick<Profile, "locale" | "theme">,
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
        .evaluate(async (el, query) => {
          await document.fonts.ready;
          const top = el.getBoundingClientRect().top + scrollY - 24;
          if (!el.closest("dialog"))
            window.scrollTo({ top, behavior: "instant" });
          await new Promise<void>((ok) =>
            requestAnimationFrame(() => requestAnimationFrame(() => ok())),
          );
          const issues: string[] = [];
          const doc = document.documentElement;
          if (doc.scrollWidth > doc.clientWidth) issues.push("document");
          for (const item of document.querySelectorAll(query)) {
            if (!item.getClientRects().length) continue;
            const box = item.getBoundingClientRect();
            if (item instanceof SVGTextElement && item.ownerSVGElement) {
              const frame = item.ownerSVGElement.getBoundingClientRect();
              if (
                box.left < frame.left - 1 ||
                box.right > frame.right + 1 ||
                box.top < frame.top - 1 ||
                box.bottom > frame.bottom + 1
              )
                issues.push("SVG text outside plot: " + item.textContent);
              continue;
            }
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
        }, inspect);
      expect.soft(problems, label).toEqual([]);
      if (process.env.ENIX_SHOTS === "1" && (width === 390 || width === 1440))
        await page.screenshot({
          path: "test-results/" + directory + "/" + label + ".png",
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
