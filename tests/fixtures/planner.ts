import type {
  PlannerRequest,
  PlannerPreview,
  PlannerIssue,
  PlannerPatch,
  ProgramPlan,
  WorkoutSession,
} from "@enix/api-client";
import { example } from "./engine";
import { freshEntry, startData } from "../../apps/web/app/training/model";
import { template } from "../../apps/web/app/programs/model";

// Presentation-only responses. planner.spec.ts exercises the real selector and optimizer.
export function plannerExample(locale: "ru" | "en", theme: "dark" | "light") {
  const { profile, program, library, engine, item } = example(locale, theme);
  const id = profile.id,
    ru = locale === "ru";
  const press = library.exercises.find((e) => e.media === "bench")!;
  const gym = library.gyms[0]!;
  gym.name = ru
    ? "Большой зал на набережной · Стойки и штанги"
    : "Riverside gym · Barbell and bench area";
  const entry = freshEntry(press, [], profile.unit);
  Object.assign(entry.sets[0]!, { done: true, weight: ru ? 50 : 110, reps: 8 });
  const title = ru
    ? "Верх тела · Жим штанги лёжа на горизонтальной скамье"
    : "Upper body workout · Barbell bench press with a long title";
  const record: WorkoutSession = {
    id: crypto.randomUUID(),
    revision: 3,
    status: "completed",
    startedAt: "2026-03-10T09:00:00Z",
    finishedAt: "2026-03-10T09:33:40Z",
    pausedAt: null,
    pausedMs: 0,
    timeZone: profile.timeZone,
    unit: profile.unit,
    repeatedFrom: null,
    data: { ...startData(title), entries: [entry] },
    snapshots: [
      {
        entryId: entry.id,
        exerciseId: press.id,
        version: press.version,
        ru: press.ru.name,
        en: press.en.name,
        load: press.load,
        equipment: press.equipment,
        primary: press.primary,
        secondary: press.secondary,
      },
    ],
  };
  const paths = new Map<string, unknown>([
    ["/api/v1/profile", profile],
    ["/api/v1/library", library],
    ["/api/v1/programs", { userId: id, programs: [program] }],
    ["/api/v1/engine", engine],
    ["/api/v1/training", { userId: id, active: null, history: [record] }],
    ["/api/v1/training/" + record.id, record],
    ["/api/v1/auth/csrf", { id, token: "fixture" }],
  ]);
  const issue = (
    code: string,
    blocking = false,
    muscle: string | null = null,
  ): PlannerIssue => ({
    code,
    blocking,
    muscle,
    dayId: null,
    itemId: null,
    exerciseId: null,
  });
  const generated = template(profile, library, "barbell");
  generated.name = ru ? "Сила · 2 дня" : "Strength · 2 days";
  const base = program.plan.blocks[0]!;
  const patches: PlannerPatch[] = base.days.map((day) => {
    const before = day.items[0]!;
    return {
      id: crypto.randomUUID(),
      blockId: base.id,
      dayId: day.id,
      reason: "targets",
      before,
      after: {
        ...before,
        restSeconds: 120,
        sets: before.sets.map((g) => ({ ...g, repsMin: 5, repsMax: 8 })),
      },
      secondsDelta: 30,
    };
  });
  function result(req: PlannerRequest): PlannerPreview {
    const preview: PlannerPreview = {
      userId: id,
      ruleVersion: "ENIX-PLAN-02",
      draft: null,
      issues: [],
      patches: [],
      days: [],
      historyCount: 1,
    };
    if (req.priorities.includes("back")) {
      preview.issues.push(issue("priority", true, "back"));
      return preview;
    }
    const plan: ProgramPlan = structuredClone(
      req.programId ? program.plan : generated,
    );
    if (req.programId) {
      preview.patches = patches;
      for (const day of plan.blocks[0]!.days) {
        const patch = patches.find(
          (p) => p.dayId === day.id && req.selectedIds.includes(p.id),
        );
        if (patch) day.items[0] = patch.after;
      }
    } else {
      const block = plan.blocks[0]!;
      block.priorities = req.priorities;
      for (const [i, day] of block.days.entries()) {
        day.weekday = req.weekdays[i]!;
        day.items = day.items.map((it) => ({
          ...it,
          alternativeId: null,
          restSeconds: 120,
          sets: it.sets.map((g) => ({ ...g, repsMin: 5, repsMax: 8 })),
        }));
      }
    }
    preview.issues = [issue("noPull"), issue("noHinge")];
    preview.draft = plan;
    preview.days = plan.blocks.flatMap((block) =>
      block.days.map((day) => ({
        blockId: block.id,
        dayId: day.id,
        seconds: day.items.reduce(
          (s, x) =>
            s + 60 + x.sets.length * 45 + (x.sets.length - 1) * x.restSeconds,
          300,
        ),
        picks: day.items.map((x) => ({
          itemId: x.id,
          exerciseId: x.exerciseId,
          reasons:
            x.exerciseId === item.exerciseId
              ? ["priority", "preferred", "familiar"]
              : req.programId
                ? ["existing"]
                : ["variety", "template"],
          sessionIds: x.exerciseId === item.exerciseId ? [record.id] : [],
        })),
      })),
    );
    return preview;
  }
  return { profile, library, program, paths, result, press, gym, record };
}
