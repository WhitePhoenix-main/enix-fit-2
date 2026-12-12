import { create } from "zustand";
import { toDisplayWeight, type Locale } from "@enix/i18n";

export const concepts = {
  carbon: "A · Carbon",
  pulse: "B · Pulse",
  tempo: "C · Tempo",
};
export type Concept = keyof typeof concepts;
export type Screen = "home" | "workout" | "progress";
export type State = "normal" | "loading" | "error" | "empty" | "offline";
export type Unit = "kg" | "lb";

export const sessions = [
  { day: 9, exercise: "lower", kg: 6580, minutes: 56 },
  { day: 7, exercise: "upperB", kg: 5840, minutes: 48 },
  { day: 5, exercise: "lowerB", kg: 6420, minutes: 52 },
] as const;
export const exercises = [
  { id: "bench", weight: 80, reps: 8, count: 4 },
  { id: "pull", weight: 65, reps: 10, count: 3 },
  { id: "press", weight: 40, reps: 10, count: 3 },
  { id: "row", weight: 60, reps: 10, count: 3 },
  { id: "curl", weight: 25, reps: 12, count: 3 },
  { id: "triceps", weight: 30, reps: 12, count: 3 },
] as const;
export const weeks = [7950, 9230, 8870, 10240, 9550, 10800, 10950, 12420];
export const dates = [
  "19.10",
  "26.10",
  "02.11",
  "09.11",
  "16.11",
  "23.11",
  "30.11",
  "07.12",
];
export const benchHistory = [70, 72.5, 72.5, 75, 77.5, 75, 77.5, 80];
export const setCount = exercises.reduce((total, x) => total + x.count, 0);
export const weight = (kg: number, unit: Unit, lang: Locale) =>
  toDisplayWeight(kg, unit).toLocaleString(lang === "ru" ? "ru-RU" : "en-US", {
    maximumFractionDigits: 1,
  });
export const duration = (seconds: number) =>
  [Math.floor(seconds / 60), seconds % 60]
    .map((n) => String(n).padStart(2, "0"))
    .join(":");
export const asKg = (value: number, unit: Unit) =>
  unit === "kg" ? value : value * 0.45359237;
export const createSets = () =>
  exercises.map((x, i) =>
    Array.from({ length: x.count }, (_, j) => ({
      kg: Number(x.weight),
      reps: Number(x.reps),
      done: i === 0 && j < 2,
    })),
  );
type Demo = {
  concept: Concept;
  screen: Screen;
  theme: "dark" | "light";
  lang: Locale;
  unit: Unit;
  state: State;
  ready: boolean;
  freeze: boolean;
  index: number;
  sets: ReturnType<typeof createSets>;
  paused: boolean;
  finished: boolean;
  elapsed: number;
  rest: number;
};
const initial: Demo = {
  concept: "carbon",
  theme: "dark",
  lang: "ru",
  unit: "kg",
  screen: "home",
  state: "normal",
  ready: false,
  freeze: false,
  index: 0,
  sets: createSets(),
  paused: false,
  finished: false,
  elapsed: 1092,
  rest: 78,
};
export const useDemo = create<Demo>(() => initial);
export const update = useDemo.setState;
export function initialize(params: URLSearchParams) {
  const concept = params.get("concept"),
    screen = params.get("screen"),
    state = params.get("state");
  update({
    ...initial,
    ready: true,
    freeze: params.get("freeze") === "1",
    concept: concept === "pulse" || concept === "tempo" ? concept : "carbon",
    theme: params.get("theme") === "light" ? "light" : "dark",
    unit: params.get("unit") === "lb" ? "lb" : "kg",
    lang: params.get("lang") === "en" ? "en" : "ru",
    screen: screen === "workout" || screen === "progress" ? screen : "home",
    state:
      state === "empty" ||
      state === "error" ||
      state === "loading" ||
      state === "offline"
        ? state
        : "normal",
  });
}
export function changeSet(
  setIndex: number,
  patch: Partial<Demo["sets"][number][number]>,
) {
  update((d) => ({
    sets: d.sets.map((list, i) =>
      i === d.index
        ? list.map((set, j) => (j === setIndex ? { ...set, ...patch } : set))
        : list,
    ),
    rest: patch.done === true ? 120 : d.rest,
  }));
}
export function navigate(screen: Screen) {
  update({ screen, state: "normal" });
  window.scrollTo(0, 0);
}
export function restart() {
  update({
    sets: createSets(),
    index: 0,
    paused: false,
    finished: false,
    elapsed: initial.elapsed,
    rest: initial.rest,
  });
  navigate("workout");
}
