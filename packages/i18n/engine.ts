const ru = {
  counted: "Засчитано",
  uncounted: "Не засчитано",
  oneMatch: "Есть 1 из 2 занятий",
  twoMatches: "Есть 2 из 2 занятий",
  settings: "Параметры расчёта",
  gymSetup: "Настроить зал",
  checkGym: "Проверьте зал",
  bySet: "Повторы по подходам",
  upperRange: "Дважды подряд все подходы выполнены по верхней границе",
  moreEvidence: "Для сравнения нужны два занятия с одинаковыми целями.",
  previousRule: "Расчёт по прежней версии правила",
  oneWorkout: "На одну тренировку",
  afterIncrease: "После разовой прибавки",
  base: "Рабочий вес в программе",
  baseSaved: "Новый рабочий вес сохранён",
  baseScope:
    "В личной программе изменится вес рабочих подходов только у этого упражнения в указанном дне. Диапазон повторений, разминка и прошедшие занятия сохранятся.",
  baseQuestion: "Сохранить вес для следующих занятий?",
  keepBase: "Оставить прежний вес",
  setBase: "Сохранить вес в программе",
  baseNote:
    "Первое из двух занятий — тренировка с разовой прибавкой, если данные по-прежнему сопоставимы. Попытки с прежним весом в пару не входят.",
  newVersion:
    "Обновите программу, чтобы увидеть новую версию с сохранённым весом.",
  expiredReason: {
    rule: "Правило обновилось. Ниже сохранён расчёт по прежней версии.",
    sourceChanged: "Исходная тренировка изменена или удалена.",
    plan: "Цели или расписание программы изменились.",
    gym: "Изменились условия в зале.",
    changed: "Входные данные расчёта изменились.",
  },
  positionLimit:
    "Сравниваем две последние попытки в этой позиции плана среди 50 завершённых тренировок. RIR и RPE — ваши субъективные оценки.",
  basicRules: "На Free доступны ручная, линейная и двойная прогрессия.",
  proRules: "Остальные стратегии в Pro",
  chooseBasic: "Для нового расчёта выберите доступную стратегию.",
  featureRequired:
    "Для этого действия нужен Pro. Обновите результаты или начните тренировку по исходному плану.",
  title: "Enix Engine",
  loading: "Загружаем расчёты…",
  refresh: "Обновить",
  unavailable: "Не удалось получить расчёты для этого аккаунта.",
  mode: "Режим аккаунта",
  manual: "Ручной",
  adaptive: "Адаптивный",
  manualInfo:
    "В ручном режиме цели задаёте вы. Для предложений включите адаптивный режим.",
  adaptiveInfo:
    "Каждое изменение требует вашего согласия. Можно начать тренировку с исходными целями.",
  modeWarning:
    "Смена режима отменит все открытые и принятые предложения, которые ещё не использованы.",
  evaluate: "Рассчитать",
  recalculate: "Рассчитать заново",
  previous: "Предыдущий расчёт",
  paused: "Приостановлено",
  previouslySelected: "Прежний выбор",
  pausedApproval:
    "Вы приняли это изменение раньше. Сейчас оно не применяется. Если доступ к Pro вернётся, изменение может снова стать доступным. Чтобы снять его окончательно, отмените принятие.",
  pausedOffer:
    "Для принятия нужен Pro. Сейчас предложение можно отклонить или начать тренировку по исходному плану.",
  pausedReview:
    "Для этой стратегии нужен Pro. Сохранённый расчёт можно просмотреть и закрыть.",
  changed:
    "Зал или параметры в форме отличаются. Чтобы принять это предложение, верните прежние настройки. Для новых параметров рассчитайте заново.",
  changedResult:
    "Зал или параметры в форме отличаются. Чтобы обновить результат, рассчитайте заново.",
  restore: "Вернуть параметры расчёта",
  review: "Просмотр",
  closed: "Закрыто",
  close: "Закрыть результат",
  recalcWarning:
    "Новый расчёт заменит принятое изменение для этого упражнения.",
  item: "Упражнение",
  gym: "Зал",
  noGym: "Без зала",
  missingGym: "Зал недоступен",
  gymHelp: "Для подбора веса укажите инвентарь и доступные веса.",
  strategy: "Стратегия",
  maxStep: "Максимальный шаг",
  percent: "Прирост, %",
  total: "Сумма повторений",
  metric: "Условие для каждого подхода",
  minReps: "Минимум повторений",
  minRir: "Минимальный RIR",
  threshold: "Порог",
  plan: "Цель программы",
  original: "Исходная цель",
  draft: "Стартовые повторы",
  proposal: "Предложение",
  accepted: "Выбрано",
  initial:
    "Выберите упражнение и проверьте параметры. Расчёт учитывает только рабочие подходы.",
  scope: "Программа, разминка и прошлые результаты не изменятся.",
  limit:
    "Правило сравнивает два последних выполнения упражнения среди 50 завершённых тренировок. RIR и RPE — ваши субъективные оценки.",
  decision: {
    open: "Открыто",
    accepted: "Принято",
    rejected: "Отклонено",
    expired: "Устарело",
    applied: "Применено",
  },
  status: {
    manual: "Ручное управление",
    unsupported: "Правило неприменимо",
    insufficient: "Не хватает данных",
    hold: "Сохранить цель",
    suggest: "Новая цель",
    conflict: "Данные несопоставимы",
  },
  reason: {
    oneTime:
      "На прошлом занятии вес изменили один раз. В личном плане можно отдельно сохранить новый рабочий вес или продолжить с исходной целью.",
    sourceChanged:
      "После сохранения рабочего веса изменилось исходное занятие. Для расчёта нужны новые сопоставимые результаты.",
    manual:
      "Ручной режим или стратегия оставляет цели программы без изменений.",
    invalid: "Проверьте параметры выбранного правила.",
    deload:
      "Предстоящая тренировка или одна из предыдущих отмечена как разгрузочная. Повышение нагрузки пропущено.",
    unsupported:
      "Нужны обычные двусторонние рабочие подходы с общим весом снаряда или весом одной гантели и подходящим инвентарём.",
    mixedTargets:
      "У рабочих подходов различаются цели по весу, повторениям или усилию. Правилу нужны одинаковые цели.",
    noWeight: "Укажите положительный вес для рабочих подходов в программе.",
    noHistory:
      "В последних 50 тренировках нет попыток для этой позиции плана. Для сравнения нужны две.",
    needTwo:
      "Для сравнения нужно ещё одно выполнение этого упражнения с теми же целями.",
    incomplete: "В истории есть пропуски или неполные данные рабочих подходов.",
    changed:
      "Проверьте программу, упражнение, его версию, инвентарь, рабочий вес и схему подходов. Два выполнения нельзя однозначно сопоставить.",
    unit: "Единицы веса не совпадают. Автоматического пересчёта нет.",
    effortMissing:
      "В истории не хватает оценок RIR или RPE для сравнения с целью.",
    effortLimit:
      "Усилие превысило цель или в подходе отмечены RIR 0 либо RPE 10 без заданной цели усилия.",
    effortTarget:
      "Для этой стратегии задайте целевое значение RIR или RPE в программе.",
    belowRange: "Хотя бы один подход ниже минимального числа повторений.",
    threshold:
      "Не во всех тренировках выполнено условие стратегии или есть результат выше диапазона.",
    confirm:
      "Для повышения веса верхняя граница нужна во всех рабочих подходах двух тренировок.",
    noGym: "Выберите зал с нужным инвентарём и доступными весами.",
    equipment:
      "Проверьте наличие всего инвентаря и исходного веса в выбранном зале.",
    step: "В зале нет подходящего веса в пределах разрешённого шага.",
    increase:
      "В обоих занятиях выполнены условия стратегии. С новым весом начните с нижней границы повторений.",
    addRep:
      "К первому подходу ниже верхней границы добавлен один повтор при прежнем весе.",
  },
  strategyHelp: {
    manual: "Оставляет исходные цели без предложений.",
    linear: "При достижении верхней границы прибавляет ровно заданный шаг.",
    double:
      "Сначала увеличивает повторения в диапазоне, затем выбирает ближайший больший вес.",
    percentage:
      "Выбирает наибольший доступный вес в пределах процента и максимального шага.",
    effort:
      "Проверяет верхнюю границу повторений и целевые RIR или RPE в обеих тренировках.",
    total:
      "Проверяет сумму повторений по рабочим подходам в каждой из двух тренировок.",
    custom:
      "Проверяет выбранный порог во всех рабочих подходах двух тренировок. Для RIR также нужна верхняя граница повторений.",
  },
  invalid: {
    maxStep: "От 0,001 до 500. До трёх знаков после запятой.",
    percent: "От 0,1 до 100. Один знак после запятой.",
    total: "Целое число от 1 до 11 988.",
    minReps: "Целое число от 1 до 999.",
    minRir: "От 0 до 10 с шагом 0,5.",
  },
  choose: "Вес для этой тренировки",
  accept: "Принять на один раз",
  reject: "Оставить исходную цель",
  revoke: "Отменить принятие",
  rule: "Правило",
  equipment: "Инвентарь",
  weights: "Доступные веса",
  details: "Как получен результат",
  exerciseVersion: "Версия упражнения",
  sources: "Выполнения в истории",
  noSources: "В расчёте нет исходных тренировок.",
  history: "Ранее по этой программе",
  version: "Версия программы",
  revision: "Ревизия",
  work: "Рабочие подходы",
  set: "Подход",
  reps: "повт.",
  weight: "Вес",
  skipped: "Не выполнен",
  unknown: "Нет данных",
  check: "Проверьте выделенные поля.",
  stale: "Обновите данные и выполните новый расчёт перед принятием.",
};

