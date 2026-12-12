import { test, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type { PlanGoal, ProgramView } from "@enix/api-client";
import { plannerExample } from "../fixtures/planner";
import {
  buildRequest,
  initialForm,
  sameRequest,
  canEdit,
  goalRows,
  missingEquipment,
  toggle,
  duration,
  type PlannerForm,
} from "../../apps/web/app/planner/plannerModel";
import { Planner } from "../../apps/web/app/planner/Planner";
import { Result } from "../../apps/web/app/planner/Result";
import { plannerText } from "../../packages/i18n/planner";

const { profile, library, gym, press, program, result } = plannerExample(
  "ru",
  "dark",
);
const today = "2026-03-10";
const form = initialForm(profile, null, today);
function compile(
  values: Partial<PlannerForm> = {},
  base: ProgramView | null = null,
  selected: string[] = [],
) {
  return buildRequest({ ...form, ...values }, profile, library, base, selected);
}
test("a floating four-day cycle can span multiple weeks and ignores dormant weekday and gym choices", () => {
  const settings = compile({
    cycleDays: 4,
    frequency: 3,
    equipment: ["dumbbell"],
  }).request;
  expect(settings).toEqual({
    goal: "strength",
    experience: "new",
    frequency: 3,
    minutes: 45,
    mode: "floating",
    cycleDays: 4,
    weekdays: [],
    startOn: today,
    unit: "kg",
    timeZone: "Asia/Irkutsk",
    locale: "ru",
    gymId: null,
    equipment: ["dumbbell"],
    priorities: [],
    preferredIds: [],
    excludedIds: [],
    excludedMovements: [],
    programId: null,
    baseRevision: 0,
    selectedIds: [],
  });
});
test("fixed mode derives weekly frequency and cycle days from actual ISO weekdays", () => {
  const source = [7, 3, 1, 6];
  expect(
    compile({ mode: "fixed", weekdays: source, frequency: 1, cycleDays: 1 })
      .request,
  ).toMatchObject({ frequency: 4, cycleDays: 4, weekdays: [1, 3, 6, 7] });
  expect(source).toEqual([7, 3, 1, 6]);
  for (const weekdays of [[], [1, 1], [0], [8], [1.5]])
    expect(compile({ mode: "fixed", weekdays }).error).toBe("weekdays");
});
test("time budget only accepts whole minutes in the contract range", () => {
  for (const minutes of [
    "",
    " ",
    "9",
    "10.5",
    "10,1",
    "1e2",
    "-10",
    "181",
    "3000",
  ])
    expect(compile({ minutes }).error).toBe("minutes");
  for (const minutes of ["10", "180", " 30 "])
    expect(compile({ minutes }).request?.minutes).toBe(Number(minutes));
});
test("calendar dates reject rollovers, malformed strings and out-of-range values", () => {
  for (const startOn of ["1970-01-01", "2024-02-29", "9998-01-01"])
    expect(compile({ startOn }).request?.startOn).toBe(startOn);
  for (const startOn of [
    "1969-12-31",
    "2025-02-29",
    "2024-2-29",
    "2026-02-30",
    "9998-01-02",
    "",
  ])
    expect(compile({ startOn }).error).toBe("date");
});
test("reject invalid frequency, cycle, group keys and inappropriate equipment", () => {
  for (const n of [0, 1.2, 8]) {
    expect(compile({ cycleDays: n }).error).toBe("frequency");
    expect(compile({ frequency: n }).error).toBe("frequency");
  }
  for (const priorities of [
    ["chest", "chest"],
    ["chest", "biceps", "triceps", "back"],
    ["constructor"],
  ])
    expect(compile({ priorities }).error).toBe("priorities");
  expect(compile({ equipment: ["none"] }).error).toBe("invalid");
  expect(compile({ equipment: ["bench", "bench"] }).error).toBe("invalid");
  expect(compile({ excludedMovements: ["unknown"] }).error).toBe("invalid");
});
test("equipment hints list only missing items from the selected gym or manual equipment", () => {
  const manual = compile({ equipment: ["barbell"] }).request!;
  const selected = compile({ gymId: gym.id, equipment: ["dumbbell"] }).request!;
  expect(missingEquipment(manual, library, press.equipment)).toEqual(["bench"]);
  expect(
    missingEquipment(manual, library, ["none", "barbell", "bench", "bench"]),
  ).toEqual(["bench"]);
  expect(missingEquipment(selected, library, press.equipment)).toEqual([]);
  expect(
    missingEquipment(selected, library, ["none", "barbell", "dumbbell"]),
  ).toEqual(["dumbbell"]);
  expect(
    missingEquipment(selected, { ...library, gyms: [] }, press.equipment),
  ).toEqual([]);
});
test("selected gym excludes manual gear without changing the saved input", () => {
  const equipment = ["dumbbell"];
  const request = compile({ gymId: gym.id, equipment }).request;
  expect(request).toMatchObject({ gymId: gym.id, equipment: [] });
  expect(equipment).toEqual(["dumbbell"]);
  expect(compile({ gymId: crypto.randomUUID() }).error).toBe("library");
});
test("accept conflicting preferences for server explanation but reject unknown or excessive lists", () => {
  const ids = [press.id];
  expect(
    compile({
      preferredIds: ids,
      excludedIds: ids,
      excludedMovements: ["horizontalPush"],
    }).request,
  ).toMatchObject({
    preferredIds: ids,
    excludedIds: ids,
    excludedMovements: ["horizontalPush"],
  });
  expect(compile({ preferredIds: Array(101).fill(press.id) }).error).toBe(
    "limit",
  );
  expect(compile({ excludedIds: [crypto.randomUUID()] }).error).toBe("library");
  expect(compile({ preferredIds: [press.id, press.id] }).error).toBe("library");
  expect(
    buildRequest(
      form,
      profile,
      { ...library, userId: "someone-else" },
      null,
      [],
    ).request,
  ).toBeNull();
});
test("optimizer pins the entire original calendar, first block and revision despite attempted edits", () => {
  const fixed = structuredClone(program);
  fixed.plan.mode = "fixed";
  fixed.plan.blocks[0]!.days.forEach(
    (day, i) => (day.weekday = [6, 1, 3, 5][i]!),
  );
  fixed.plan.timeZone = "UTC";
  fixed.plan.unit = "lb";
  fixed.plan.startOn = "2020-03-20";
  const second = structuredClone(fixed.plan.blocks[0]!);
  second.days = second.days.slice(0, 1);
  fixed.plan.blocks.push(second);
  expect(
    compile(
      { mode: "floating", startOn: today, weekdays: [], cycleDays: 1 },
      fixed,
    ).request,
  ).toMatchObject({
    mode: "fixed",
    unit: "lb",
    timeZone: "UTC",
    startOn: "2020-03-20",
    weekdays: [1, 3, 5, 6],
    frequency: 4,
    cycleDays: 4,
    baseRevision: fixed.revision,
    programId: fixed.id,
  });
  expect(
    compile({ cycleDays: 2, frequency: 1 }, program).request,
  ).toMatchObject({ cycleDays: 4, frequency: 1, weekdays: [] });
});
test("selection requires an optimizer and opaque unique ids", () => {
  expect(compile({}, null, ["x"]).error).toBe("selection");
  for (const ids of [
    [""],
    ["x", "x"],
    ["x".repeat(81)],
    Array.from({ length: 505 }, (_, i) => String(i)),
  ])
    expect(compile({}, program, ids).error).toBe("selection");
  const original = ["b", "a"];
  const request = compile({}, program, original).request!;
  expect(request.selectedIds).toEqual(["a", "b"]);
  expect(original).toEqual(["b", "a"]);
  expect(sameRequest(request, compile({}, program, ["a", "b"]).request)).toBe(
    true,
  );
  expect(toggle(original, "a")).toEqual(["b"]);
  expect(toggle(original, "c")).toEqual(["b", "a", "c"]);
});
test("a request snapshot stays independent of later edits", () => {
  const ids = [press.id],
    priorities = ["chest"];
  const a = compile({ preferredIds: ids, priorities }).request!;
  ids.pop();
  priorities.push("back");
  expect(a.preferredIds).toEqual([press.id]);
  expect(a.priorities).toEqual(["chest"]);
  expect(
    sameRequest(a, compile({ preferredIds: ids, priorities }).request),
  ).toBe(false);
});
test("the editor accepts only a matching owner and freshly checked, unblocked server draft", () => {
  const request = compile({ mode: "fixed", weekdays: [1, 5] }).request!,
    preview = result(request);
  const review = { request, preview };
  expect(canEdit(profile.id, review, request)).toBe(true);
  expect(canEdit("other", review, request)).toBe(false);
  expect(canEdit(profile.id, review, null)).toBe(false);
  expect(
    canEdit(profile.id, review, { ...request, experience: "regular" }),
  ).toBe(false);
  expect(
    canEdit(
      profile.id,
      { request, preview: { ...preview, draft: null } },
      request,
    ),
  ).toBe(false);
  const blocked = {
    ...preview,
    issues: [{ ...preview.issues[0]!, blocking: true }],
  };
  expect(canEdit(profile.id, { request, preview: blocked }, request)).toBe(
    false,
  );
});
test("an optimizer needs an explicit confirmed subset, including after reverting a selection", () => {
  const request = compile({}, program).request!;
  const preview = result(request);
  const first = preview.patches[0]!.id,
    second = preview.patches[1]!.id;
  expect(canEdit(profile.id, { request, preview }, request)).toBe(false);
  const accepted = compile({}, program, [first]).request!;
  const confirmed = { request: accepted, preview: result(accepted) };
  expect(canEdit(profile.id, confirmed, accepted)).toBe(true);
  expect(
    canEdit(
      profile.id,
      confirmed,
      compile({}, program, [first, second]).request,
    ),
  ).toBe(false);
  expect(canEdit(profile.id, confirmed, request)).toBe(false);
  expect(
    canEdit(profile.id, confirmed, {
      ...accepted,
      baseRevision: accepted.baseRevision + 1,
    }),
  ).toBe(false);
  expect(
    canEdit(
      profile.id,
      { request: accepted, preview: { ...preview, patches: [] } },
      accepted,
    ),
  ).toBe(false);
});
test("differences include zero effort values, weights, warm-ups and original set order", () => {
  const a: PlanGoal = {
    id: "a",
    kind: "work",
    weight: 50.125,
    repsMin: 6,
    repsMax: 8,
    rir: 0,
    rpe: 9.5,
  };
  const b = {
    ...a,
    id: "b",
    kind: "warmup" as const,
    weight: null,
    rir: null,
    rpe: null,
  };
  const rows = goalRows(
    [a, { ...a, id: "c" }, b, { ...a, id: "d" }],
    "ru",
    "kg",
  );
  expect(rows.map((row) => row.count)).toEqual([2, 1, 1]);
  expect(rows[0]?.title).toContain("6–8");
  expect(rows[0]?.title).toContain("50,125 кг");
  expect(rows[0]?.title).toContain("RIR 0");
  expect(rows[0]?.title).toContain("RPE 9,5");
  expect(rows[1]?.title).toContain("Разминка");
  expect(rows[1]?.title).not.toContain("кг");
  expect(duration(-135, "en", true)).toBe("−2 min 15 s");
  expect(duration(30, "ru", true)).toBe("+30 с");
  expect(duration(0, "ru", true)).toBe("0 с");
});

for (const lang of ["ru", "en"] as const) {
  const data = plannerExample(lang, "light");
  const t = plannerText[lang];
  const noop = () => {};
  test(
    lang +
      " generated conflicts list missing gear without suggesting edits to a nonexistent original",
    () => {
      const input = {
        ...initialForm(data.profile, null, today),
        equipment: ["barbell"],
      };
      const request = buildRequest(
        input,
        data.profile,
        data.library,
        null,
        [],
      ).request!;
      const preview = data.result(request);
      preview.draft = null;
      preview.issues = ["preferredEquipment", "equipment", "alternative"].map(
        (code) => ({
          code,
          blocking: true,
          dayId: null,
          muscle: null,
          itemId: null,
          exerciseId: data.press.id,
        }),
      );
      const html = renderToStaticMarkup(
        createElement(Result, {
          review: { request, preview },
          library: data.library,
          history: [],
          program: null,
          selected: [],
          busy: false,
          ready: false,
          stale: false,
          choose: noop,
          recompute: noop,
          onSource: noop,
          edit: noop,
          settings: noop,
        }),
      );
      expect(html).not.toContain(t.noSolution);
      expect(html).toContain(t.noDraft);
      expect(html.match(/data-planner-missing/g)).toHaveLength(3);
      expect(html).toContain(
        t.preferredGear + " · " + (lang === "ru" ? "Скамья" : "Bench"),
      );
      expect(html).toContain(
        t.missingGear + " · " + (lang === "ru" ? "Скамья" : "Bench"),
      );
    },
  );
  test(
    lang +
      " planner exposes only offline editing and never leaks mismatched library content",
    () => {
      const base = {
        ...data,
        program: null,
        history: [data.record],
        disabled: true,
        recheck: noop,
        onRequired: noop,
        onEdit: noop,
        onCancel: noop,
        onRefresh: noop,
        onSource: noop,
      };
      const html = renderToStaticMarkup(createElement(Planner, base));
      expect(html).toContain(t.offline);
      expect(html).toMatch(/<button[^>]*data-planner-preview[^>]*disabled=/);
      const other = renderToStaticMarkup(
        createElement(Planner, {
          ...base,
          library: { ...data.library, userId: "other" },
        }),
      );
      expect(other).not.toContain(data.gym.name);
      expect(other).toContain(t.errors.session);
    },
  );
  test(
    lang +
      " a stale selection keeps the diff but hides results and blocks the editor",
    () => {
      const request = buildRequest(
        initialForm(data.profile, data.program, today),
        data.profile,
        data.library,
        data.program,
        [],
      ).request!;
      const preview = data.result(request);
      const html = renderToStaticMarkup(
        createElement(Result, {
          review: { request, preview },
          library: data.library,
          history: [],
          program: data.program,
          selected: [preview.patches[0]!.id],
          busy: false,
          ready: false,
          stale: true,
          choose: noop,
          recompute: noop,
          onSource: noop,
          edit: noop,
          settings: noop,
        }),
      );
      expect(html).toContain(t.stale);
      expect(html).toContain("data-planner-before");
      expect(html).toContain("data-planner-after");
      expect(html).not.toContain("data-planner-days");
      expect(html).toMatch(/<button[^>]*data-planner-edit[^>]*disabled=/);
    },
  );
  test(
    lang +
      " historical sources use the original time zone and omit missing session details",
    () => {
      const input = {
        ...initialForm(data.profile, null, today),
        mode: "fixed" as const,
        weekdays: [1, 5],
      };
      const request = buildRequest(
        input,
        data.profile,
        data.library,
        null,
        [],
      ).request!;
      const preview = data.result(request);
      const session = {
        ...data.record,
        startedAt: "2026-03-01T22:00:00Z",
        timeZone: "Asia/Irkutsk",
      };
      const props = {
        review: { request, preview },
        library: data.library,
        history: [session],
        program: null,
        selected: [],
        busy: false,
        ready: true,
        stale: false,
        choose: noop,
        recompute: noop,
        onSource: noop,
        edit: noop,
        settings: noop,
      };
      const html = renderToStaticMarkup(createElement(Result, props));
      expect(html).toContain(
        new Intl.DateTimeFormat(lang, {
          dateStyle: "medium",
          timeZone: "UTC",
        }).format(new Date("2026-03-02")),
      );
      expect(html).toContain(session.data.title);
      const missing = renderToStaticMarkup(
        createElement(Result, { ...props, history: [] }),
      );
      expect(missing).toContain(t.missingHistory);
      expect(missing).not.toContain(session.id);
    },
  );
}
