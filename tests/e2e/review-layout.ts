import { AxeBuilder } from "@axe-core/playwright";
import {
  expect,
  test,
  type Locator,
  type Page,
  type TestInfo,
} from "@playwright/test";
import { capture } from "./capture";

export const sizes = [
  [360, 800],
  [390, 844],
  [430, 932],
  [768, 1024],
  [1280, 800],
  [1440, 900],
  [1920, 1080],
] as const;
export const styles = [
  { locale: "ru", theme: "dark", unit: "kg" },
  { locale: "en", theme: "light", unit: "lb" },
  { locale: "ru", theme: "light", unit: "kg" },
  { locale: "en", theme: "dark", unit: "lb" },
] as const;
export type Style = (typeof styles)[number];
type Setup = {
  page: Page;
  info: TestInfo;
  style: Style;
  group: string;
};
type Screen = {
  root: Locator;
  anchor?: Locator;
  controls?: string;
  full?: boolean;
  onSize?: (width: number, height: number) => Promise<void>;
};

export function reviewMatrix({
  page,
  info,
  group,
  style: { locale, theme },
}: Setup) {
  return async (
    name: string,
    { root, anchor, controls, full, onSize }: Screen,
  ) => {
    await expect(root).toBeVisible();
    for (const [width, height] of sizes) {
      const label = [name, theme, locale, width].join("-");
      await test.step(label, async () => {
        await page.setViewportSize({ width, height });
        await page.mouse.move(0, 0);
        await root.evaluate((el) => {
          if (el.matches('[role="dialog"]')) el.scrollTop = 0;
          else window.scrollTo({ top: 0, behavior: "instant" });
        });
        if (anchor)
          await anchor.evaluate((el) =>
            el.scrollIntoView({ block: "center", behavior: "instant" }),
          );
        if (onSize) await onSize(width, height);
        await capture(
          page,
          "test-results/" + group + "/" + label,
          { width, height },
          !!full && [390, 1440].includes(width),
        );
        const layout = await root.evaluate((el, actions) => {
          const issues: string[] = [];
          if (document.documentElement.scrollWidth > innerWidth)
            issues.push("document");
          const all = [
            el,
            ...el.querySelectorAll(
              "h1,h2,h3,h4,label,button,a,p,summary,dl,dd,section,fieldset,figure,li,ol,ul" +
                (actions ? "," + actions : ""),
            ),
          ];
          for (const node of all) {
            if (!node.getClientRects().length) continue;
            const r = node.getBoundingClientRect();
            const style = getComputedStyle(node);
            if (
              style.visibility === "hidden" ||
              node.closest("[hidden]") ||
              node.matches(".sr-only")
            )
              continue;
            const hint =
              (node.getAttribute("class") ?? node.tagName) +
              " · " +
              node.textContent?.trim().slice(0, 65);
            if (
              r.left < -1 ||
              r.right > innerWidth + 1 ||
              (style.display !== "inline" &&
                style.overflowX === "visible" &&
                node.scrollWidth > node.clientWidth + 2)
            )
              issues.push("overflow " + hint);
            if (
              actions &&
              node.matches(actions) &&
              (r.width < 43.95 || r.height < 43.95)
            )
              issues.push("control " + r.width + "×" + r.height + " " + hint);
          }
          return issues;
        }, controls ?? "");
        expect.soft(layout, label).toEqual([]);
        if (
          (locale === "ru" && theme === "dark" && width === 390) ||
          (locale === "en" && theme === "light" && width === 1440)
        ) {
          const { violations, incomplete } = await new AxeBuilder({ page })
            .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"])
            .analyze();
          await info.attach(label + "-axe.json", {
            body: JSON.stringify({ violations, incomplete }),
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
  };
}
