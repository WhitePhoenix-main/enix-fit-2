import type { Locale } from "@enix/i18n";
export const pages = [
  "home",
  "features",
  "pricing",
  "trainers",
  "help",
  "legal",
] as const;
export type SitePage = (typeof pages)[number];
export const locales = ["ru", "en"] as const;
export const pathFor = (lang: Locale, page: SitePage) =>
  "/" + lang + (page === "home" ? "" : "/" + page);
// This local preview never advertises a public host, even behind a proxy.
export const origin = "http://127.0.0.1:3000";
export const address = (lang: Locale, page: SitePage) =>
  origin + pathFor(lang, page);
export const siteMap = {
  ru: {
    home: [
      "Главная",
      "Дневник силовых тренировок",
      "Планируйте занятия, записывайте подходы и следите за прогрессом в Enix Fit. Попробуйте дневник на примере без регистрации.",
    ],
    features: [
      "Возможности",
      "Тренировки и прогресс",
      "Распишите тренировочную неделю, отмечайте вес и повторения, смотрите историю упражнений и решайте, когда менять нагрузку.",
    ],
    pricing: [
      "Тарифы",
      "Сравнение Free, Pro и Trainer",
      "Сравните доступ к дневнику, стратегиям прогрессии, планированию и кабинету тренера в тестовой версии Enix Fit.",
    ],
    trainers: [
      "Для тренеров",
      "Работа с клиентами",
      "Приглашайте клиентов, предлагайте программы и обсуждайте результаты. Каждую правку будущей тренировки подтверждает клиент.",
    ],
    help: [
      "Справка",
      "Справочный центр",
      "Узнайте, как начать тренировку, подготовить дневник к работе без сети, перенести записи и управлять доступом тренера.",
    ],
    legal: [
      "Документы",
      "Приватность и условия использования",
      "Проекты документов локальной версии Enix Fit о хранении записей, разрешениях, экспорте и удалении аккаунта.",
    ],
  },
  en: {
    home: [
      "Home",
      "Strength training log",
      "Plan workouts, log sets and track progress in Enix Fit. Try a sample workout without creating an account.",
    ],
    features: [
      "Features",
      "Workouts and progress",
      "Schedule your training week, record weights and reps, review exercise history and decide when to change the load.",
    ],
    pricing: [
      "Plans",
      "Free, Pro and Trainer compared",
      "Compare workout logging, progression strategies, program planning and coaching tools in the Enix Fit preview.",
    ],
    trainers: [
      "For coaches",
      "Working with clients",
      "Invite clients, share programs and discuss results. Clients approve each proposed change to an upcoming workout.",
    ],
    help: [
      "Help",
      "Help center",
      "Learn how to start a workout, prepare for offline training, move your history and manage coach access.",
    ],
    legal: [
      "Documents",
      "Privacy and terms of use",
      "Draft documents for the local Enix Fit preview covering data storage, sharing, exports and account deletion.",
    ],
  },
} as const;
