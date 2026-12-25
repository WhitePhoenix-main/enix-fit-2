import { expect, test } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import type {
  EngineBook,
  EngineCard,
  EngineSource,
  Library,
  PlanItem,
  PlanSlot,
  Profile,
  ProgramView,
  RuleOptions,
} from "@enix/api-client";
import {
  canAccept,
  currentCard,
  engineCommand,
  parseRule,
  restoreForm,
  ruleForm,
  sameInputs,
  sourceFacts,
  strategies,
  weightChoices,
} from "../../apps/web/app/engine/engineModel";
import { EnginePanel } from "../../apps/web/app/engine/EnginePanel";
import { WorkingWeight } from "../../apps/web/app/engine/WorkingWeight";
import { engineText } from "../../packages/i18n/engine";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";

const profile: Profile = {
  id: crypto.randomUUID(),
  displayName: "Example",
  email: "",
  locale: "ru",
  theme: "dark",
  timeZone: "Asia/Irkutsk",
  unit: "lb",
  onboarded: true,
  entitlements: { tier: "pro", pro: true, trainer: false, expiresAt: null },
};
const exercise = catalog.find((row) => row.media === "bench")!;
const library: Library = {
  userId: profile.id,
  notes: [],
  exercises: [{ ...exercise, custom: false }],
  gyms: [
    {
      id: crypto.randomUUID(),
      name: "Gym",
      items: [
        { equipment: "barbell", unit: "kg", weights: [50, 52.5, 55] },
        { equipment: "bench", unit: "kg", weights: [] },
      ],
    },
  ],
};
const item: PlanItem = {
  id: crypto.randomUUID(),
  exerciseId: exercise.id,
  alternativeId: null,
  strategy: "percentage",
  group: 0,
  restSeconds: 90,
  sets: [
    {
      id: crypto.randomUUID(),
      kind: "warmup",
      weight: 20,
      repsMin: 5,
      repsMax: 5,
      rir: null,
      rpe: null,
    },
    ...[1, 2].map(() => ({
      id: crypto.randomUUID(),
      kind: "work" as const,
      weight: 50,
      repsMin: 6,
      repsMax: 8,
      rir: 2,
      rpe: 8,
    })),
  ],
};
const slot: PlanSlot = {
  id: crypto.randomUUID(),
  ordinal: 1,
  blockId: crypto.randomUUID(),
  dayId: crypto.randomUUID(),
  week: 1,
  originalDate: null,
  date: null,
  status: "pending",
  sessionId: null,
};
const program: ProgramView = {
  id: crypto.randomUUID(),
  version: 3,
  revision: 5,
  next: slot,
  slots: [slot],
  plan: {
    name: "Upper",
    mode: "floating",
    timeZone: "UTC",
    unit: "kg",
    startOn: "2026-01-01",
    blocks: [
      {
        id: slot.blockId,
        name: "Block",
        priorities: [],
        weeks: [{ weightDeltaPct: 0, deload: false }],
        days: [{ id: slot.dayId, name: "A", weekday: null, items: [item] }],
      },
    ],
  },
};
const reference = {
  programId: program.id,
  version: program.version,
  slotId: slot.id,
};
const options: RuleOptions = {
  strategy: "percentage",
  maxStep: 5,
  percent: 10,
  total: null,
  metric: null,
  threshold: null,
};
const source: EngineSource = {
  sessionId: crypto.randomUUID(),
  revision: 4,
  entryId: item.id,
  finishedAt: "2026-02-01T04:05:00Z",
  unit: "kg",
  setIds: item.sets.slice(1).map((row) => row.id),
  done: [true, true],
  weights: [50, 50],
  reps: [8, 8],
  rir: [2, 3],
  rpe: [8, 7],
  counted: true,
};
const card: EngineCard = {
  id: crypto.randomUUID(),
  gymId: library.gyms[0]!.id,
  unit: "kg",
  reference,
  itemId: item.id,
  exerciseId: exercise.id,
  nameRu: exercise.ru.name,
  nameEn: exercise.en.name,
  options,
  createdAt: "2026-02-04T05:00:00Z",
  result: {
    ruleVersion: "ENIX-PROG-02",
    comparableCount: 2,
    load: "total",
    status: "suggest",
    reason: "increase",
    originalWeight: 50,
    proposedWeight: 55,
    originalReps: [6, 6],
    proposedReps: [6, 6],
    availableWeights: [50, 52.5, 55],
    sources: [
      source,
      {
        ...source,
        sessionId: crypto.randomUUID(),
        finishedAt: "2026-02-03T04:00:00Z",
      },
    ],
    goals: item.sets.slice(1),
    exerciseVersion: exercise.version,
    equipment: exercise.equipment,
  },
  decision: "open",
  acceptedWeight: null,
  sessionId: null,
};
const book: EngineBook = {
  userId: profile.id,
  revision: 7,
  mode: "adaptive",
  cards: [card],
};
const form = ruleForm(item, "kg", "ru");

