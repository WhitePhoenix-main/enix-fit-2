import type {
  ProgramBook,
  ProgramView,
  WorkoutSession,
} from "@enix/api-client";
import { todayInZone } from "../programs/schedule";
import type { HistoryRow } from "../training/historyModel";
import { elapsed } from "../training/model";

/** Programs are already projected with asOf at the plan's own civil date. A
 * deliberately pinned plan remains selected even when its cycle is over. */
export function chosenProgram(
  book: ProgramBook,
  history: readonly WorkoutSession[],
  now: Date,
): ProgramView | null {
  const pinned = book.programs.find((p) => p.id === book.primaryProgramId);
  if (pinned) return pinned;
  const available = book.programs.filter((p) => p.next !== null);
  if (!available.length) return book.programs[0] ?? null;
  const recent = new Map<string, number>();
  history.forEach(({ plan }, n) => {
    const id = plan?.reference.programId;
    if (id && !recent.has(id)) recent.set(id, n);
  });
  const ranks = available.map((p) => {
    const day = p.next?.date;
    const scheduled = day && p.plan.mode === "fixed";
    const rank = !scheduled
      ? 1
      : day === todayInZone(p.plan.timeZone, now)
        ? 0
        : 2;
    return {
      p,
      rank,
      date: rank === 2 ? day! : "",
      index: recent.get(p.id) ?? Infinity,
    };
  });
  ranks.sort(
    (a, b) =>
      a.rank - b.rank || a.date.localeCompare(b.date) || a.index - b.index,
  );
  return ranks[0]!.p;
}
export function weekFacts(
  rows: HistoryRow[],
  week: readonly { date: string }[],
) {
  const days = new Set(week.map((day) => day.date));
  const sessions = rows.filter((s) => days.has(s.date));
  const timed =
    sessions.length > 0 && sessions.every((row) => row.duration !== null);
  return {
    sessions: sessions.length,
    done: sessions.reduce((n, row) => n + row.done, 0),
    minutes: timed
      ? Math.round(
          sessions.reduce(
            (n, row) =>
              n + elapsed(row.session, Date.parse(row.session.finishedAt!)),
            0,
          ) / 60000,
        )
      : null,
    dates: new Set(sessions.map((s) => s.date)),
  };
}
