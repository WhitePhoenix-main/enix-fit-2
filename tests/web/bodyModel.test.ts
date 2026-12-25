import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { BodyBook, BodyEntry, Profile } from "@enix/api-client";
import { bodyText } from "../../packages/i18n/body";
import { Measurements } from "../../apps/web/app/body/Measurements";
import {
  beginForm,
  chartData,
  commandFor,
  comparable,
  dateText,
  difference,
  displayUnit,
  failureOf,
  measureText,
  metricName,
  number,
  parseAmount,
  readingAxis,
  timeline,
  units,
  validate,
  validDate,
  type Unit,
} from "../../apps/web/app/body/bodyModel";

const id = () => crypto.randomUUID();

test("exact mixed-unit matches do not create a false gain or loss", () => {
  const a = { unit: "in" as const, value: 10.2 },
    b = { unit: "cm" as const, value: 25.908 };
  expect(difference(a, b, "cm", "en")).toBe("0 cm");
  expect(difference(b, a, "in", "en")).toBe("0 in");
  // 10.013 in equals 25.43302 cm, a genuine small change from 25.433 cm.
  expect(
    difference({ ...a, value: 10.013 }, { ...b, value: 25.433 }, "cm", "en"),
  ).toContain("< 0.0001 cm");
});

test("the English weight chart keeps leading digits and uses aligned ticks", () => {
  const amounts = [72, 72.7, 72.1, 71.8, 72.15, 71.9, 71.8, 71.5].map((value) =>
    comparable({ value, unit: "kg" }, "lb"),
  );
  amounts.push(158.125);
  const axis = readingAxis(
    amounts.map((amount) => ({ amount, date: "" })),
    "lb",
    "en",
  );
  expect(axis.ticks).toEqual([157, 158, 159, 160, 161]);
  expect(axis.domain).toEqual([157, 161]);
  expect(axis.width).toBeGreaterThanOrEqual(44);
});
test("axes cover the largest legal values and use distinct ticks for narrow ranges", () => {
  const pairs: [Unit, Unit][] = [
    ["kg", "lb"],
    ["lb", "kg"],
    ["cm", "in"],
    ["in", "cm"],
    ["percent", "percent"],
  ];
  for (const [from, to] of pairs) {
    const max = from === "percent" ? 100 : 9999.999;
    for (const list of [
      [max],
      [max - 0.001, max],
      [0.001, 0.002],
      [0.001, max],
      [0.001],
    ]) {
      for (const target of [from, to]) {
        const data = list.map((value) => ({
          amount: comparable({ value, unit: from }, target),
          date: "",
        }));
        for (const lang of ["ru", "en"] as const) {
          const { ticks, domain, width } = readingAxis(data, target, lang);
          expect(domain[0]).toBeGreaterThanOrEqual(0);
          expect(ticks.length).toBeGreaterThanOrEqual(2);
          expect(ticks.length).toBeLessThanOrEqual(7);
          for (const row of data) {
            expect(row.amount).toBeGreaterThanOrEqual(domain[0]);
            expect(row.amount).toBeLessThanOrEqual(domain[1]);
          }
          const labels = ticks.map((n) => number(n, lang));
          expect(new Set(labels).size).toBe(labels.length);
          for (const label of labels)
            expect(width).toBeGreaterThanOrEqual(label.length * 8 + 20);
          for (let i = 2; i < ticks.length; i++)
            expect(ticks[i]! - ticks[i - 1]!).toBeCloseTo(
              ticks[1]! - ticks[0]!,
              9,
            );
        }
      }
    }
  }
});
test("percent domains include zero and 100 without negative or excess ticks", () => {
  for (const values of [[0], [0, 100], [99.999, 100], [100]]) {
    const data = values.map((amount) => ({ amount, date: "" }));
    const { domain } = readingAxis(
      [...data, { amount: null, date: "" }],
      "percent",
      "ru",
    );
    expect(domain[0]).toBeGreaterThanOrEqual(0);
    expect(domain[1]).toBeLessThanOrEqual(100);
    expect(domain[0]).toBeLessThan(domain[1]);
    expect(domain[0]).toBeLessThanOrEqual(Math.min(...values));
    expect(domain[1]).toBeGreaterThanOrEqual(Math.max(...values));
  }
});
const profile: Profile = {
  id: id(),
  displayName: "Sample",
  email: "sample@example.invalid",
  theme: "dark",
  locale: "ru",
  unit: "kg",
  timeZone: "Asia/Irkutsk",
  onboarded: true,
};
const key = id(),
  today = "2026-03-10";