test("E01 · only working goals define the default thresholds and the program unit controls the step", () => {
  expect(form).toMatchObject({
    strategy: "percentage",
    total: "16",
    maxStep: "2,5",
    threshold: "8",
  });
  expect(ruleForm(item, "lb", "ru").maxStep).toBe("5");
  expect(ruleForm(item, "kg", "en").maxStep).toBe("2.5");
  expect(sourceFacts({ ...source, done: [false, true] })).toEqual([
    { id: source.setIds[0], done: false },
    { id: source.setIds[1], done: true, weight: 50, reps: 8, rir: 3, rpe: 7 },
  ]);
});

test("E02 · match the exact program, version, slot and item, including accepted decisions outside the recent list", () => {
  const old: EngineCard = {
    ...card,
    id: crypto.randomUUID(),
    decision: "expired",
  };
  const accepted: EngineCard = {
    ...card,
    decision: "accepted",
    acceptedWeight: 52.5,
  };
  const wrong = [
    { ...card, itemId: crypto.randomUUID() },
    ...[
      { version: 2 },
      { programId: crypto.randomUUID() },
      { slotId: crypto.randomUUID() },
    ].map((patch) => ({ ...card, reference: { ...reference, ...patch } })),
  ];
  expect(currentCard(wrong, reference, item.id)).toBeUndefined();
  expect(currentCard([...wrong, old, accepted], reference, item.id)).toBe(
    accepted,
  );
  expect(currentCard([old], reference, item.id)).toBeUndefined();
  for (const archived of [
    { ...card, decision: "applied" as const },
    { ...card, decision: "rejected" as const },
    { ...card, expiredReason: "plan" as const },
    { ...card, sessionId: crypto.randomUUID() },
    { ...card, result: { ...card.result, ruleVersion: "ENIX-PROG-01" } },
  ])
    expect(currentCard([archived], reference, item.id)).toBeUndefined();
});

test("E02 · accept only available steps no higher than the proposal; rep-only offers keep the weight", () => {
  expect(weightChoices(card)).toEqual([52.5, 55]);
  expect(canAccept(card, 52.5)).toBe(true);
  for (const bad of [null, 50, 51, 55.1])
    expect(canAccept(card, bad)).toBe(false);
  const smaller: EngineCard = {
    ...card,
    options: { ...options, maxStep: 2.5 },
    result: { ...card.result, availableWeights: [60, 50, 52.5, 52.5, 55] },
  };
  expect(weightChoices(smaller)).toEqual([52.5]);
  expect(
    weightChoices({ ...smaller, options: { ...options, maxStep: 10 } }),
  ).toEqual([52.5, 55]);
  const reps: EngineCard = {
    ...card,
    result: {
      ...card.result,
      reason: "addRep",
      proposedWeight: 50,
      proposedReps: [8, 8],
    },
  };
  expect(weightChoices(reps)).toEqual([]);
  expect(canAccept(reps, 50)).toBe(true);
  expect(canAccept(reps, 52.5)).toBe(false);
  for (const decision of [
    "accepted",
    "applied",
    "expired",
    "rejected",
  ] as const)
    expect(canAccept({ ...card, decision }, 55)).toBe(false);
});

