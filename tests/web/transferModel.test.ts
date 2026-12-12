import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import type { ImportReport, ImportRequest, ImportSet } from "@enix/api-client";
import { scheduleText, transferText } from "@enix/i18n";
import { example } from "../fixtures/engine";
import { Matching, Report } from "../../apps/web/app/transfer/Report";
import {
  beginCommit,
  counts,
  dateLabel,
  decode,
  failureOf,
  maxBytes,
  remap,
  setText,
} from "../../apps/web/app/transfer/transferModel";

const id = () => crypto.randomUUID();
const date = "2025-01-03T22:01:02Z";
const row: ImportSet = {
  line: 2,
  exercise: "Press",
  weight: 45.359,
  reps: 9,
  warmup: false,
  durationSeconds: null,
  distanceMeters: null,
};
function preview(locale: "ru" | "en" = "ru") {
  const { profile, library } = example(locale);
  const input: ImportRequest = {
    timeZone: "Asia/Irkutsk",
    unit: profile.unit,
    csv: "synthetic,fixture",
    mappings: [{ name: "Press", exerciseId: library.exercises[0]!.id }],
  };
  const report: ImportReport = {
    userId: profile.id,
    previewId: "a".repeat(64),
    format: "fitnotes",
    unit: input.unit,
    timeZone: input.timeZone,
    movements: ["Press"],
    workouts: [
      {
        status: "ready",
        startedAt: date,
        line: 2,
        title: "<script>alert(1)</script>",
        sets: [row],
      },
      { status: "duplicate", startedAt: date, line: 3, title: "B", sets: [] },
      { status: "invalid", startedAt: null, line: 4, title: "", sets: [] },
    ],
    issues: [{ line: 4, code: "date" }],
  };
  return { input, report, library, profile };
}
test("CSV selection keeps source newlines, quoted commas and escaped quotes while decoding BOM and multibyte names", async () => {
  const csv = 'Name,Notes\r\n"Жим","One, ""two""\nnext"\r\n';
  for (const type of [
    "text/csv",
    "application/vnd.ms-excel",
    "",
    "text/plain",
    "application/octet-stream",
  ]) {
    const file = new File(["\uFEFF" + csv], "тренировки.CSV", { type });
    expect(await decode(file)).toEqual({
      file: { name: file.name, csv },
      error: null,
    });
  }
});
test("binary, invalid UTF-8, unreadable files, disguised images and blank files stay on the device", async () => {
  for (const file of [
    new File([new Uint8Array([0x41, 0x2c, 0xc3, 0x28])], "bad.csv"),
    new File(["a,b\0x"], "bad.csv"),
    new File(["a,b"], "bad.csv.exe"),
    new File(["text"], "bad.csv", { type: "image/png" }),
    new File(["%PDF-1.7"], "bad.csv"),
    new File(["PK\u0003\u0004"], "bad.csv"),
    {
      name: "error.csv",
      size: 5,
      type: "text/csv",
      arrayBuffer: () => Promise.reject(new Error()),
    },
  ])
    expect((await decode(file)).error).toBe("file");
  for (const data of ["", "\uFEFF", "\t \r\n"])
    expect((await decode(new File([data], "blank.csv"))).error).toBe("empty");
});
test("file limit counts UTF-8 bytes before decoding and blocks oversized data even if metadata is wrong", async () => {
  const exact = new File(["Ж".repeat(maxBytes / 2)], "exact.csv");
  expect((await decode(exact)).error).toBeNull();
  const large = new File([exact, "1"], "large.csv");
  expect((await decode(large)).error).toBe("size");
  expect(
    (
      await decode({
        name: large.name,
        type: "",
        size: 1,
        arrayBuffer: () => large.arrayBuffer(),
      })
    ).error,
  ).toBe("size");
});
test("mappings are explicit and use exact names, even if they look like object property names", () => {
  const a = id(),
    b = id();
  const rows = remap(remap([], "__proto__", a), "Press", b);
  const replacement = remap(rows, "__proto__", b);
  expect(rows[0]?.exerciseId).toBe(a);
  expect(replacement).toEqual([
    { name: "Press", exerciseId: b },
    { name: "__proto__", exerciseId: b },
  ]);
  expect(remap(replacement, "Press", "")).toEqual([
    { name: "__proto__", exerciseId: b },
  ]);
  expect(remap(rows, "press", a)).toHaveLength(3);
});
test("commit requires explicit confirmation, exact actor, matching settings and ready workouts", () => {
  const data = preview(),
    { input, report } = data;
  const user = report.userId;
  expect(counts(report)).toEqual({
    ready: 1,
    duplicate: 1,
    invalid: 1,
    imported: 0,
  });
  expect(beginCommit(user, null, true)).toBeNull();
  expect(beginCommit(user, data, false)).toBeNull();
  expect(beginCommit(id(), data, true)).toBeNull();
  for (const altered of [
    { ...report, unit: "lb" as const },
    { ...report, timeZone: "UTC" },
    { ...report, previewId: "" },
    { ...report, workouts: report.workouts.slice(1) },
    {
      ...report,
      workouts: [
        ...report.workouts,
        { ...report.workouts[0]!, status: "imported" as const },
      ],
    },
  ])
    expect(beginCommit(user, { input, report: altered }, true)).toBeNull();
  const cmd = beginCommit(user, data, true)!;
  expect(cmd.input).toBe(input);
  expect(cmd.previewId).toBe(report.previewId);
  expect(cmd.operationId).toMatch(/^[a-f0-9-]{36}$/);
  expect(beginCommit(user, data, true)?.operationId).not.toBe(cmd.operationId);
});
test("server outcomes separate revalidation, access loss, ambiguous commit and incomplete archive", () => {
  expect(failureOf("load", 409)).toBe("access");
  expect(failureOf("preview", 409, "actor_changed")).toBe("access");
  expect(failureOf("commit", 401)).toBe("access");
  expect(failureOf("export", 403)).toBe("access");
  expect(failureOf("preview", 400, "unknown_format")).toBe("unknown");
  expect(failureOf("preview", 400, "invalid_csv")).toBe("invalid");
  expect(failureOf("preview", 413)).toBe("tooLarge");
  expect(failureOf("commit", 409, "stale_preview")).toBe("stale");
  expect(failureOf("commit", 409, "operation_reused")).toBe("stale");
  expect(failureOf("commit", 503)).toBe("unconfirmed");
  expect(failureOf("preview", 503)).toBe("preview");
  expect(failureOf("export", 413)).toBe("archiveSize");
  expect(failureOf("export", 503, "media_unavailable")).toBe("media");
  expect(failureOf("export", 400, "invalid_request")).toBe("password");
  expect(failureOf("export", 429)).toBe("busy");
});
test("normalized values preserve zero, dates use the chosen zone and missing fields never become made-up facts", () => {
  expect(dateLabel(date, "Asia/Irkutsk", "en")).toContain("Jan 4, 2025");
  expect(dateLabel(date, "UTC", "en")).toContain("Jan 3, 2025");
  expect(dateLabel(date, "Asia/Irkutsk", "ru")).toContain("06:01:02");
  expect(dateLabel(null, "UTC", "ru")).toBe(transferText.ru.noDate);
  expect(setText({ ...row, weight: 0 }, "kg", "ru")).toContain("0 кг");
  const measured = setText(
    {
      ...row,
      warmup: true,
      weight: null,
      reps: null,
      durationSeconds: 120,
      distanceMeters: 100.125,
    },
    "lb",
    "en",
  );
  expect(measured).toContain(scheduleText.en.warmup);
  expect(measured).toContain("120 s");
  expect(measured).toContain("100.125 m");
  expect(measured).not.toContain("lb");
});
for (const locale of ["ru", "en"] as const)
  test(
    "readable preview and final report with all source lines, no raw CSV or owner details in " +
      locale,
    () => {
      const { report, profile, library, input } = preview(locale);
      const props = {
        locale,
        exercises: library.exercises,
        mappings: input.mappings,
      };
      const t = transferText[locale];
      const controls = renderToStaticMarkup(
        createElement(Matching, {
          ...props,
          movements: report.movements,
          disabled: false,
          choose: () => {},
        }),
      );
      expect(controls).toContain('data-transfer-mapping="0"');
      expect(controls).toContain(t.verifyLoad);
      expect(controls).toContain('href="#library"');
      const snapshot = renderToStaticMarkup(
        createElement(Report, { ...props, report, finished: false }),
      );
      expect(snapshot).toContain('data-transfer-issue="4"');
      expect(snapshot).toContain('data-transfer-workout="3"');
      expect(snapshot).toContain('data-transfer-set="2"');
      expect(snapshot).toContain(t.issue.date);
      expect(snapshot).toContain(t.fitnotes);
      expect(snapshot).toContain(t.status.ready);
      expect(snapshot).toContain(locale === "ru" ? "45,359 кг" : "45.359 lb");
      expect(snapshot).toContain("&lt;script&gt;");
      for (const sensitive of [
        input.csv,
        profile.id,
        profile.email,
        report.previewId,
        "<script>",
      ])
        expect(snapshot).not.toContain(sensitive);
      report.workouts[0]!.status = "imported";
      const final = renderToStaticMarkup(
        createElement(Report, { ...props, report, finished: true }),
      );
      expect(final).toContain("data-transfer-finished");
      expect(final).toContain('data-transfer-count="imported"');
      expect(final).not.toContain('data-transfer-count="ready"');
    },
  );
