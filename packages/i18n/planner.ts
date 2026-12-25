const ru = {
  generate: "Подбор программы",
  optimize: "Оптимизация программы",
  generationLead:
    "Соберите пример из упражнений каталога. Уточнить цели и задать вес можно в редакторе.",
  optimizationLead:
    "Сравните варианты и выберите правки. Текущая версия останется без изменений до сохранения в редакторе.",
  settings: "Параметры",
  goal: "Цель",
  strength: "Сила",
  hypertrophy: "Рост мышц",
  experience: "Опыт",
  new: "Начинаю",
  regular: "Тренируюсь регулярно",
  experienced: "Большой опыт",
  frequency: "Занятий в неделю",
  cycle: "Дней в цикле",
  minutes: "Минут на занятие",
  minuteLimit: "От 10 до 180 минут",
  min: "мин",
  floatingHelp:
    "Частота и длина цикла независимы. Можно тренироваться три раза в неделю и проходить четыре дня по очереди.",
  fixedHelp:
    "Выберите дни недели. Каждый отмеченный день — одно занятие в неделю. Пример рассчитан на четыре недели.",
  locked:
    "Расписание и единицы исходного плана сохранятся. Показаны параметры первого блока.",
  resources: "Условия занятий",
  manual: "Выбрать вручную",
  equipmentHint:
    "Упражнения без инвентаря доступны всегда. Проверяется наличие снарядов, без подбора веса.",
  priorityHint:
    "До трёх групп. Для каждой потребуется упражнение, где она основная.",
  priorityCheck:
    "Проверка охватывает весь цикл. Приоритеты в исходных блоках не меняются.",
  filters: "Предпочтения и исключения",
  limits:
    "До 100 упражнений в каждом списке. Предпочтение не гарантирует выбор. Исключения действуют и на запасные упражнения.",
  allPulls: "Все направления тяги",
  movements: "Исключить типы движений",
  prefer: "В приоритете",
  exclude: "Исключить",
  more: "Показать ещё",
  preview: "Собрать пример",
  check: "Проверить программу",
  recompute: "Проверить выбор",
  edit: "В редактор",
  change: "К параметрам",
  privacy:
    "По запросу учитываются до 50 последних завершённых тренировок. Результат можно изменить или отменить.",
  working: "Проверяем условия…",
  offline:
    "Для проверки нужен доступ к серверу. После подключения запустите расчёт ещё раз.",
  errors: {
    minutes: "Введите целое число от 10 до 180.",
    date: "Укажите существующую дату с 01.01.1970 по 01.01.9998.",
    weekdays: "Выберите хотя бы один день недели.",
    frequency: "Укажите от одного до семи занятий и дней цикла.",
    priorities: "Выберите до трёх разных мышечных групп.",
    library:
      "Список упражнений или залов изменился. Вернитесь к программам и обновите данные.",
    limit: "Можно отметить до 100 предпочтений и 100 исключений.",
    selection:
      "Варианты изменились. Запустите проверку программы заново и повторите выбор.",
    invalid: "Проверьте параметры программы и выбранные упражнения.",
    unavailable:
      "Не удалось получить расчёт. Проверьте соединение и повторите запрос.",
    busy: "Слишком много запросов. Повторите чуть позже.",
    conflict:
      "Версия программы изменилась. Вернитесь к программам и откройте актуальную версию.",
    session: "Доступ изменился. Проверьте вход в аккаунт.",
  },
  proposed: "Вариант программы",
  analysis: "Проверка программы",
  blocked: "Условия несовместимы",
  info: "Что учесть",
  clear: "Условия выполнены",
  history: "Проверено тренировок",
  catalog: "Упражнений в каталоге",
  draft: "План по дням",
  dayEstimate: "Оценка времени",
  minimum: "Минимум для одного упражнения",
  estimate:
    "Примерная длительность включает 5 минут на подготовку, минуту на каждое упражнение, 45 секунд на подход и отдых между подходами.",
  template:
    "Диапазоны повторов и паузы — примеры. Вес новых упражнений задаётся вручную.",
  changes: "Варианты правок",
  selected: "Выбрано",
  toggle: "Включить правку",
  before: "Было",
  after: "Предложено",
  replacement:
    "При замене упражнения старые цели и разминка не переносятся. Проверьте новые подходы в редакторе.",
  choose:
    "Отметьте нужные изменения и проверьте выбор. Сохранить можно только подтверждённый вариант.",
  stale:
    "Выбор изменился. Проверьте его заново, чтобы увидеть актуальные ограничения и план.",
  noPatches: "Нет отдельных правок для этих условий.",
  noSolution:
    "Измените параметры или отредактируйте исходную программу вручную.",
  noDraft: "Черновик недоступен. Устраните конфликты и повторите проверку.",
  missingGear: "Не хватает инвентаря",
  preferredGear: "Для выбранного упражнения не хватает инвентаря",
  noPicks: "Для этого дня не найдено подходящих упражнений.",
  sessions: "Совпадения в дневнике",
  missingHistory: "Часть записей недоступна. Обновите список тренировок.",
  previewOnly:
    "Это предварительный расчёт. Сохранение доступно только в редакторе.",
  selectedNone: "Пока нет выбранных правок.",
  issue: {
    preferredExcluded: "Предпочитаемое упражнение также попало в исключения.",
    preferredEquipment: "Для предпочтения не хватает инвентаря.",
    noExercise:
      "В каталоге нет подходящих упражнений. Проверьте инвентарь и исключения.",
    time: "Занятие не укладывается в лимит времени.",
    priority:
      "В плане нет доступного упражнения с этой основной мышечной группой.",
    excluded: "Упражнение или тип движения исключён.",
    equipment: "Для упражнения не хватает инвентаря.",
    alternative: "Запасное упражнение исключено или недоступно.",
    duplicate: "Одно упражнение повторяется в течение дня.",
    noPull: "Нет тягового движения. Проверьте состав каталога и условия.",
    noHinge:
      "Нет наклона в тазобедренных суставах. Проверьте доступные упражнения.",
    noHistory: "Сопоставимых рабочих подходов в недавних тренировках нет.",
    preferredMissing: "Предпочтение не вошло в вариант программы.",
  },
  patch: {
    excluded: "Заменить исключённое движение",
    equipment: "Заменить упражнение под доступный инвентарь",
    alternative: "Убрать недоступную замену",
    duplicate: "Устранить повтор упражнения",
    priority: "Добавить нагрузку на приоритетную группу",
    time: "Сократить число рабочих подходов",
    targets: "Согласовать повторы или отдых с целью",
  },
  reason: {
    priority: "Основная мышца в приоритете",
    preferred: "Вы отметили упражнение",
    familiar: "Есть выполненные подходы",
    variety: "Другой тип движения в этот день",
    template: "Пример для цели и опыта",
    existing: "Из исходного плана",
  },
};
const en: typeof ru = {
  generate: "Program generator",
  optimize: "Optimize program",
  generationLead:
    "Build an example from your exercise library. Refine targets and choose weights in the editor.",
  optimizationLead:
    "Compare options and choose changes. The current version stays intact until you save in the editor.",
  settings: "Settings",
  goal: "Goal",
  strength: "Strength",
  hypertrophy: "Muscle growth",
  experience: "Experience",
  new: "Just starting",
  regular: "Training regularly",
  experienced: "Experienced",
  frequency: "Workouts per week",
  cycle: "Days per cycle",
  minutes: "Minutes per workout",
  minuteLimit: "10 to 180 minutes",
  min: "min",
  floatingHelp:
    "Weekly frequency and cycle length are independent. You can train three times a week while rotating through four days.",
  fixedHelp:
    "Choose weekdays. Each selected day adds one workout per week. This example spans four weeks.",
  locked:
    "Schedule and units stay as planned. Settings shown are for the first block.",
  resources: "Training setup",
  manual: "Choose manually",
  equipmentHint:
    "Exercises without equipment are always available. We check equipment types and leave weights up to you.",
  priorityHint:
    "Choose up to three groups. Each needs an exercise where it is a primary muscle.",
  priorityCheck:
    "This checks the whole cycle and keeps the original block priorities.",
  filters: "Preferences and exclusions",
  limits:
    "Up to 100 exercises per list. Preferences may be omitted. Exclusions also apply to alternatives.",
  allPulls: "All pulling directions",
  movements: "Exclude movement patterns",
  prefer: "Prefer",
  exclude: "Exclude",
  more: "Show more",
  preview: "Build example",
  check: "Check program",
  recompute: "Check selection",
  edit: "Open editor",
  change: "Back to settings",
  privacy:
    "A request uses up to 50 recent completed workouts. You can change or discard the result.",
  working: "Checking constraints…",
  offline:
    "A connection is needed to check the plan. Run the preview again when connected.",
  errors: {
    minutes: "Enter a whole number from 10 to 180.",
    date: "Enter a valid date from Jan 1, 1970 through Jan 1, 9998.",
    weekdays: "Select at least one weekday.",
    frequency: "Choose one to seven workouts and cycle days.",
    priorities: "Choose up to three distinct muscle groups.",
    library:
      "Exercises or gyms changed. Return to programs and refresh your data.",
    limit: "You can select up to 100 preferences and 100 exclusions.",
    selection:
      "Options changed. Check the program again and repeat your selection.",
    invalid: "Check the program settings and selected exercises.",
    unavailable:
      "Could not get a preview. Check your connection and try again.",
    busy: "Too many requests. Try again shortly.",
    conflict:
      "The program changed. Go back to programs and open the latest version.",
    session: "Your access changed. Check your sign-in.",
  },
  proposed: "Program preview",
  analysis: "Program review",
  blocked: "Conflicting constraints",
  info: "Things to consider",
  clear: "Constraints met",
  history: "Workouts checked",
  catalog: "Exercises in the library",
  draft: "Daily plan",
  dayEstimate: "Estimated time",
  minimum: "Minimum for one exercise",
  estimate:
    "Time estimates include 5 minutes to prepare, a minute per exercise, 45 seconds per set and rest between sets.",
  template:
    "Rep ranges and rest periods are examples. Set weights for new exercises manually.",
  changes: "Suggested changes",
  selected: "Selected",
  toggle: "Include change",
  before: "Before",
  after: "Proposed",
  replacement:
    "Replacing an exercise removes its original targets and warm-ups. Review the new sets in the editor.",
  choose:
    "Select changes and check your selection. Only a confirmed version can be saved.",
  stale:
    "Your selection changed. Check it again to see updated constraints and the resulting plan.",
  noPatches: "No individual changes are available under these constraints.",
  noSolution: "Adjust the settings or edit the original program manually.",
  noDraft: "No draft is available. Resolve the conflicts and check again.",
  missingGear: "Missing equipment",
  preferredGear: "Missing equipment for your preferred exercise",
  noPicks: "No suitable exercises were found for this day.",
  sessions: "Matching workouts",
  missingHistory: "Some workouts are unavailable. Refresh your workout list.",
  previewOnly: "This is a preview. Saving is only available in the editor.",
  selectedNone: "No changes selected yet.",
  issue: {
    preferredExcluded: "A preferred exercise is also excluded.",
    preferredEquipment: "A preferred exercise requires unavailable equipment.",
    noExercise:
      "The library has no matching exercises. Check your equipment and exclusions.",
    time: "The workout exceeds your time limit.",
    priority: "The plan has no available exercise with this primary muscle.",
    excluded: "This exercise or movement type is excluded.",
    equipment: "Equipment for this exercise is missing.",
    alternative: "An alternative is excluded or unavailable.",
    duplicate: "This exercise repeats on the same day.",
    noPull: "No pulling movement. Check the library and filters.",
    noHinge: "No hip hinge movement. Check available exercises.",
    noHistory: "No comparable working sets in recent workouts.",
    preferredMissing: "A preference was omitted from the resulting program.",
  },
  patch: {
    excluded: "Replace an excluded movement",
    equipment: "Match the exercise to available equipment",
    alternative: "Remove an unavailable alternative",
    duplicate: "Avoid repeating the exercise",
    priority: "Include a priority muscle",
    time: "Reduce the number of working sets",
    targets: "Align rep ranges or rest with the goal",
  },
  reason: {
    priority: "Primary muscle in focus",
    preferred: "You marked this exercise",
    familiar: "Completed sets in your log",
    variety: "New movement pattern for this day",
    template: "Goal and experience example",
    existing: "From the original plan",
  },
};
export const plannerText = { ru, en };