test("E02 · use integer thousandths at a decimal boundary", () => {
  const next = {
    ...card,
    options: { ...options, maxStep: 0.1 },
    result: {
      ...card.result,
      originalWeight: 0.7,
      proposedWeight: 0.8,
      availableWeights: [0.7, 0.8],
    },
  };
  expect(canAccept(next, 0.8)).toBe(true);
});

test("E02 · each explicit action has a fresh UUID, current revision and only its relevant arguments", () => {
  const mode = engineCommand(book, { action: "mode", mode: "manual" });
  const evaluate = engineCommand(book, {
    action: "evaluate",
    reference,
    itemId: item.id,
    gymId: null,
    options,
  });
  const accept = engineCommand(book, {
    action: "accept",
    cardId: card.id,
    weight: 52.5,
  });
  const reject = engineCommand(book, { action: "reject", cardId: card.id });
  expect(mode).toMatchObject({
    action: "mode",
    mode: "manual",
    options: null,
    cardId: null,
    reference: null,
    itemId: null,
    gymId: null,
    weight: null,
  });
  expect(evaluate).toMatchObject({
    reference,
    itemId: item.id,
    gymId: null,
    mode: null,
    cardId: null,
    weight: null,
    options,
  });
  expect(accept).toMatchObject({
    weight: 52.5,
    cardId: card.id,
    options: null,
    mode: null,
  });
  expect(reject).toMatchObject({ weight: null, cardId: card.id });
  const commands = [mode, evaluate, accept, reject];
  expect(new Set(commands.map((c) => c.operationId)).size).toBe(4);
  expect(commands.every((c) => c.baseRevision === 7)).toBe(true);
});

test.each(strategies)("E03 · %s drops unrelated parameters", (strategy) => {
  const result = parseRule({
    ...form,
    strategy,
    percent: "10,5",
    total: "14",
    threshold: "8",
  });
  expect(result.options).toEqual({
    strategy,
    maxStep: 2.5,
    percent: strategy === "percentage" ? 10.5 : null,
    total: strategy === "total" ? 14 : null,
    threshold: strategy === "custom" ? 8 : null,
    metric: strategy === "custom" ? "minReps" : null,
  });
  expect(parseRule({ ...form, strategy, maxStep: "0" }).options).toBeNull();
});

test("E03 · reject malformed numbers, excess precision, invalid metrics and executable input", () => {
  for (const maxStep of [
    "",
    "1.2.3",
    "-0.1",
    "1e2",
    "0.0001",
    "501",
    "1,0001",
    "NaN",
  ])
    expect(parseRule({ ...form, maxStep }).options).toBeNull();
  for (const percent of ["0", "100.1", "0.15"])
    expect(parseRule({ ...form, percent }).bad).toContain("percent");
  for (const total of ["1.5", "11989", "0"])
    expect(parseRule({ ...form, strategy: "total", total }).bad).toContain(
      "total",
    );
  for (const threshold of ["0", "1000", "6.5"])
    expect(parseRule({ ...form, strategy: "custom", threshold }).bad).toContain(
      "threshold",
    );
  const custom = { ...form, strategy: "custom", metric: "minRir" as const };
  for (const threshold of ["-1", "10.5", "1,25", "run()"])
    expect(parseRule({ ...custom, threshold }).bad).toContain("threshold");
  expect(parseRule({ ...custom, threshold: "0" }).options?.threshold).toBe(0);
  expect(parseRule({ ...custom, threshold: "1,5" }).options?.threshold).toBe(
    1.5,
  );
  expect(parseRule({ ...form, strategy: "run()" }).options).toBeNull();
});

function render(
  locale: "ru" | "en",
  data: EngineBook,
  sourceLibrary = library,
) {
  return renderToStaticMarkup(
    createElement(EnginePanel, {
      profile: { ...profile, locale },
      library: sourceLibrary,
      program,
      book: data,
      busy: false,
      error: null,
      onRefresh: () => {},
      onCommand: () => {
        throw new Error("Unrequested command");
      },
    }),
  );
}

