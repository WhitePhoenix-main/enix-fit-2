const ru = {
  title: "Прогресс",
  period: "Период",
  compare: "Сравнить с периодом",
  choose: "Выбрать даты",
  custom: "Свои даты",
  apply: "Показать",
  cancel: "Отмена",
  presets: ["7 дней", "28 дней", "90 дней"],
  from: "Начало",
  to: "Конец",
  rangeError:
    "Проверьте даты. Каждый период должен содержать от 1 до 366 дней.",
  overlap: "Периоды пересекаются. Общие дни попадут в обе выборки.",
  lengths: "Периоды разной длины. Учитывайте это при сравнении итогов.",
  empty: "В этих периодах нет тренировок",
  hint: "Выберите другие даты или завершите первую тренировку. В расчёт входят только отмеченные подходы.",
  start: "К тренировкам",
  offline:
    "Для пересчёта прогресса нужна сеть. Дневник доступен на подготовленном устройстве.",
  pending:
    "Есть неподтверждённые записи. Прогресс обновится после синхронизации дневника.",
  loading: "Считаем показатели…",
  failed: "Не удалось загрузить прогресс.",
  retry: "Обновить",
  source: "Исходная тренировка",
  changed:
    "Запись изменилась. Обновите статистику, чтобы увидеть актуальные значения.",
  recovery: "Восстановление перед тренировкой",
  optional: "По желанию",
  skip: "Не оценивать",
  scale: ["Очень низкое", "Низкое", "Среднее", "Хорошее", "Отличное"],
  time: "Даты по часовому поясу каждой тренировки",
};
const en: typeof ru = {
  title: "Progress",
  period: "Date range",
  compare: "Compare with",
  choose: "Choose dates",
  custom: "Custom",
  apply: "Show report",
  cancel: "Cancel",
  presets: ["7 days", "28 days", "90 days"],
  from: "From",
  to: "To",
  rangeError: "Check the dates. Each period must cover 1 to 366 days.",
  overlap: "These periods overlap. Shared days count in both.",
  lengths:
    "The periods differ in length. Keep that in mind when comparing totals.",
  empty: "No workouts in these periods",
  hint: "Choose different dates or finish your first workout. Only completed sets are included.",
  start: "Go to workouts",
  offline:
    "Connect to refresh progress. You can still log workouts on a prepared device.",
  pending:
    "Some changes have not synced yet. Progress will update after your workout log syncs.",
  loading: "Calculating progress…",
  failed: "Could not load progress.",
  retry: "Refresh",
  source: "Source workout",
  changed:
    "This workout has changed. Refresh the report to see the latest values.",
  recovery: "Recovery before the workout",
  optional: "Optional",
  skip: "No rating",
  scale: ["Very low", "Low", "Fair", "Good", "Excellent"],
  time: "Dates use each workout’s time zone",
};
export const reportText = { ru, en };