const entry: BodyEntry = {
  id: id(),
  date: "2026-03-08",
  metric: "weight",
  unit: "lb",
  value: 165,
};
const second: BodyEntry = {
  id: id(),
  date: "2026-03-09",
  metric: "weight",
  unit: "kg",
  value: 74.25,
};
const length: BodyEntry = {
  id: id(),
  date: entry.date,
  metric: key,
  unit: "in",
  value: 30,
};
const book: BodyBook = {
  userId: profile.id,
  revision: 9,
  metrics: [{ key, name: "Обхват талии" }],
  entries: [length, second, entry],
  goals: [{ metric: "weight", value: 162.875, unit: "lb" }],
  photos: [],
  photosEnabled: false,
};
const base = beginForm("addEntry", book, profile, "weight", today);

test("the summary rounds once, keeping the recorded pounds, exact calculation, chart and editor independent", () => {
  const first: BodyEntry = { ...entry, unit: "kg", value: 72 };
  const last: BodyEntry = { ...second, unit: "lb", value: 158.125 };
  const source: BodyBook = {
    ...book,
    entries: [last, first],
    goals: [{ metric: "weight", unit: "kg", value: 70 }],
  };
  const html = renderToStaticMarkup(
    createElement(Measurements, {
      book: source,
      profile,
      metric: "weight",
      saved: false,
      open: () => {},
      change: () => {},
    }),
  );
  expect(html).toMatch(/data-body-current[^>]*>71,7 кг</);
  expect(html).toMatch(/data-body-delta[^>]*>−0,3 кг</);
  expect(html).toMatch(/data-body-remaining[^>]*>−1,7 кг</);
  expect(html).toContain("data-body-details-toggle");
  expect(html).toContain("data-body-goal-toggle");
  expect(html).toContain("71,72429350625 кг");
  expect(html).toContain("−0,27570649375 кг");
  expect(html).toContain("−1,72429350625 кг");
  expect(html).toMatch(/data-body-original[^>]*>158,125 lb</);
  expect(html).toMatch(/data-body-converted[^>]*>71,7243 кг</);
  expect(chartData([last], "kg")[0]?.amount).toBe(71.72429350625);
  const edit = beginForm("editEntry", source, profile, "weight", today, last);
  expect(edit).toMatchObject({ value: "158,125", unit: "lb" });
  expect(validate(edit, source).values).toMatchObject({
    value: 158.125,
    unit: "lb",
  });
});
test("summary changes use the unrounded endpoints and decimal half steps", () => {
  const a = { ...second, value: 71.55 };
  const b = { ...second, value: 71.4 };
  expect(difference(a, b, "kg", "en", "summary")).toBe("+0.2 kg");
  expect(difference(b, a, "kg", "ru", "summary")).toBe("−0,2 кг");
  const start = { ...second, value: 71.449 };
  const end = { ...second, value: 71.451 };
  expect(measureText(start, "en", "kg", "summary")).toBe("71.4 kg");
  expect(measureText(end, "en", "kg", "summary")).toBe("71.5 kg");
  expect(difference(end, start, "kg", "en", "summary")).toBe("↑ < 0.1 kg");
  expect(difference(start, end, "kg", "ru", "summary")).toBe("↓ < 0,1 кг");
  expect(difference(end, start, "kg", "en", "detail")).toBe("+0.002 kg");
  expect(difference(start, start, "kg", "ru", "summary")).toBe("0 кг");
});
test("details show exact conversions and mark repeating divisions in the profile unit", () => {
  expect(measureText({ ...second, value: 72 }, "en", "lb", "detail")).toBe(
    "≈ 158.73282877311 lb",
  );
  expect(measureText({ ...length, value: 11.625 }, "ru", "cm", "detail")).toBe(
    "29,5275 см",
  );
  expect(measureText({ unit: "cm", value: 30.246 }, "en", "in", "detail")).toBe(
    "≈ 11.90787401575 in",
  );
  expect(measureText({ unit: "cm", value: 2.54 }, "en", "in", "detail")).toBe(
    "1 in",
  );
  const cm = { unit: "cm" as const, value: 25.433 };
  const inches = { ...length, value: 10.013 };
  expect(difference(inches, cm, "cm", "ru", "detail")).toBe("+0,00002 см");
  expect(difference(inches, cm, "in", "en", "detail")).toBe(
    "≈ +0.00000787402 in",
  );
  expect(
    difference(
      { ...length, value: 10.2 },
      { ...cm, value: 25.908 },
      "in",
      "en",
      "detail",
    ),
  ).toBe("0 in");
});
test("a tiny reading is distinct from a recorded zero or a gap", () => {
  const zero: BodyEntry = {
    ...entry,
    metric: "fat",
    unit: "percent",
    value: 0,
  };
  const small = { ...zero, id: id(), date: today, value: 0.001 };
  expect(measureText(zero, "en", "percent", "summary")).toBe("0 %");
  expect(measureText(small, "ru", "percent", "summary")).toBe("< 0,1 %");
  expect(difference(small, zero, "percent", "ru", "detail")).toBe(
    "+0,001 п. п.",
  );
  expect(difference(zero, small, "percent", "en", "summary")).toBe(
    "↓ < 0.1 pp",
  );
  expect(
    chartData([zero, small], "percent").map((point) => point.amount),
  ).toEqual([0, null, 0.001]);
});
test("exact arithmetic also covers the smallest and largest accepted source amounts", () => {
  const tiny = { ...entry, value: 0.001 };
  const large = { ...entry, value: 9999.999 };
  expect(measureText(tiny, "en", "kg", "detail")).toBe("0.00045359237 kg");
  expect(measureText(large, "en", "kg", "detail")).toBe("4,535.92324640763 kg");
  expect(difference(large, tiny, "kg", "en", "detail")).toBe(
    "+4,535.92279281526 kg",
  );
  expect(measureText({ ...entry, value: 5000 }, "en", "kg")).toBe(
    "2,267.9619 kg",
  );
  expect(() => difference(tiny, length, "kg", "en", "detail")).toThrow(
    RangeError,
  );
});

