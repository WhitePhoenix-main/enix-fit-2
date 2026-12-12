import type {
  Exercise,
  ProgramPlan,
  PlanBlock,
  PlanWeek,
  PlanDay,
  PlanItem,
  PlanGoal,
} from "@enix/api-client";

type Measure = "weight" | "repsMin" | "repsMax" | "rir" | "rpe";
export type DraftGoal = Omit<PlanGoal, Measure> & Record<Measure, string>;
export type DraftItem = Omit<PlanItem, "sets" | "restSeconds"> & {
  sets: DraftGoal[];
  restSeconds: string;
};
export type DraftDay = Omit<PlanDay, "items"> & { items: DraftItem[] };
type DraftWeek = Omit<PlanWeek, "weightDeltaPct"> & { weightDeltaPct: string };
export type DraftBlock = Omit<PlanBlock, "days" | "weeks"> & {
  days: DraftDay[];
  weeks: DraftWeek[];
};
export type Draft = Omit<ProgramPlan, "blocks"> & { blocks: DraftBlock[] };
type Movement = Pick<Exercise, "id" | "load">;
export const strategies = [
  "manual",
  "linear",
  "double",
  "percentage",
  "effort",
  "total",
  "custom",
] as const;
export const limits = {
  blocks: 6,
  days: 7,
  weeks: 12,
  items: 12,
  sets: 12,
  priorities: 3,
};
export const firstDate = "1970-01-01";
export const lastDate = "9998-01-01";

export function draftOf(plan: ProgramPlan, locale: "ru" | "en"): Draft {
  function number(value: number | null) {
    if (value === null) return "";
    return String(value).replace(".", locale === "ru" ? "," : ".");
  }
  return {
    ...plan,
    blocks: plan.blocks.map((block) => ({
      ...block,
      priorities: [...block.priorities],
      weeks: block.weeks.map((week) => ({
        ...week,
        weightDeltaPct: number(week.weightDeltaPct),
      })),
      days: block.days.map((day) => ({
        ...day,
        items: day.items.map((item) => ({
          ...item,
          restSeconds: number(item.restSeconds),
          sets: item.sets.map((goal) => ({
            ...goal,
            weight: number(goal.weight),
            repsMin: number(goal.repsMin),
            repsMax: number(goal.repsMax),
            rir: number(goal.rir),
            rpe: number(goal.rpe),
          })),
        })),
      })),
    })),
  };
}

export function freshGoal(previous?: DraftGoal): DraftGoal {
  return {
    kind: "work",
    repsMin: "8",
    repsMax: "12",
    weight: "",
    rir: "",
    rpe: "",
    ...previous,
    id: crypto.randomUUID(),
  };
}

export function freshItem(exerciseId: string): DraftItem {
  return {
    id: crypto.randomUUID(),
    exerciseId,
    alternativeId: null,
    strategy: "manual",
    group: 0,
    restSeconds: "90",
    sets: [freshGoal()],
  };
}

export function replaceExercise(
  item: DraftItem,
  previous: Movement | undefined,
  next: Movement,
): DraftItem {
  return {
    ...item,
    exerciseId: next.id,
    alternativeId: next.id === item.alternativeId ? null : item.alternativeId,
    sets:
      previous?.load === next.load
        ? item.sets
        : item.sets.map((goal) => ({ ...goal, weight: "" })),
  };
}

function validDate(value: string) {
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || value < firstDate || value > lastDate)
    return false;
  const date = new Date(value + "T00:00:00Z");
  return (
    Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value
  );
}

function validZone(zone: string) {
  if (zone === "UTC") return true;
  if (zone.length > 128 || !zone.includes("/")) return false;
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone });
    return true;
  } catch {
    return false;
  }
}

