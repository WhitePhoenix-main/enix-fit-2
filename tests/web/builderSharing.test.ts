import { createElement, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, test, vi } from "vitest";
import type { Exercise } from "@enix/api-client";
import { Builder } from "../../apps/web/app/programs/Builder";
import { BuilderDay } from "../../apps/web/app/programs/BuilderDay";
import {
  compilePlan,
  copyWorkingWeight,
  draftOf,
  freshGoal,
  freshItem,
  newDay,
  replaceExercise,
  replacements,
  sharingBlocks,
} from "../../apps/web/app/programs/builderModel";
import { example } from "../fixtures/engine";

vi.mock("@enix/ui", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@enix/ui")>()),
  Sheet: ({ children }: { children: ReactNode }) => children,
}));

function fixture(locale: "ru" | "en" = "ru") {
  const { profile, library, program, item } = example(locale);
  profile.entitlements = {
    tier: "free",
    pro: false,
    trainer: false,
    expiresAt: null,
  };
  item.strategy = "manual";
  item.alternativeId = null;
  const exercise = (key: string) =>
    library.exercises.find((e) => e.media === key)!;
  const bench = exercise("bench");
  const dumbbells = exercise("dumbbellBench");
  const personal = {
    ...bench,
    id: crypto.randomUUID(),
    custom: true,
    equipment: ["barbell"],
    ru: { ...bench.ru, name: "Личный жим" },
    en: { ...bench.en, name: "Private press" },
    alternatives: [],
    media: "",
    source: "",
  };
  library.exercises.push(personal);
  const plan = program.plan;
  const draft = draftOf(plan, locale);
  const block = draft.blocks[0]!;
  const day = block.days[0]!;
  const first = day.items[0]!;
  const display = () =>
    renderToStaticMarkup(
      createElement(BuilderDay, {
        profile,
        library,
        day,
        days: block.days,
        fixed: false,
        unit: plan.unit,
        issues: [],
        showErrors: false,
        update: vi.fn(),
        onClose: vi.fn(),
      }),
    );
  const summary = () =>
    renderToStaticMarkup(
      createElement(Builder, {
        profile,
        library,
        initial: plan,
        editing: false,
        resetsCoachEdits: false,
        busy: false,
        error: null,
        onCancel: vi.fn(),
        onSave: vi.fn(),
      }),
    );
  return {
    library,
    plan,
    draft,
    block,
    day,
    item,
    first,
    bench,
    dumbbells,
    personal,
    exercise,
    display,
    summary,
  };
}

test("R04 · transfer checks every position across blocks without disabling local publication", () => {
  const { draft, block, day, first, personal, library, bench } = fixture();
  first.exerciseId = personal.id;
  const other = newDay(draft, [], "Другой день", day);
  other.items[0]!.exerciseId = bench.id;
  other.items[0]!.alternativeId = personal.id;
  const later = { ...block, id: crypto.randomUUID(), days: [other] };
  draft.blocks.push(later);
  expect(sharingBlocks(draft, library.exercises)).toMatchObject([
    {
      blockId: block.id,
      dayId: day.id,
      itemId: first.id,
      role: "primary",
      reason: "personal",
    },
    {
      blockId: later.id,
      dayId: other.id,
      itemId: other.items[0]!.id,
      role: "alternative",
      reason: "personal",
    },
  ]);
  expect(
    compilePlan(draft, library.exercises, block.priorities).issues,
  ).toEqual([]);
  const absent = library.exercises.filter((row) => row.id !== personal.id);
  expect(sharingBlocks(draft, absent).map((row) => row.reason)).toEqual([
    "missing",
    "missing",
  ]);
  expect(compilePlan(draft, absent, block.priorities).value).toBeNull();
});

test("R04 · incompatible movement, implement or accounting clears all weights, never the training targets", () => {
  const { first, bench, dumbbells, personal, exercise } = fixture();
  first.sets.unshift({ ...freshGoal(), kind: "warmup", weight: "15" });
  const before = structuredClone(first);
  for (const row of [
    dumbbells,
    exercise("goblet"),
    exercise("barbellCurl"),
    exercise("pushup"),
    { ...bench, id: crypto.randomUUID(), equipment: ["machine"] },
    { ...bench, id: crypto.randomUUID(), primary: ["shoulders"] },
  ]) {
    const changed = replaceExercise(first, bench, row);
    expect(changed.sets).toEqual(
      before.sets.map((goal) => ({ ...goal, weight: "" })),
    );
    expect(changed.strategy).toBe("manual");
  }
  expect(first).toEqual(before);
  expect(replaceExercise(first, personal, bench).sets).toEqual(before.sets);
  expect(
    replaceExercise(first, undefined, bench).sets.every((set) => !set.weight),
  ).toBe(true);
});

