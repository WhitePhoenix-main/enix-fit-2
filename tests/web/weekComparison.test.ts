import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { analyticsText } from "@enix/i18n";
import { WeekComparison } from "../../apps/web/app/billing/WeekComparison";

it.each(["ru", "en"] as const)(
  "%s shows a labelled example of two seven-day Pro reports, with no plan actions",
  (locale) => {
    const html = renderToStaticMarkup(
      createElement(WeekComparison, { locale }),
    );
    const t = analyticsText[locale];
    expect(html).toContain("data-week-example");
    expect(html).toContain(locale === "ru" ? "Пример" : "Example");
    expect(html).toContain("Pro");
    expect(html).toContain(
      locale === "ru" ? "Сравнение недель" : "Weekly comparison",
    );
    expect(html).toContain(locale === "ru" ? "1–7 июня" : "Jun 1–7");
    expect(html).toContain(locale === "ru" ? "8–14 июня" : "Jun 8–14");
    for (const label of [t.sessions, t.withoutPauses, t.working])
      expect(html).toContain(label);
    expect(html).not.toMatch(
      /<(?:button|a|form|input|img|iframe|script)\b|(?:href|src|onclick)=|[₽$€]/i,
    );
    expect(html).toContain("<table aria-label=");
    expect(html.match(/<th scope="col"/g)).toHaveLength(3);
    expect(html.match(/<th scope="row"/g)).toHaveLength(3);
  },
);

it.each(["ru", "en"] as const)(
  "%s provides exact text equivalents for each pair of bars with the time unit",
  (locale) => {
    const html = renderToStaticMarkup(
      createElement(WeekComparison, { locale }),
    );
    const minute = locale === "ru" ? " мин" : " min";
    for (const [metric, earlier, later, suffix] of [
      ["sessions", 2, 3, ""],
      ["withoutPauses", 80, 110, minute],
      ["working", 16, 21, ""],
    ] as const) {
      const row = html
        .split(`data-week-metric="${metric}"`)[1]!
        .split("</tr>")[0]!;
      const text = [...row.matchAll(/<strong>([^<]+)<\/strong>/g)].map(
        (match) => match[1],
      );
      expect(text).toEqual([earlier + suffix, later + suffix]);
      const bars = [...row.matchAll(/width:([\d.]+)%/g)].map((match) =>
        Number(match[1]),
      );
      expect(bars).toHaveLength(2);
      expect(bars[0]).toBeCloseTo((100 * earlier) / later);
      expect(bars[1]).toBe(100);
      expect(row.match(/aria-hidden="true"/g)).toHaveLength(2);
    }
  },
);