test.each(["ru", "en"] as const)(
  "E01 · %s renders evidence with its own unit and never fabricates skipped sets",
  (locale) => {
    const changed: EngineCard = {
      ...card,
      result: {
        ...card.result,
        status: "conflict",
        reason: "unit",
        proposedWeight: null,
        proposedReps: [],
        sources: [
          {
            ...source,
            unit: "lb",
            done: [true, false],
            weights: [41, 987.543],
            reps: [9, 8765],
            rir: [0, 1],
          },
        ],
      },
    };
    const html = render(locale, { ...book, cards: [changed] });
    expect(html).toContain("41 lb");
    expect(html).toContain("RIR 0");
    expect(html).toContain(engineText[locale].skipped);
    expect(html).toContain(engineText[locale].reason.unit);
    const text = html.replace(/<[^>]*>/g, "");
    expect(text).not.toContain("987");
    expect(text).not.toContain("8765");
    expect(html).not.toContain("data-engine-accept=");
    expect(html).toContain(card.result.ruleVersion);
    expect(html.match(/data-engine-goal=/g)).toHaveLength(2);
  },
);

test.each(["ru", "en"] as const)(
  "E01 · %s counts only verified attempts and explains expired decisions",
  (locale) => {
    const result = {
      ...card.result,
      ruleVersion: "ENIX-PROG-02",
      comparableCount: 1,
      reason: "needTwo" as const,
      status: "insufficient" as const,
      proposedWeight: null,
      proposedReps: [],
      sources: [{ ...source, counted: true }],
    };
    const counted = render(locale, { ...book, cards: [{ ...card, result }] });
    expect(counted).toContain(
      locale === "ru" ? "Есть 1 из 2 занятий" : "1 of 2 workouts",
    );
    expect(counted).toContain('data-counted="true"');
    const invalid = render(locale, {
      ...book,
      cards: [
        {
          ...card,
          decision: "expired",
          expiredReason: "sourceChanged",
          result: { ...result, comparableCount: 0, sources: [source] },
        },
      ],
    });
    expect(invalid).not.toContain(
      locale === "ru" ? "Есть 1 из 2 занятий" : "1 of 2 workouts",
    );
    expect(invalid).toContain(
      locale === "ru"
        ? "Исходная тренировка изменена"
        : "The source workout changed",
    );
    expect(invalid).not.toContain("data-engine-accept=");
  },
);

test("E02 · open, accepted and expired decisions expose different actions, and a mismatched account sees no data", () => {
  const html = render("en", book);
  expect(html).toContain("data-engine-weight");
  expect(html).toContain("data-engine-accept=");
  const accepted = render("en", {
    ...book,
    cards: [{ ...card, decision: "accepted", acceptedWeight: 52.5 }],
  });
  expect(accepted).toContain("52.5 kg × 6");
  expect(accepted).toContain(engineText.en.revoke);
  expect(accepted).not.toContain("data-engine-accept=");
  const expired = render("en", {
    ...book,
    cards: [{ ...card, decision: "expired" }],
  });
  expect(expired).not.toContain("data-engine-reject");
  expect(expired).not.toContain("data-engine-accept=");
  expect(render("en", { ...book, userId: crypto.randomUUID() })).not.toContain(
    card.nameEn,
  );
});

test("E02 · restores the current inputs, changed rule inputs cannot authorize the earlier calculation", () => {
  const saved = restoreForm(card, item, "ru");
  expect(sameInputs(card, saved.gymId, parseRule(saved).options)).toBe(true);
  expect(
    sameInputs(
      card,
      saved.gymId,
      parseRule({ ...saved, maxStep: "5,000", threshold: "1" }).options,
    ),
  ).toBe(true);
  expect(sameInputs(card, null, options)).toBe(false);
  for (const patch of [
    { maxStep: "0" },
    { maxStep: "4" },
    { percent: "11" },
    { strategy: "linear" },
  ]) {
    expect(
      sameInputs(card, saved.gymId, parseRule({ ...saved, ...patch }).options),
    ).toBe(false);
  }
  const custom: EngineCard = {
    ...card,
    options: {
      ...options,
      strategy: "custom",
      percent: null,
      metric: "minRir",
      threshold: 1.5,
    },
  };
  const restored = restoreForm(custom, item, "ru");
  expect(restored.threshold).toBe("1,5");
  expect(sameInputs(custom, restored.gymId, parseRule(restored).options)).toBe(
    true,
  );
  const html = render("ru", book);
  expect(html).not.toContain("data-engine-previous");
  expect(html).not.toContain("data-engine-restore");
  expect(html).not.toMatch(/<button[^>]*data-engine-accept=[^>]*disabled=/);
  expect(html).toContain('value="10"');
  expect(html).toContain('value="5"');
});

