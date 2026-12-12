import type { PlanSlot, PlanSnapshot, ProgramView } from "@enix/api-client";

// A goal is stored to three decimal places. The largest scaled numerator is
// below 10^10, so integer arithmetic is exact even at the +100% limit.
function weeklyWeight(weight: number | null, delta: number) {
  if (weight === null) return null;
  const thousandths = Math.round(weight * 1000);
  return Math.floor((thousandths * (100 + delta) + 50) / 100) / 1000;
}

export function planSnapshot(
  program: ProgramView,
  slot: PlanSlot,
): PlanSnapshot {
  const block = program.plan.blocks.find((b) => b.id === slot.blockId);
  const day = block?.days.find((d) => d.id === slot.dayId);
  const week = block?.weeks[slot.week - 1];
  if (!block || !day || !week) throw new RangeError("Invalid program slot");
  return {
    reference: {
      programId: program.id,
      version: program.version,
      slotId: slot.id,
    },
    programName: program.plan.name,
    blockName: block.name,
    week: slot.week,
    deload: week.deload,
    weightDeltaPct: week.weightDeltaPct,
    // CoachDay already contains this week’s effective targets.
    day: slot.coachDay
      ? structuredClone(slot.coachDay)
      : {
          ...day,
          items: day.items.map((item) => ({
            ...item,
            sets: item.sets.map((goal) => ({
              ...goal,
              weight: weeklyWeight(goal.weight, week.weightDeltaPct),
            })),
          })),
        },
  };
}

export function hasCoachEdits(program: ProgramView) {
  return program.slots.some(
    (slot) => slot.status === "pending" && slot.coachDay,
  );
}

export function daysInWeek(
  program: ProgramView,
  blockId: string,
  week: number,
) {
  return program.slots
    .filter((slot) => slot.blockId === blockId && slot.week === week)
    .sort(
      (a, b) =>
        (a.date ?? "").localeCompare(b.date ?? "") || a.ordinal - b.ordinal,
    );
}

export function todayInZone(timeZone: string, now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  return ["year", "month", "day"]
    .map((type) => parts.find((part) => part.type === type)!.value)
    .join("-");
}

// Keep the cached order (date, ordinal) and never rewrite the source snapshot.
export function asOf(program: ProgramView, now: Date): ProgramView {
  if (program.plan.mode !== "fixed") return program;
  const today = todayInZone(program.plan.timeZone, now);
  const overdue = (slot: PlanSlot) =>
    slot.status === "pending" && slot.date !== null && slot.date < today;
  if (!program.slots.some(overdue)) return program;
  const slots = program.slots.map((slot) =>
    overdue(slot) ? { ...slot, status: "skipped" as const } : slot,
  );
  const next =
    slots.find((slot) => slot.status === "started") ??
    slots.find((slot) => slot.status === "pending") ??
    null;
  return { ...program, slots, next };
}

export function slotActions(
  program: ProgramView,
  slot: PlanSlot,
  today: string,
) {
  const pending = slot.status === "pending";
  const fixed = program.plan.mode === "fixed";
  const move = fixed && pending && slot.date !== null && slot.date >= today;
  return {
    move,
    skip: fixed ? move : pending && program.next?.id === slot.id,
    start: pending && program.next?.id === slot.id,
  };
}

export const maxMoveDate = "9998-01-01";
export function minMoveDate(program: ProgramView, today: string) {
  return program.plan.startOn > today ? program.plan.startOn : today;
}

export function moveDateIssue(
  program: ProgramView,
  slot: PlanSlot,
  date: string,
  today: string,
) {
  if (!slotActions(program, slot, today).move) return "unavailable";
  const value = new Date(date + "T00:00:00Z");
  if (
    !Number.isFinite(value.getTime()) ||
    value.toISOString().slice(0, 10) !== date ||
    date > maxMoveDate
  )
    return "invalid";
  if (date < minMoveDate(program, today)) return "tooEarly";
  if (date === slot.date) return "unchanged";
  if (
    program.slots.some(
      (other) => other.date === date && other.status !== "skipped",
    )
  )
    return "occupied";
  return null;
}
