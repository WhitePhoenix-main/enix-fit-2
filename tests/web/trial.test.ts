import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { Entry, Frame } from "../../apps/web/site/Frame";
import { Trial, TrialSummary } from "../../apps/web/site/Trial";

function render(lang: "ru" | "en", children: ReactNode) {
  return renderToStaticMarkup(
    createElement(Frame, { lang, page: "home", children }),
  );
}

for (const lang of ["ru", "en"] as const) {
  test(
    lang +
      " the completed trial can open a fresh plan with display preferences alone",
    () => {
      const markup = render(lang, createElement(Entry, { action: "plan" }));
      expect(markup).toContain(
        'data-entry="plan" href="/?lang=' + lang + '&amp;theme=dark#plans/new"',
      );
      expect(markup).toContain(
        lang === "ru" ? "Создать свой план" : "Create my plan",
      );
    },
  );
  test(lang + " an empty trial has no suggested target or plan action", () => {
    const markup = render(lang, createElement(Trial, { lang }));
    expect(markup).toMatch(/data-volume[^>]*>0 /);
    expect(markup).toContain("data-try-save");
    expect(markup).not.toContain("data-try-progression");
    expect(markup).not.toContain('data-entry="plan"');
  });
  for (const unit of ["kg", "lb"] as const) {
    const show = (sets: { weight: number; reps: number }[]) =>
      render(lang, createElement(TrialSummary, { lang, unit, sets }));
    const metric = unit === "kg";
    const ru = lang === "ru";
    const suffix = metric && ru ? "кг" : unit;
    const sample = { weight: metric ? 60 : 135, reps: 8 };
    const volume = (n: number) => n.toLocaleString(lang) + " " + suffix;
    test(
      lang +
        " " +
        unit +
        " keeps the first two sets separate from any progression decision",
      () => {
        for (const count of [1, 2]) {
          const html = show(Array(count).fill(sample));
          expect(html).toContain(volume(sample.weight * sample.reps * count));
          expect(html).not.toContain("data-try-progression");
          expect(html).not.toContain('data-entry="plan"');
        }
      },
    );
    test(
      lang +
        " " +
        unit +
        " visitor volume and the two-workout illustration have independent inputs",
      () => {
        const standard = show([sample, sample, sample]);
        const variable = { weight: metric ? 62.5 : 140, reps: 7 };
        const edited = show([sample, variable, variable]);
        expect(standard).toContain(volume(metric ? 1440 : 3240));
        expect(edited).toContain(volume(metric ? 1355 : 3040));
        const progression = (html: string) =>
          html.match(/<section [^>]*data-try-progression.*?<\/section>/)?.[0];
        const example = progression(edited)!;
        expect(example).toBeTruthy();
        expect(example).toBe(progression(standard));
        expect(example.match(/data-try-session="[12]"/g)).toHaveLength(2);
        const session = metric ? "50 " + suffix : "110 lb";
        expect(example.split(session + " · 2 × 8")).toHaveLength(3);
        expect(example).toMatch(/data-try-source[^>]*>[^<]*DP-B[^<]*6–8/);
        const increment = metric ? (ru ? "+2,5" : "+2.5") : "+5";
        const next = metric ? (ru ? "52,5" : "52.5") : "115";
        expect(example).toContain(increment + " " + suffix);
        expect(example).toContain(next + " " + suffix + " · 2 × 6");
        expect(edited.indexOf("data-volume")).toBeLessThan(
          edited.indexOf("data-try-progression"),
        );
        expect(edited.indexOf("data-try-progression")).toBeLessThan(
          edited.indexOf('data-entry="plan"'),
        );
        expect(edited).toContain(
          'data-entry="plan" href="/?lang=' +
            lang +
            '&amp;theme=dark#plans/new"',
        );
      },
    );
  }
}