test("R03 · the decision and concise target precede settings and source details", () => {
  const html = render("ru", book);
  expect(html).toMatch(/data-engine-target[^>]*>55 кг × 6</);
  expect(html).toContain("Принять на один раз");
  expect(html).toContain("Оставить исходную цель");
  expect(html.indexOf("data-engine-target")).toBeLessThan(
    html.indexOf("data-engine-accept"),
  );
  expect(html.indexOf("data-engine-accept")).toBeLessThan(
    html.indexOf("data-engine-goal"),
  );
  expect(html.indexOf("data-engine-accept")).toBeLessThan(
    html.indexOf("data-engine-strategy"),
  );
  expect(html).toMatch(/data-engine-settings[^>]*aria-expanded="false"/);
  expect(html).toMatch(/data-engine-details[^>]*aria-expanded="false"/);
  expect(html).not.toContain("data-confirm-base");
  const approved = render("en", {
    ...book,
    cards: [{ ...card, acceptedWeight: 52.5, decision: "accepted" }],
  });
  expect(approved).toMatch(/data-engine-target[^>]*>52.5 kg × 6</);
  const split = render("ru", {
    ...book,
    cards: [
      {
        ...card,
        result: {
          ...card.result,
          proposedReps: [8, 7],
          reason: "addRep",
          proposedWeight: 50,
          load: "perDumbbell",
        },
      },
    ],
  });
  expect(split).toMatch(/data-engine-target[^>]*>50 кг × 8 \/ 7</);
});

test("R03 · archived decisions, a different exercise, day or target and obsolete rules stay in history", () => {
  for (const prior of [
    { ...card, reference: { ...reference, slotId: crypto.randomUUID() } },
    { ...card, exerciseId: crypto.randomUUID() },
    { ...card, unit: "lb" as const },
    { ...card, decision: "expired" as const },
    { ...card, decision: "rejected" as const },
    {
      ...card,
      result: {
        ...card.result,
        goals: card.result.goals.map((g) => ({ ...g, weight: 55 })),
      },
    },
    { ...card, result: { ...card.result, ruleVersion: "ENIX-PROG-01" } },
  ]) {
    const html = render("ru", { ...book, cards: [prior] });
    expect(html).toContain("data-engine-stale");
    expect(html).not.toContain("data-engine-current");
    expect(html).not.toContain("data-engine-accept=");
    expect(html).not.toContain("data-engine-target");
    expect(html).not.toContain("data-comparable");
    expect(html).toContain("data-engine-evaluate");
  }
});

test("R03 · a single match requires a trusted count for this position and distinct completed evidence", () => {
  const result = {
    ...card.result,
    status: "insufficient" as const,
    reason: "needTwo" as const,
    proposedWeight: null,
    proposedReps: [],
    comparableCount: 1,
  };
  for (const inconsistent of [
    { ...result, ruleVersion: "ENIX-PROG-01", sources: [source] },
    { ...result, comparableCount: null, sources: [source] },
    { ...result, sources: [{ ...source, counted: false }] },
    { ...result, sources: [{ ...source, entryId: crypto.randomUUID() }] },
    { ...result, sources: [{ ...source, done: [false, true] }] },
    { ...result, sources: [source, source], comparableCount: 2 },
    result,
  ]) {
    const html = render("ru", {
      ...book,
      cards: [{ ...card, result: inconsistent }],
    });
    expect(html).not.toContain("data-comparable");
  }
});

test("R03 · gym setup returns to the program and an absent gym cannot authorize the offer", () => {
  const empty = { ...library, gyms: [] };
  for (const data of [book, { ...book, cards: [] }]) {
    const html = render("ru", data, empty);
    expect(html).toContain("data-engine-gym-setup");
    expect(html).toContain('href="#library/gym/' + program.id + '"');
    expect(html).not.toMatch(
      /<button(?![^>]*disabled)[^>]*data-engine-accept=/,
    );
  }
});

