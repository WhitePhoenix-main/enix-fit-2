import type {
  EngineBook,
  EngineCard,
  EngineSource,
  Library,
  ProgramView,
  Profile,
} from "@enix/api-client";
import catalog from "../../backend/Modules/Exercises/Content/exercises.json";
import { template } from "../../apps/web/app/programs/model";
const id = () => crypto.randomUUID();

export function example(
  locale: "ru" | "en" = "ru",
  theme: "dark" | "light" = "dark",
) {
  const unit = locale === "ru" ? "kg" : "lb";
  const userId = id();
  const profile: Profile = {
    id: userId,
    displayName: "Alex",
    email: "alex@example.invalid",
    locale,
    theme,
    unit,
    timeZone: "Asia/Irkutsk",
    onboarded: true,
    entitlements: {
      tier: "trainer",
      pro: true,
      trainer: true,
      expiresAt: null,
    },
  };
  const base = unit === "kg" ? 50 : 110,
    increase = unit === "kg" ? 2.5 : 5;
  const weights = [base, base + increase, base + increase * 2];
  const gymId = id();
  const library: Library = {
    userId,
    exercises: catalog.map((e) => ({ ...e, custom: false })),
    gyms: [
      {
        id: gymId,
        name: locale === "ru" ? "Основной зал" : "Main gym",
        items: [
          { equipment: "bench", weights: [], unit },
          { equipment: "barbell", weights, unit },
        ],
      },
    ],
    notes: [],
  };
  const plan = template(profile, library, "cycle");
  plan.name = locale === "ru" ? "Силовая программа" : "Strength training";
  const block = plan.blocks[0]!,
    day = block.days[0]!,
    item = day.items[0]!;
  item.strategy = "double";
  for (const goal of item.sets)
    Object.assign(goal, {
      weight: base,
      repsMin: 6,
      repsMax: 8,
      rir: 2,
      rpe: 8,
    });
  const slots = block.days.map((row, i) => ({
    id: id(),
    blockId: block.id,
    dayId: row.id,
    status: "pending" as const,
    sessionId: null,
    date: null,
    originalDate: null,
    week: 1,
    ordinal: i + 9,
  }));
  const program: ProgramView = {
    plan,
    id: id(),
    version: 1,
    revision: 17,
    next: slots[0]!,
    slots,
  };
  const bench = library.exercises.find((e) => e.id === item.exerciseId)!;
  if (bench.load !== "total")
    throw new Error("Expected a total-load bench press");
  const sources: EngineSource[] = [
    "2026-12-01T10:00:00Z",
    "2026-12-08T10:05:00Z",
  ].map((finishedAt) => ({
    finishedAt,
    sessionId: id(),
    revision: 4,
    entryId: item.id,
    setIds: item.sets.map((g) => g.id),
    done: [true, true],
    weights: [base, base],
    reps: [8, 8],
    rir: [2.5, 2],
    rpe: [7, 8],
    unit,
    counted: true,
  }));
  const card: EngineCard = {
    id: id(),
    reference: {
      programId: program.id,
      slotId: program.next!.id,
      version: program.version,
    },
    itemId: item.id,
    exerciseId: item.exerciseId,
    nameRu: bench.ru.name,
    nameEn: bench.en.name,
    unit,
    gymId,
    options: {
      strategy: "double",
      maxStep: increase,
      percent: null,
      total: null,
      threshold: null,
      metric: null,
    },
    createdAt: "2026-12-12T10:00:00Z",
    decision: "open",
    sessionId: null,
    acceptedWeight: null,
    result: {
      ruleVersion: "ENIX-PROG-02",
      load: bench.load,
      comparableCount: sources.length,
      status: "suggest",
      reason: "increase",
      originalWeight: base,
      proposedWeight: base + increase,
      originalReps: [6, 6],
      proposedReps: [6, 6],
      availableWeights: weights,
      sources,
      goals: structuredClone(item.sets),
      exerciseVersion: bench.version,
      equipment: bench.equipment,
    },
  };
  const engine: EngineBook = {
    userId,
    mode: "adaptive",
    revision: 1,
    cards: [card],
  };
  return { profile, library, program, engine, card, item };
}
