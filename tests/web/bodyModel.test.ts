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
      expect(text).toContain(measureText(book.goals[0]!, locale, "kg"));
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