function freeWeekday(days: DraftDay[], start: string) {
  const first = validDate(start)
    ? new Date(start + "T00:00:00Z").getUTCDay() || 7
    : 1;
  for (let offset = 0; offset < 7; offset++) {
    const weekday = ((first + offset - 1) % 7) + 1;
    if (!days.some((day) => day.weekday === weekday)) return weekday;
  }
  return null;
}

// Keep previous weekday choices in the draft while editing a floating plan.
// Only fixed plans send them to the API.
export function setMode(plan: Draft, mode: ProgramPlan["mode"]): Draft {
  if (mode === "floating") return { ...plan, mode };
  return {
    ...plan,
    mode,
    blocks: plan.blocks.map((block) => {
      const days = block.days.map((day) => ({ ...day }));
      for (const day of days) day.weekday ??= freeWeekday(days, plan.startOn);
      return { ...block, days };
    }),
  };
}

export function newDay(
  plan: Draft,
  days: DraftDay[],
  name: string,
  source?: DraftDay,
): DraftDay {
  return {
    id: crypto.randomUUID(),
    name,
    weekday: plan.mode === "fixed" ? freeWeekday(days, plan.startOn) : null,
    items:
      source?.items.map((item) => ({
        ...item,
        id: crypto.randomUUID(),
        sets: item.sets.map(freshGoal),
      })) ?? [],
  };
}

export function move<T>(rows: T[], index: number, step: number) {
  const to = index + step;
  if (index < 0 || index >= rows.length || to < 0 || to >= rows.length)
    return rows;
  const next = [...rows];
  next.splice(to, 0, ...next.splice(index, 1));
  return next;
}

export type IssueCode =
  | "name"
  | "date"
  | "structure"
  | "delta"
  | "weekday"
  | "items"
  | "exercise"
  | "alternative"
  | "rest"
  | "weight"
  | "reps"
  | "range"
  | "rir"
  | "rpe";
export type Issue = {
  key: string;
  code: IssueCode;
  blockId?: string;
  dayId?: string;
};
type Result = { value: ProgramPlan | null; issues: Issue[] };

// Never coerce an empty field into zero or round an invalid value to fit a limit.
function parse(
  value: string,
  low: number,
  high: number,
  scale: "int" | "half" | "decimal" = "int",
) {
  const raw = value.trim().replace(",", ".").replace(/^−/, "-");
  const format =
    scale === "int"
      ? low < 0
        ? /^[+-]?\d+$/
        : /^\d+$/
      : /^(?:\d+(?:\.\d{1,3})?|\.\d{1,3})$/;
  if (!format.test(raw)) return null;
  const n = Number(raw);
  if (n < low || n > high || (scale === "half" && !Number.isInteger(n * 2)))
    return null;
  return n;
}

