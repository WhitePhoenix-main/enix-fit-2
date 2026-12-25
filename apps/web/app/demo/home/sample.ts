import { copy, toDisplayWeight, workoutText, type Locale } from "@enix/i18n";

export type Variant = "a" | "b" | "c";
export type Options = {
  variant: Variant;
  lang: Locale;
  theme: "dark" | "light";
  unit: "kg" | "lb";
};
export const initial: Options = {
  variant: "a",
  lang: "ru",
  theme: "dark",
  unit: "kg",
};

export function options(query: URLSearchParams): Options {
  const variant = query.get("variant");
  return {
    variant: variant === "b" || variant === "c" ? variant : "a",
    lang: query.get("lang") === "en" ? "en" : "ru",
    theme: query.get("theme") === "light" ? "light" : "dark",
    unit: query.get("unit") === "lb" ? "lb" : "kg",
  };
}

const ru = {
  next: "Следующий шаг",
  dayA: "День A · Верх тела",
  dayB: "День B · Низ тела",
  squat: "Гоблет-присед",
  choose: "Выбрать цель",
  change: "Изменить выбор",
  increase: "Разовая прибавка",
  reason: "Почему",
  chooseHint: "Дважды подряд вы сделали по восемь повторений в обоих подходах.",
  gym: "Для следующего веса в зале начните с шести.",
  keep: "Начать по плану",
  plan: "По программе",
  upcoming: "Ближайшее занятие",
  today: "К сегодняшней тренировке",
};
const en: typeof ru = {
  next: "Next step",
  dayA: "Day A · Upper body",
  dayB: "Day B · Lower body",
  squat: "Goblet squat",
  choose: "Choose a target",
  change: "Change target",
  increase: "One-time increase",
  reason: "Why",
  chooseHint: "You completed both sets of eight twice in a row.",
  gym: "This is the next available weight at your gym. Start with six reps.",
  keep: "Start as planned",
  plan: "Program target",
  upcoming: "Next workout",
  today: "Back to today",
};

// One fixed DP-B example for all three layouts, independent of any signed-in profile.
export const sample = ({ lang, unit }: Options, accepted: boolean) => {
  const t = copy[lang],
    labels = lang === "ru" ? ru : en;
  const mass = (kg: number) =>
    toDisplayWeight(kg, unit).toLocaleString(lang) +
    " " +
    workoutText[lang][unit];
  const date = (day: number) =>
    new Intl.DateTimeFormat(lang, {
      timeZone: "UTC",
      day: "numeric",
      month: "short",
    }).format(Date.UTC(2026, 11, day));
  const entry = (day: number, kg: number, count: number, reps: number) => ({
    day,
    kg,
    count,
    reps,
    volume: kg * count * reps,
    title: day === 9 ? labels.squat : t.lift,
    load: mass(kg) + " · " + count + " × " + reps,
    split: day === 9 ? labels.dayB : labels.dayA,
  });
  const first = entry(2, 50, 2, 8);
  const previous = entry(7, 50, 2, 8);
  const last = entry(9, 24, 3, 10);
  const offer = entry(12, 52.5, 2, 6);
  const today = accepted ? offer : entry(12, 50, 2, 6);
  const plan = mass(50) + " · 2 × 6–8";
  return {
    t,
    labels,
    date,
    mass,
    first,
    previous,
    last,
    offer,
    today,
    plan,
    target: accepted ? offer.load : plan,
    increase: "+" + mass(offer.kg - previous.kg),
  };
};

export type Sample = ReturnType<typeof sample>;
export type Entry = Sample["today"];