test("R03 · inconsistent repetitions, duplicate sessions and incomplete evidence never authorize a target", () => {
  for (const result of [
    { ...card.result, proposedReps: [6] },
    { ...card.result, proposedReps: [6, 9] },
    { ...card.result, proposedReps: [6.5, 6] },
    { ...card.result, sources: [source, source] },
    { ...card.result, sources: [source], comparableCount: 1 },
    {
      ...card.result,
      sources: [source, { ...card.result.sources[1]!, reps: [7, 9] }],
    },
  ]) {
    const invalid = { ...card, result };
    expect(canAccept(invalid, result.proposedWeight)).toBe(false);
    const html = render("ru", { ...book, cards: [invalid] });
    expect(html).not.toContain("data-engine-target");
    expect(html).not.toContain("data-engine-accept=");
  }
});

test("R03 · a source with false omitted by the API stays visible as uncounted", () => {
  const skipped = { ...card.result.sources[1]!, done: [false, true] };
  delete skipped.counted;
  const result = {
    ...card.result,
    reason: "incomplete" as const,
    status: "insufficient" as const,
    proposedWeight: null,
    proposedReps: [],
    comparableCount: 1,
    sources: [source, skipped],
  };
  const html = render("ru", { ...book, cards: [{ ...card, result }] });
  expect(html).toContain('data-counted="true"');
  expect(html).toContain('data-counted="false"');
  expect(html).toContain(engineText.ru.uncounted);
  expect(html).toContain(engineText.ru.oneMatch);
});

test("R03 · a personal baseline needs a completed increase and a current server invitation", () => {
  function base(row: EngineCard) {
    return renderToStaticMarkup(
      createElement(WorkingWeight, {
        profile,
        program,
        book: { ...book, cards: [row] },
        busy: false,
        onCommand: () => {
          throw new Error("Missing consent");
        },
      }),
    );
  }
  const applied: EngineCard = {
    ...card,
    decision: "applied",
    acceptedWeight: 52.5,
    sessionId: crypto.randomUUID(),
    baseline: {
      status: "available",
      sessionRevision: 4,
      programVersion: program.version,
    },
  };
  expect(base(applied)).toContain("data-open-base");
  expect(base(applied)).not.toContain("data-confirm-base");
  for (const blocked of [
    { ...applied, decision: "accepted" as const },
    { ...applied, sessionId: null },
    { ...applied, baseline: null },
    { ...applied, result: { ...applied.result, ruleVersion: "ENIX-PROG-01" } },
    { ...applied, result: { ...applied.result, reason: "addRep" as const } },
    { ...applied, expiredReason: "sourceChanged" as const },
    {
      ...applied,
      baseline: { ...applied.baseline!, programVersion: program.version - 1 },
    },
  ])
    expect(base(blocked)).not.toContain("data-open-base");
  const saved = base({
    ...applied,
    baseline: { ...applied.baseline!, status: "saved" },
  });
  expect(saved).toContain(engineText.ru.baseNote);
  expect(saved).not.toContain("data-open-base");
});

test.each(["ru", "en"] as const)(
  "E01 · %s distinguishes closing an explanation from declining a proposal",
  (locale) => {
    const t = engineText[locale];
    for (const [status, reason] of [
      ["manual", "manual"],
      ["insufficient", "noHistory"],
      ["hold", "confirm"],
    ] as const) {
      const info: EngineCard = {
        ...card,
        result: {
          ...card.result,
          status,
          reason,
          proposedWeight: null,
          proposedReps: [],
          sources: [],
        },
      };
      const html = render(locale, { ...book, cards: [info] });
      expect(html).toContain(t.close);
      expect(html).toContain(t.review);
      expect(html).not.toContain(t.reject);
      expect(html).not.toContain("data-engine-accept=");
      const closed = render(locale, {
        ...book,
        cards: [{ ...info, decision: "rejected" }],
      });
      expect(closed).toContain(t.closed);
      expect(closed).not.toContain(t.decision.rejected);
    }
  },
);