export function compilePlan(
  plan: Draft,
  catalog: Movement[],
  muscles: string[],
): Result {
  const issues: Issue[] = [];
  const lookup = new Map(catalog.map((row) => [row.id, row]));
  const ids = new Set<string>();
  const fixed = plan.mode === "fixed";
  let blockId: string | undefined;
  let dayId: string | undefined;
  function issue(key: string, code: IssueCode) {
    issues.push({ key, code, blockId, dayId });
  }
  function identity(id: string) {
    const key = id.toLowerCase();
    if (
      !/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/.test(key) ||
      key === "00000000-0000-0000-0000-000000000000" ||
      ids.has(key)
    )
      issue(id, "structure");
    ids.add(key);
  }
  function name(id: string, text: string) {
    if (!text.trim() || text.length > 64 || /\p{Cc}/u.test(text))
      issue(id + ".name", "name");
    return text.trim();
  }
  function size(items: unknown[], key: keyof typeof limits, id: string) {
    if (!items.length || items.length > limits[key])
      issue(id, key === "items" ? "items" : "structure");
  }
  function goalValue(goal: DraftGoal, bodyweight: boolean): PlanGoal {
    identity(goal.id);
    const min = parse(goal.repsMin, 1, 999);
    const max = parse(goal.repsMax, 1, 999);
    const weight = parse(goal.weight, 0, 49999.999, "decimal");
    const rir = parse(goal.rir, 0, 10, "half");
    const rpe = parse(goal.rpe, 1, 10, "half");
    if (goal.kind !== "warmup" && goal.kind !== "work")
      issue(goal.id, "structure");
    if (goal.weight.trim() && (weight === null || bodyweight))
      issue(goal.id + ".weight", "weight");
    if (min === null) issue(goal.id + ".repsMin", "reps");
    if (max === null) issue(goal.id + ".repsMax", "reps");
    if (min !== null && max !== null && min > max)
      issue(goal.id + ".repsMax", "range");
    if (goal.rir.trim() && rir === null) issue(goal.id + ".rir", "rir");
    if (goal.rpe.trim() && rpe === null) issue(goal.id + ".rpe", "rpe");
    return { ...goal, weight, repsMin: min ?? 0, repsMax: max ?? 0, rir, rpe };
  }
  function itemValue(item: DraftItem): PlanItem {
    identity(item.id);
    const exercise = lookup.get(item.exerciseId);
    if (!exercise) issue(item.id + ".exercise", "exercise");
    if (
      item.alternativeId !== null &&
      (!lookup.has(item.alternativeId) ||
        item.alternativeId === item.exerciseId)
    )
      issue(item.id + ".alternative", "alternative");
    if (
      !strategies.some((key) => item.strategy === key) ||
      !Number.isInteger(item.group) ||
      item.group < 0 ||
      item.group > 12
    )
      issue(item.id, "structure");
    const rest = parse(item.restSeconds, 0, 3600);
    if (rest === null) issue(item.id + ".rest", "rest");
    size(item.sets, "sets", item.id);
    return {
      ...item,
      restSeconds: rest ?? 0,
      sets: item.sets.map((goal) =>
        goalValue(goal, exercise?.load === "bodyweight"),
      ),
    };
  }
  function blockValue(block: DraftBlock): PlanBlock {
    blockId = block.id;
    dayId = undefined;
    identity(block.id);
    const blockName = name(block.id, block.name);
    const priorities = new Set(block.priorities);
    if (
      priorities.size > limits.priorities ||
      priorities.size !== block.priorities.length ||
      block.priorities.some((key) => !muscles.includes(key))
    )
      issue(block.id, "structure");
    size(block.weeks, "weeks", block.id);
    const weeks = block.weeks.map((week, n) => {
      const delta = parse(week.weightDeltaPct, -100, 100);
      if (delta === null) issue(block.id + ".week." + n, "delta");
      return { ...week, weightDeltaPct: delta ?? 0 };
    });
    size(block.days, "days", block.id);
    const used = new Set<number>();
    const days = block.days.map((day) => {
      dayId = day.id;
      identity(day.id);
      const dayName = name(day.id, day.name);
      const weekday = fixed ? day.weekday : null;
      if (fixed) {
        if (
          weekday === null ||
          !Number.isInteger(weekday) ||
          weekday < 1 ||
          weekday > 7 ||
          used.has(weekday)
        )
          issue(day.id + ".weekday", "weekday");
        else used.add(weekday);
      }
      size(day.items, "items", day.id + ".items");
      return {
        ...day,
        name: dayName,
        weekday,
        items: day.items.map(itemValue),
      };
    });
    return { ...block, name: blockName, weeks, days };
  }

  const title = name("program", plan.name);
  if (!validDate(plan.startOn)) issue("program.date", "date");
  if (
    !validZone(plan.timeZone) ||
    !["floating", "fixed"].includes(plan.mode) ||
    !["kg", "lb"].includes(plan.unit)
  )
    issue("program", "structure");
  size(plan.blocks, "blocks", "program");
  const blocks = plan.blocks.map(blockValue);
  return {
    issues,
    value: issues.length ? null : { ...plan, name: title, blocks },
  };
}