test("source amounts use the international pound and inch without intermediate rounding", () => {
  expect(comparable(entry, "kg")).toBeCloseTo(74.84274105, 10);
  expect(measureText(entry, "ru", "kg")).toBe("74,8427 кг");
  expect(measureText(length, "en", "cm")).toBe("76.2 cm");
  expect(comparable({ value: 2.54, unit: "cm" }, "in")).toBe(1);
  expect(comparable({ value: 1, unit: "kg" }, "lb")).toBeCloseTo(
    2.2046226218487757,
    12,
  );
  expect(comparable({ value: 0, unit: "percent" }, "percent")).toBe(0);
  expect(() => comparable(entry, "cm")).toThrow(RangeError);
});
test("small and large amounts can be converted back without changing the source", () => {
  for (const value of [0.001, 1.005, 987.654, 9999.999]) {
    const kg = comparable({ unit: "lb", value }, "kg");
    expect(comparable({ unit: "kg", value: kg }, "lb")).toBeCloseTo(value, 10);
    const inches = comparable({ unit: "cm", value }, "in");
    expect(comparable({ unit: "in", value: inches }, "cm")).toBeCloseTo(
      value,
      10,
    );
  }
});
test("profile preferences affect display and defaults but never edit the recorded unit", () => {
  expect(displayUnit("fat", "kg")).toBe("percent");
  expect(displayUnit("weight", "lb")).toBe("lb");
  expect(displayUnit(key, "lb")).toBe("in");
  expect(displayUnit(key, "kg")).toBe("cm");
  expect(units(key)).toEqual(["cm", "in"]);
  expect(units("fat")).toEqual(["percent"]);
  expect(metricName(book, key, "en")).toBe("Обхват талии");
  expect(
    beginForm("editEntry", book, profile, "weight", today, entry),
  ).toMatchObject({ date: entry.date, value: "165", unit: "lb" });
  const edit = beginForm("editEntry", book, profile, key, today, {
    ...length,
    value: 1024.125,
  });
  expect(edit.value).toBe("1024,125");
  expect(validate(edit, book).values).toMatchObject({
    unit: "in",
    value: 1024.125,
  });
});
test("a goal uses the original weight in its editor and saves without a date", () => {
  const edit = beginForm("setGoal", book, profile, "weight", today);
  expect(edit).toMatchObject({ unit: "lb", value: "162,875" });
  expect(validate(edit, book).values).toEqual({
    action: "setGoal",
    baseRevision: 9,
    id: null,
    metric: "weight",
    name: null,
    date: null,
    value: 162.875,
    unit: "lb",
  });
  expect(
    validate({ ...edit, metric: "fat", value: "0", unit: "percent" }, book)
      .values?.value,
  ).toBe(0);
});
test("changes use original precision and percentage points", () => {
  expect(difference(second, entry, "kg", "en")).toBe("−0.5927 kg");
  expect(
    difference(
      { unit: "percent", value: 20.55 },
      { unit: "percent", value: 19.1 },
      "percent",
      "en",
    ),
  ).toBe("+1.45 pp");
  expect(difference(second, second, "kg", "ru")).toBe("0 кг");
});
test("mixed measurements are sorted independently, with explicit breaks across missing dates", () => {
  const later = { ...second, id: id(), date: "2026-03-22" };
  const original = [...book.entries, later];
  const rows = timeline(original, "weight");
  expect(rows).toEqual([entry, second, later]);
  expect(original[0]).toBe(length);
  const chart = chartData(rows, "kg");
  expect(chart).toHaveLength(4);
  expect(chart[0]?.amount).toBeCloseTo(74.84274105, 10);
  expect(chart[2]).toEqual({ amount: null, date: "" });
  expect(chart.filter((r) => r.amount !== null).map((r) => r.date)).toEqual(
    rows.map((r) => r.date),
  );
  expect(chartData([], "kg")).toEqual([]);
});
test("civil dates validate leap days and do not shift by browser time zone", () => {
  for (const date of ["1970-01-01", "2024-02-29", "9998-12-31"])
    expect(validDate(date)).toBe(true);
  for (const date of [
    "",
    "1969-12-31",
    "2024-04-31",
    "2025-02-29",
    "2023-1-2",
    "9999-01-01",
  ])
    expect(validDate(date)).toBe(false);
  expect(dateText("2024-03-01", "en")).toBe("Mar 1, 2024");
  expect(
    validate({ ...base, date: "2026-02-29", value: "22" }, book).error,
  ).toBe("date");
});
test("numeric entry accepts decimal separators and rejects lossy or ambiguous input", () => {
  for (const sample of [".001", ",001", "0.001", " 0,001 "])
    expect(parseAmount(sample, false)).toBe(0.001);
  expect(parseAmount("9999,999", false)).toBe(9999.999);
  for (const sample of [
    "",
    " ",
    "0",
    "-1",
    "1.0000",
    "0,0001",
    "2.",
    "2,3.4",
    "1e2",
    "0x20",
    "NaN",
    "10000",
    "7 0",
    "1 000,5",
  ])
    expect(parseAmount(sample, false)).toBeNull();
  for (const sample of ["0", "0.000", "100", "100,00"])
    expect(parseAmount(sample, true)).not.toBeNull();
  for (const sample of ["100.001", "-0.01", "99.9999"])
    expect(parseAmount(sample, true)).toBeNull();
});
test("validation considers date uniqueness per metric and ignores the edited row itself", () => {
  expect(validate({ ...base, date: entry.date, value: "80" }, book).error).toBe(
    "duplicateDay",
  );
  const edit = beginForm("editEntry", book, profile, "weight", today, entry);
  expect(validate(edit, book).error).toBeNull();
  expect(validate({ ...edit, date: second.date }, book).error).toBe(
    "duplicateDay",
  );
  expect(validate({ ...edit, metric: key, unit: "cm" }, book).error).toBe(
    "conflict",
  );
  expect(
    validate(
      {
        ...base,
        date: entry.date,
        metric: "fat",
        unit: "percent",
        value: "11,5",
      },
      book,
    ).error,
  ).toBeNull();
  expect(validate({ ...base, value: "80", unit: "cm" }, book).error).toBe(
    "invalid",
  );
});
test("commands require the original book revision and carry only applicable fields", () => {
  const result = validate({ ...base, value: "74.015" }, book);
  expect(result.values).toEqual({
    action: "addEntry",
    baseRevision: 9,
    id: null,
    name: null,
    metric: "weight",
    date: today,
    value: 74.015,
    unit: "kg",
  });
  expect(
    validate({ ...base, value: "74.015" }, { ...book, revision: 10 }).error,
  ).toBe("conflict");
  const saved = commandFor(result.values!);
  expect(saved.operationId).toBeTruthy();
  expect(commandFor(result.values!).operationId).not.toBe(saved.operationId);
  expect(saved).toMatchObject(result.values!);
});
test("removing one entry cannot clear the goal and clearing a goal cannot delete entries", () => {
  const remove = beginForm(
    "removeEntry",
    book,
    profile,
    "weight",
    today,
    second,
  );
  expect(validate(remove, book).values).toEqual({
    action: "removeEntry",
    id: second.id,
    baseRevision: 9,
    metric: null,
    date: null,
    value: null,
    name: null,
    unit: null,
  });
  expect(validate({ ...remove, id: id() }, book).error).toBe("conflict");
  const clear = beginForm("clearGoal", book, profile, "weight", today);
  expect(validate(clear, book).values).toEqual({
    action: "clearGoal",
    id: null,
    baseRevision: 9,
    metric: "weight",
    date: null,
    value: null,
    name: null,
    unit: null,
  });
  expect(validate({ ...clear, metric: key }, book).error).toBe("conflict");
});
test("custom metrics use trimmed names and enforce uniqueness, control and count limits", () => {
  const create = beginForm("addMetric", book, profile, "weight", today);
  const build = (name: string) => validate({ ...create, name }, book);
  expect(build("  Бедро  ").values).toEqual({
    action: "addMetric",
    baseRevision: 9,
    id: null,
    name: "Бедро",
    metric: null,
    date: null,
    value: null,
    unit: null,
  });
  expect(build(" ОБХВАТ ТАЛИИ ").error).toBe("duplicateMetric");
  expect(build("x".repeat(48)).error).toBeNull();
  for (const input of [" ", "", "A\nB", "tab\tinside", "x".repeat(49)])
    expect(build(input).error).toBe("name");
  expect(
    validate(
      { ...create, name: "Other" },
      { ...book, metrics: Array(50).fill(book.metrics[0]) },
    ).error,
  ).toBe("metricLimit");
});
test("access failures, concurrent edits, duplicates and retryable failures remain distinct", () => {
  for (const status of [401, 403]) expect(failureOf(status)).toBe("access");
  expect(failureOf(409, "actor_changed")).toBe("access");
  expect(failureOf(409, "duplicate_day")).toBe("duplicateDay");
  expect(failureOf(409, "duplicate_metric")).toBe("duplicateMetric");
  expect(failureOf(409, "metric_limit")).toBe("metricLimit");
  for (const status of [404, 409])
    expect(failureOf(status, "stale_revision")).toBe("conflict");
  expect(failureOf(429)).toBe("busy");
  expect(failureOf(503)).toBe("unconfirmed");
});
for (const locale of ["ru", "en"] as const) {
  const render = (metric: string, source: BodyBook = book) =>
    renderToStaticMarkup(
      createElement(Measurements, {
        book: source,
        profile: { ...profile, locale },
        metric,
        saved: false,
        open: () => {},
        change: () => {},
      }),
    );
  test(
    locale +
      " history offers a text alternative and keeps both units without another metric's values",
    () => {
      const text = render("weight");
      expect(text).toContain("data-body-chart");
      expect(text).toContain("data-body-history");
      expect(text).toContain("165 lb");
      expect(text).toContain(measureText(entry, locale, "kg"));
      expect(text).toContain(measureText(book.goals[0]!, locale));
      expect(text).toContain(
        locale === "ru" ? "73,87885726375 кг" : "73.87885726375 kg",
      );
      expect(text).not.toContain(length.id);
    },
  );
  test(
    locale +
      " no readings means no invented chart, while zero is a valid body-fat reading",
    () => {
      const html = render("fat");
      expect(html).toContain(bodyText[locale].empty);
      expect(html).not.toContain("data-body-chart");
      const recorded = render("fat", {
        ...book,
        entries: [{ ...entry, unit: "percent", metric: "fat", value: 0 }],
      });
      expect(recorded).toContain("0 %");
      expect(recorded).toContain("data-body-chart");
    },
  );
  test(
    locale + " a zero goal is visible without inventing a comparison",
    () => {
      const source: BodyBook = {
        ...book,
        goals: [{ metric: "fat", value: 0, unit: "percent" }],
        entries: [],
      };
      const goalOnly = render("fat", source);
      expect(goalOnly).toMatch(/data-body-goal[^>]*>0 %</);
      expect(goalOnly).not.toContain("data-body-current");
      expect(goalOnly).not.toContain("data-body-remaining");
      expect(goalOnly).not.toContain("data-body-details-toggle");
      const fat: BodyEntry = {
        ...entry,
        metric: "fat",
        unit: "percent",
        value: 0,
      };
      const recorded = render("fat", { ...source, entries: [fat] });
      expect(recorded).toMatch(/data-body-current[^>]*>0 %</);
      expect(recorded).toContain("0 " + bodyText[locale].points);
      expect(recorded).not.toContain("data-body-delta");
      const repeat = render("fat", {
        ...source,
        entries: [fat, { ...fat, id: id(), date: today }],
      });
      expect(repeat).toContain("data-body-delta");
      expect(repeat).toContain("data-body-detail-delta");
      expect(repeat).toContain("data-body-detail-remaining");
    },
  );
  test(
    locale +
      " history beyond twenty entries remains available and the latest value stays accurate",
    () => {
      const many = {
        ...book,
        entries: Array.from({ length: 25 }, (_, i) => ({
          ...entry,
          id: id(),
          unit: "kg" as const,
          value: i + 10,
          date: "2026-01-" + String(i + 1).padStart(2, "0"),
        })),
      };
      const text = render("weight", many);
      expect(text).toContain("data-body-more");
      expect(text).toContain(bodyText[locale].history + " · 25");
      expect(text).toContain(measureText(many.entries.at(-1)!, locale));
    },
  );
}
