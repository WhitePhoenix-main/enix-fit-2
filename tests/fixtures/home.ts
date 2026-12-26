import type {
  ProgramBook,
  TrainingLog,
  WorkoutSession,
} from "@enix/api-client";
import { enqueue, snapshot } from "../../apps/web/app/offline/queue";
import { plannedStart } from "../../apps/web/app/programs/model";
import { example } from "./engine";

export const homeTime = "2026-12-12T10:18:12Z";
export function homeExample(
  locale: "ru" | "en" = "ru",
  theme: "light" | "dark" = "dark",
) {
  const { profile, library, program, engine, card } = example(locale, theme);
  const ru = locale === "ru",
    userId = profile.id;
  profile.displayName = ru ? "Алексей" : "Alex";
  profile.entitlements = {
    tier: "free",
    pro: false,
    trainer: false,
    expiresAt: null,
  };
  program.plan.blocks[0]!.days[0]!.name = ru ? "Верх тела A" : "Upper body A";
  const book: ProgramBook = { userId, programs: [program] };
  const log: TrainingLog = { userId, active: null, history: [] };
  function session(day: number, at: string): WorkoutSession {
    const p = { ...program, next: program.slots[day]! };
    const cmd = plannedStart(profile, p);
    const s = enqueue(
      snapshot(
        profile,
        library,
        { userId, active: null, history: [] },
        { userId, programs: [p] },
      ),
      cmd,
      at,
    ).session;
    s.plan!.reference.slotId = crypto.randomUUID();
    s.status = "completed";
    s.finishedAt = new Date(Date.parse(at) + 52 * 60000).toISOString();
    s.revision = 7;
    // The sample day's goals have no weight. Only its completed facts do.
    for (const entry of s.data.entries) {
      const exercise = library.exercises.find(
        (ex) => ex.id === entry.exerciseId,
      );
      for (const set of entry.sets) {
        set.done = true;
        set.reps = 8;
        if (exercise?.media === "goblet")
          set.weight = s.unit === "kg" ? 20 : 45;
        if (exercise?.media === "dumbbellRdl")
          set.weight = s.unit === "kg" ? 12.5 : 25;
      }
    }
    return s;
  }
  const a = session(0, "2026-12-07T10:00:00Z");
  const b = session(1, "2026-12-09T10:00:00Z");
  b.data.title = ru ? "Низ тела B" : "Lower body B";
  b.data.notes = ru ? "Ровный темп" : "Steady pace";
  log.history = [b, a];
  card.result.ruleVersion = "ENIX-PROG-02";
  card.decision = "accepted";
  card.acceptedWeight = card.result.proposedWeight;
  const second = { ...structuredClone(program), id: crypto.randomUUID() };
  second.plan.name = ru ? "Гантели дома" : "Dumbbells at home";
  second.plan.blocks[0]!.days[0]!.name = ru
    ? "День с гантелями"
    : "Dumbbell day";
  second.slots.forEach((slot) => (slot.id = crypto.randomUUID()));
  second.next = second.slots[0]!;
  return { profile, library, program, second, book, log, engine, card };
}