const en: typeof ru = {
  counted: "Counted",
  uncounted: "Not counted",
  oneMatch: "1 of 2 workouts",
  twoMatches: "2 of 2 workouts",
  settings: "Evaluation settings",
  gymSetup: "Set up gym",
  checkGym: "Check gym settings",
  bySet: "Reps by set",
  upperRange: "Every set reached the top of the rep range in both workouts",
  moreEvidence: "Two workouts with matching targets are needed.",
  previousRule: "Calculated with an earlier rule",
  oneWorkout: "For one workout",
  afterIncrease: "After a one-time increase",
  base: "Working weight in your plan",
  baseSaved: "New working weight saved",
  baseScope:
    "Only the working weight for this exercise on this day in your personal plan will change. The rep range, warm-ups and previous sessions stay the same.",
  baseQuestion: "Keep this weight for future workouts?",
  keepBase: "Keep previous weight",
  setBase: "Save weight to plan",
  baseNote:
    "The workout with the one-time increase counts as the first of a new pair if the data still matches. Workouts at the previous weight are excluded.",
  newVersion:
    "Refresh your program to see the new version with the saved weight.",
  expiredReason: {
    rule: "The rule changed. The previous evaluation is shown below.",
    sourceChanged: "The source workout changed or was deleted.",
    plan: "The program targets or schedule changed.",
    gym: "The gym setup changed.",
    changed: "The evaluation inputs changed.",
  },
  positionLimit:
    "We compare the last two attempts for this exercise slot in the last 50 completed workouts. RIR and RPE are your own ratings.",
  basicRules: "Free includes manual, linear and double progression.",
  proRules: "More strategies with Pro",
  chooseBasic: "Choose an available strategy for a new calculation.",
  featureRequired:
    "This action requires Pro. Refresh the results or start with your original plan.",
  title: "Enix Engine",
  loading: "Loading evaluations…",
  refresh: "Refresh",
  unavailable: "Could not load evaluations for this account.",
  mode: "Account mode",
  manual: "Manual",
  adaptive: "Adaptive",
  manualInfo:
    "In manual mode, you set the targets. Switch to adaptive mode to get suggestions.",
  adaptiveInfo:
    "Each change needs your approval. You can start the workout with the original targets.",
  modeWarning:
    "Switching modes will cancel all open and accepted suggestions that have not been used.",
  evaluate: "Evaluate",
  recalculate: "Evaluate again",
  previous: "Previous evaluation",
  paused: "Paused",
  previouslySelected: "Previous choice",
  pausedApproval:
    "Your earlier approval is on hold. This change cannot be used now, but may become available again with Pro. Withdraw approval to cancel it permanently.",
  pausedOffer:
    "Accepting this suggestion requires Pro. You can dismiss it or start with your original plan.",
  pausedReview:
    "This strategy requires Pro. You can review and close the saved result.",
  changed:
    "The gym or rule settings differ. Restore the original settings to accept this suggestion, or evaluate again with the new settings.",
  changedResult:
    "The gym or rule settings differ. Evaluate again to update the result.",
  restore: "Restore evaluation settings",
  review: "Review",
  closed: "Closed",
  close: "Close result",
  recalcWarning:
    "A new evaluation will replace the accepted change for this exercise.",
  item: "Exercise",
  gym: "Gym",
  noGym: "No gym",
  missingGym: "Gym unavailable",
  gymHelp: "Enter the equipment and weights available at your gym.",
  strategy: "Strategy",
  maxStep: "Maximum step",
  percent: "Increase, %",
  total: "Total reps",
  metric: "Condition for each set",
  minReps: "Minimum reps",
  minRir: "Minimum RIR",
  threshold: "Threshold",
  plan: "Program target",
  original: "Original target",
  draft: "Starting reps",
  proposal: "Suggestion",
  accepted: "Selected",
  initial:
    "Choose an exercise and review the settings. Only working sets count.",
  scope: "Your program, warm-ups and past results stay the same.",
  limit:
    "The rule compares the last two performances of this exercise in 50 completed workouts. RIR and RPE are your own ratings.",
  decision: {
    open: "Open",
    accepted: "Accepted",
    rejected: "Rejected",
    expired: "Expired",
    applied: "Applied",
  },
  status: {
    manual: "Manual control",
    unsupported: "Rule unavailable",
    insufficient: "More data needed",
    hold: "Keep target",
    suggest: "New target",
    conflict: "Data mismatch",
  },
  reason: {
    oneTime:
      "Your last workout used a one-time weight change. In a personal plan you can save the new working weight separately or continue with the original target.",
    sourceChanged:
      "The source workout changed after you saved the new weight. New comparable results are needed.",
    manual: "Manual mode or a manual strategy keeps the original targets.",
    invalid: "Check the selected rule’s settings.",
    deload:
      "The upcoming workout or a recent performance is a deload. No increase is suggested.",
    unsupported:
      "The rule needs regular bilateral working sets, total or per-dumbbell weight and supported equipment.",
    mixedTargets:
      "The working sets differ in weight, rep range or effort. The rule requires matching targets.",
    noWeight: "Set a positive working weight in the program.",
    noHistory:
      "No attempts for this exercise slot in the last 50 workouts. Two are needed.",
    needTwo:
      "One more performance of this exercise with matching targets is needed.",
    incomplete: "Some working sets were skipped or have incomplete records.",
    changed:
      "Check the program, exercise, version, equipment, working weight and set structure. The two performances cannot be matched reliably.",
    unit: "Weight units differ. No automatic conversion is applied.",
    effortMissing: "RIR or RPE ratings are missing from the history.",
    effortLimit:
      "Effort exceeded the target, or a set with no effort target recorded RIR 0 or RPE 10.",
    effortTarget: "Set a target RIR or RPE in the program for this strategy.",
    belowRange: "At least one set is below the minimum rep count.",
    threshold:
      "The strategy condition was not met in both workouts, or a set exceeded its rep range.",
    confirm:
      "Increasing weight requires the upper rep target in every working set of both workouts.",
    noGym: "Choose a gym with the required equipment and available weights.",
    equipment:
      "Check that the selected gym has all required equipment and the starting weight.",
    step: "No available weight meets the allowed step.",
    increase:
      "Both workouts meet the strategy criteria. The new weight starts at the lower end of the rep range.",
    addRep:
      "The first set below the upper end of the range gets one more rep at the same weight.",
  },
  strategyHelp: {
    manual: "Keeps the original targets without suggestions.",
    linear:
      "Adds exactly the selected step when the upper rep target is reached.",
    double:
      "Increases reps within the range first, then picks the next available weight.",
    percentage:
      "Picks the highest available weight within the percentage and maximum step.",
    effort:
      "Checks the upper rep target and target RIR or RPE in both workouts.",
    total:
      "Checks the total reps across working sets in each of the two workouts.",
    custom:
      "Checks the selected threshold in all working sets of both workouts. RIR also requires the upper rep target.",
  },
  invalid: {
    maxStep: "Use 0.001–500 with up to three decimal places.",
    percent: "Use 0.1–100 with up to one decimal place.",
    total: "Enter a whole number from 1 to 11,988.",
    minReps: "Enter a whole number from 1 to 999.",
    minRir: "Use 0–10 in increments of 0.5.",
  },
  choose: "Weight for this workout",
  accept: "Accept for one workout",
  reject: "Keep original target",
  revoke: "Withdraw approval",
  rule: "Rule",
  equipment: "Equipment",
  weights: "Available weights",
  details: "How this was calculated",
  exerciseVersion: "Exercise version",
  sources: "Workout history used",
  noSources: "No workouts were used in this evaluation.",
  history: "Earlier in this program",
  version: "Program version",
  revision: "Revision",
  work: "Working sets",
  set: "Set",
  reps: "reps",
  weight: "Weight",
  skipped: "Skipped",
  unknown: "No data",
  check: "Check the highlighted fields.",
  stale: "Refresh and evaluate again before accepting.",
};

export const engineText = { ru, en };