test("R04 · suggest only corresponding editorial exercises, distinguish horizontal and vertical pulls", () => {
  const { library, first, personal, bench, dumbbells } = fixture();
  first.exerciseId = personal.id;
  expect(
    replacements(first, "primary", library.exercises).map((row) => row.id),
  ).toEqual([bench.id, dumbbells.id]);
  first.exerciseId = bench.id;
  first.alternativeId = personal.id;
  expect(replacements(first, "alternative", library.exercises)[0]?.id).toBe(
    dumbbells.id,
  );
  const customRow = {
    ...personal,
    primary: ["back"],
    movement: "horizontalPull",
  };
  const row: Exercise = {
    ...customRow,
    id: crypto.randomUUID(),
    custom: false,
  };
  const pull = { ...row, id: crypto.randomUUID(), movement: "verticalPull" };
  const alone = [
    customRow,
    row,
    pull,
    { ...row, id: crypto.randomUUID(), custom: true },
  ];
  const item = freshItem(customRow.id);
  expect(replacements(item, "primary", alone)).toEqual([row]);
  customRow.movement = "pull";
  expect(replacements(item, "primary", alone)).toEqual([row, pull]);
  customRow.movement = "other";
  expect(replacements(item, "primary", alone)).toEqual([]);
});

test("R04 · the first working weight can be reused without changing warm-ups, reps, effort or IDs", () => {
  const { first } = fixture();
  first.sets.unshift({ ...freshGoal(), kind: "warmup", weight: "12,5" });
  first.sets[1]!.weight = "52,5";
  first.sets[2]!.rir = "0";
  const before = structuredClone(first);
  const after = copyWorkingWeight(first);
  expect(first).toEqual(before);
  expect(after.sets).toEqual(
    first.sets.map((row) =>
      row.kind === "work" ? { ...row, weight: "52,5" } : row,
    ),
  );
  for (const value of ["", "50000", "12,05.5", "-3", "0.0001"]) {
    first.sets[1]!.weight = value;
    expect(copyWorkingWeight(first)).toBe(first);
  }
});

test.each(["ru", "en"] as const)(
  "R04 · %s Free starts in manual and distinguishes a dumbbell from total load",
  (locale) => {
    const { first, dumbbells, exercise, display } = fixture(locale);
    let html = display();
    expect(html).toContain('data-builder-load="total"');
    expect(html).toContain(
      locale === "ru" ? "Общий вес, кг" : "Total weight, lb",
    );
    expect(html).toContain("data-builder-copy-weight");
    expect(html).toContain("data-builder-double");
    expect(html).toMatch(/<option[^>]*value="manual"[^>]*selected/);
    first.exerciseId = dumbbells.id;
    html = display();
    expect(html).toContain('data-builder-load="perDumbbell"');
    expect(html).toContain(
      locale === "ru" ? "За гантель, кг" : "Per dumbbell, lb",
    );
    first.exerciseId = exercise("pushup").id;
    html = display();
    expect(html).not.toContain('data-goal="weight"');
    expect(html).not.toContain("data-builder-copy-weight");
    expect(html).not.toContain("data-builder-double");
  },
);

test.each(["primary", "alternative"] as const)(
  "R04 · a private %s shows a local warning with an explicit replacement, not a save error",
  (role) => {
    const { first, item, personal, bench, dumbbells, display, summary } =
      fixture();
    expect(summary()).not.toContain("data-builder-sharing");
    const key = role === "primary" ? "exerciseId" : "alternativeId";
    first[key] = item[key] = personal.id;
    const html = summary();
    expect(html).toContain("data-builder-sharing");
    expect(html).toContain('data-builder-blocked="' + role + '"');
    expect(html).not.toMatch(/<button[^>]*data-builder-save[^>]*disabled/);
    const row = display();
    expect(row).toContain('data-builder-private="' + role + '"');
    expect(row).toContain(
      'data-builder-suggest="' +
        (role === "primary" ? bench : dumbbells).id +
        '"',
    );
    expect(row).not.toContain('data-builder-suggest="' + personal.id + '"');
  },
);
