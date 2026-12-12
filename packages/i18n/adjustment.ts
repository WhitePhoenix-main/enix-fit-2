export const adjustmentText = {
  ru: {
    open: "Enix Engine",
    close: "Скрыть рекомендации",
    apply: "Начать с изменениями",
    original: "Начать по исходному плану",
    accepted: "Принято на эту тренировку",
    applied: "Цель на эту тренировку",
    initial: "Исходная цель",
    online:
      "Для расчёта нужна сеть. Уже принятые цели доступны после синхронизации.",
    stale: "Данные изменились. Обновите программу и повторите расчёт.",
    invalid: "Проверьте условия правила и выбранный вес.",
    failed:
      "Не удалось получить подтверждение. Повторите отправку или обновите данные.",
    refresh: "Обновить данные",
    retry: "Повторить отправку",
    cache:
      "Не удалось обновить цели на устройстве. Проверьте синхронизацию перед автономным запуском.",
    unavailable:
      "Не удалось загрузить рекомендации. Можно начать тренировку по исходному плану.",
    syncing: "Проверяем принятые цели…",
  },
  en: {
    open: "Enix Engine",
    close: "Hide suggestions",
    apply: "Start with changes",
    original: "Start with original plan",
    accepted: "Accepted for this workout",
    applied: "Target for this workout",
    initial: "Original target",
    online:
      "Connect to calculate suggestions. Accepted targets are available after sync.",
    stale: "Data has changed. Refresh the program and calculate again.",
    invalid: "Check the rule settings and selected weight.",
    failed: "No confirmation received. Retry the request or refresh the data.",
    refresh: "Refresh data",
    retry: "Retry request",
    cache:
      "Could not update targets on this device. Check sync before starting offline.",
    unavailable:
      "Could not load suggestions. You can start with the original plan.",
    syncing: "Checking accepted targets…",
  },
} as const;
