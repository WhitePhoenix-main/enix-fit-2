export type Locale = "ru" | "en";
export const statusText = {
  ru: {
    title: "Состояние сервисов",
    checking: "Проверяем соединение…",
    online: "API и PostgreSQL доступны",
    unavailable: "Сервис недоступен",
    retry: "Проверить ещё раз",
  },
  en: {
    title: "Service status",
    checking: "Checking connection…",
    online: "API and PostgreSQL are ready",
    unavailable: "Service unavailable",
    retry: "Check again",
  },
} satisfies Record<Locale, Record<string, string>>;

export const toDisplayWeight = (kg: number, unit: "kg" | "lb") =>
  Math.round((unit === "kg" ? kg : kg / 0.45359237) * 10) / 10;
export { copy } from "./demo";
export { accountText } from "./account";
export { homeText } from "./home";
export { libraryText, type LibraryText } from "./library";
export { workoutText, type WorkoutText } from "./training";
export { summaryText } from "./summary";
export { editorText } from "./editor";
export { offlineText } from "./offline";
export { conflictActionText } from "./conflictAction";
export { programText } from "./programs";
export { builderText } from "./builder";
export { scheduleText } from "./schedule";
export { engineText } from "./engine";
export { adjustmentText } from "./adjustment";
export { analyticsText } from "./analytics";
export { strengthText } from "./strength";
export { reportText } from "./report";
export { plannerText } from "./planner";
export { bodyText } from "./body";
export { photoText } from "./photos";
export { coachText } from "./coach";
export { coachSetsText } from "./coachSets";
export { transferText } from "./transfer";
export { deletionText } from "./deletion";
export { billingText } from "./billing";
export { weekComparisonText } from "./weekComparison";
export { socialText } from "./social";
