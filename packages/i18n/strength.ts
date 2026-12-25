const ru = {
  firstDay: "Первый день с записью",
  lastDay: "Последний день с записью",
  singleDay: "Данные только за один день",
  difference: "Разница",
  rep: "повт.",
  reps: "повт.",
  repsAt: (load: string) => "Повторы с весом " + load,
  assistedAt: (load: string) => "Повторы с противовесом " + load,
  openSet: "Открыть исходный подход",
};

const en: typeof ru = {
  firstDay: "First day with data",
  lastDay: "Last day with data",
  singleDay: "Only one day of data",
  difference: "Change",
  rep: "rep",
  reps: "reps",
  repsAt: (load) => "Reps at " + load,
  assistedAt: (load) => "Reps with " + load + " assistance",
  openSet: "Open original set",
};

export const strengthText = { ru, en };
