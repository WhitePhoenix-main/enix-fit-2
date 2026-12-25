// Относительные пути к WebP внутри docs/qa. Все подписи задаются парой [RU, EN].
// homes — три объекта { id, phone, desktop } с id «a», «b» и «c».
// pairs — { id, stage, title, note, before, after }. Уникальный id — часть ссылки #id.
// Для нового экрана можно опустить before. Полную страницу указывайте отдельно
// в fullBefore и fullAfter. differentSize: true допустимо при разборе неверного размера.
window.enixReview = {
  homes: [
    {
      id: "a",
      phone: "r01/home-a-390.webp",
      desktop: "r01/home-a-1440.webp",
    },
    {
      id: "b",
      phone: "r01/home-b-390.webp",
      desktop: "r01/home-b-1440.webp",
    },
    {
      id: "c",
      phone: "r01/home-c-390.webp",
      desktop: "r01/home-c-1440.webp",
    },
  ],
  pairs: [
    {
      id: "warmup",
      stage: "R00",
      title: ["Сравнение после разминки", "Working sets after a warm-up"],
      note: [
        "Рабочие 50 × 8 и 50 × 7 занимают свои строки. Разминка 20 × 10 больше не сдвигает сравнение.",
        "Working sets of 50 × 8 and 50 × 7 line up. The 20 × 10 warm-up no longer shifts the comparison.",
      ],
      before: "r00/before-compare-dark-ru-390.webp",
      after: "r00/compare-dark-ru-390.webp",
    },
    {
      id: "week-desktop",
      stage: "R00",
      title: ["Сводка на компьютере", "Desktop summary"],
      note: [
        "В архиве Stage 17 сохранён снимок шириной 360 px. После исправления теста видимая область равна 1440 × 900 px. Полная страница доступна отдельно.",
        "The archived Stage 17 image was 360 px wide. The corrected test captures a 1440 × 900 px viewport and the full page separately.",
      ],
      before: "../stage17/training-sample-week-light-en-1440.webp",
      after: "r00/sample-week-light-en-1440.webp",
      fullAfter: "r00/sample-week-light-en-1440-full.webp",
      differentSize: true,
    },
    {
      id: "week-mobile",
      stage: "R00",
      title: ["Сводка на телефоне", "Mobile summary"],
      note: [
        "В архиве Stage 17 сохранён снимок шириной 360 px. После исправления теста видимая область равна 390 × 844 px. Полная страница доступна отдельно.",
        "The archived Stage 17 image was 360 px wide. The corrected test captures a 390 × 844 px viewport and the full page separately.",
      ],
      before: "../stage17/training-sample-week-dark-ru-390.webp",
      after: "r00/sample-week-dark-ru-390.webp",
      fullAfter: "r00/sample-week-dark-ru-390-full.webp",
      differentSize: true,
    },
    {
      id: "revision",
      stage: "R00",
      title: ["Исправление прошлой записи", "Revising an earlier workout"],
      note: [
        "В архиве Stage 17 сохранён снимок шириной 360 px. После исправления теста видимая область равна 390 × 844 px. Полная страница доступна отдельно.",
        "The archived Stage 17 image was 360 px wide. The corrected test captures a 390 × 844 px viewport and the full page separately.",
      ],
      before: "../stage17/training-revise-prior-dark-ru-390.webp",
      after: "r00/revise-prior-dark-ru-390.webp",
      fullAfter: "r00/revise-prior-dark-ru-390-full.webp",
      differentSize: true,
    },
    {
      id: "weight",
      stage: "R00",
      title: ["Новый рабочий вес", "New working weight"],
      note: [
        "После тренировки с прибавкой нужно отдельное подтверждение. Отмена сохраняет 50 кг в плане.",
        "Saving the weight after a one-time increase requires separate confirmation. Cancelling leaves 50 kg in the plan.",
      ],
      after: "r00/confirm-base-dark-ru-390.webp",
    },
    {
      id: "weight-lb",
      stage: "R00",
      title: ["Цель в фунтах", "Weight in pounds"],
      note: [
        "Сравнение двух нагрузок в единицах программы. Прошлые тренировки сохраняют исходную цель.",
        "The previous and new weights use the program unit. Past workouts retain their original target.",
      ],
      after: "r00/base-light-en-1440.webp",
    },
    {
      id: "today",
      stage: "R01",
      title: ["План и прошлый результат", "Next workout and previous result"],
      note: [
        "Одно нажатие запускает занятие с уже принятой целью. Исходные 50 кг можно оставить и сейчас.",
        "One tap starts a previously accepted target. The original 50 kg remains available.",
      ],
      before: "r01/before-plan-dark-ru-390.webp",
      fullBefore: "r01/before-plan-dark-ru-390-full.webp",
      after: "r01/after-plan-dark-ru-390.webp",
      fullAfter: "r01/after-plan-dark-ru-390-full.webp",
    },
    {
      id: "today-lb",
      stage: "R01",
      title: ["День A и история дня B", "Day A and history from day B"],
      note: [
        "Веса в фунтах. Цель сравнивается с днём A, а последняя запись отдельно открывает день B.",
        "Pounds. The target compares day A with A. The latest workout opens day B.",
      ],
      before: "r01/before-plan-light-en-1440.webp",
      fullBefore: "r01/before-plan-light-en-1440-full.webp",
      after: "r01/after-plan-light-en-1440.webp",
      fullAfter: "r01/after-plan-light-en-1440-full.webp",
    },
    {
      id: "first-steps",
      stage: "R01",
      title: ["Первый вход", "First visit"],
      note: [
        "Свободная тренировка, программа и перенос из CSV доступны с первого экрана. Демо вынесено в справку.",
        "Start a workout, choose a program or import a CSV from the first screen. The demo lives under Help.",
      ],
      before: "r01/before-new-dark-ru-390.webp",
      fullBefore: "r01/before-new-dark-ru-390-full.webp",
      after: "r01/after-new-dark-ru-390.webp",
      fullAfter: "r01/after-new-dark-ru-390-full.webp",
    },
    {
      id: "rest",
      stage: "R01",
      title: ["День отдыха", "Rest day"],
      note: [
        "Следующая дата указана явно. Ранний старт добровольный, пропущенная дата исключена из очереди.",
        "The next date is explicit. Starting early is optional. The missed slot stays skipped.",
      ],
      after: "r01/rest-light-en-390.webp",
    },
    {
      id: "offline-start",
      stage: "R01",
      title: ["Запуск без сети", "Starting offline"],
      note: [
        "После перезапуска подготовленной PWA доступен день закреплённой программы. Снимок реального локального прогона на Free.",
        "The pinned day survives an offline restart on a prepared device. Captured on the local Free account.",
      ],
      after: "r01/offline-dark-ru-390.webp",
    },
    {
      id: "active",
      stage: "R02",
      title: ["Текущий подход", "Current set"],
      note: [
        "Строки сравнивают одинаковые рабочие подходы. Слева прошлый вес, справа значение для записи и кнопка подтверждения.",
        "Each row compares the same working set. Previous load on the left, current value and confirmation on the right.",
      ],
      before: "r02/active-dark-ru-390-before.webp",
      after: "r02/active-dark-ru-390.webp",
    },
    {
      id: "plan-fold",
      stage: "R02",
      title: ["Цель и принятая прибавка", "Target and accepted increase"],
      note: [
        "На экране 390 × 844 кнопка второго подхода полностью над меню. Цель на раз и исходные 50 кг видны вместе.",
        "The second set action is fully above navigation at 390 × 844. The one-time increase and the original 50 kg are visible together.",
      ],
      before: "r02/planned-dark-ru-390-before.webp",
      after: "r02/planned-dark-ru-390.webp",
    },
    {
      id: "plan-wide",
      stage: "R02",
      title: ["Порядок и рабочая область", "Order and working area"],
      note: [
        "На ПК версия программы и порядок упражнений остаются слева. План, предыдущий результат и текущая нагрузка даны в фунтах.",
        "Program version and exercise order stay on the left on desktop. Plan, previous result and load are shown in pounds.",
      ],
      before: "r02/planned-light-en-1440-before.webp",
      after: "r02/planned-light-en-1440.webp",
    },
    {
      id: "editor",
      stage: "R02",
      title: ["Редактор жима", "Bench press editor"],
      note: [
        "Назначение, вес, повторы и одна шкала усилия видны сразу. Скрытые значения сохраняются.",
        "Set type, weight, reps and one effort scale are shown first. Hidden values are preserved.",
      ],
      before: "r02/set-dark-ru-390-before.webp",
      after: "r02/set-dark-ru-390.webp",
    },
    {
      id: "editor-en",
      stage: "R02",
      title: ["Светлая тема редактора", "Editor in light mode"],
      note: [
        "Подсказка к шкале и отдельное действие пропуска. Кнопки остаются у нижнего края панели.",
        "Effort scale hint and a separate skip action. Actions stay at the bottom of the sheet.",
      ],
      before: "r02/set-light-en-390-before.webp",
      after: "r02/set-light-en-390.webp",
    },
    {
      id: "states",
      stage: "R02",
      title: ["Четыре состояния строки", "Four set states"],
      note: [
        "Выполнено, пропущено, сейчас и впереди. Пропущенная строка сохраняет место и введённые значения.",
        "Completed, skipped, current and upcoming. A skipped row keeps its slot and values.",
      ],
      after: "r02/states-dark-ru-390.webp",
    },
    {
      id: "skip-offline",
      stage: "R02",
      title: ["Пропуск после перезапуска", "Skipped set after a restart"],
      note: [
        "Без сети восстановлены черновик 52,5 кг × 8 и четыре команды. После подключения сервер подтвердил одну тренировку.",
        "The 52.5 kg × 8 draft and four queued operations survived an offline reload. The server confirmed a single workout on reconnect.",
      ],
      after: "r02/skipped-dark-ru-390.webp",
    },
    {
      id: "summary",
      stage: "R03",
      title: ["Итог дня A и следующая цель", "Day A summary and next target"],
      note: [
        "Жим 50 кг, 2 × 8. Второй подход прибавил один повтор. Впереди день B с приседаниями.",
        "50 kg bench press for two sets of eight. The second set gained one rep. Day B starts with squats.",
      ],
      before: "r03/summary-dark-ru-390-before.webp",
      after: "r03/summary-dark-ru-390.webp",
    },
    {
      id: "summary-lb",
      stage: "R03",
      title: ["Длительность и объём в фунтах", "Time and volume in pounds"],
      note: [
        "Итог без пауз, один сопоставимый результат и ближайший день программы. Десктоп, EN.",
        "Elapsed time excludes pauses. One matching set and the next day of the plan. Desktop, EN.",
      ],
      before: "r03/summary-light-en-1440-before.webp",
      after: "r03/summary-light-en-1440.webp",
    },
    {
      id: "suggestion",
      stage: "R03",
      title: [
        "Разовая цель и выбор спортсмена",
        "One-time target and athlete choice",
      ],
      note: [
        "Та же пара выполнений с 50 кг. Слева прежняя карточка ENIX-PROG-01, справа расчёт по версии 02.",
        "Same two workouts at 50 kg. The original ENIX-PROG-01 card is compared with version 02.",
      ],
      before: "r03/suggestion-dark-ru-390-before.webp",
      after: "r03/suggestion-dark-ru-390.webp",
    },
    {
      id: "suggestion-en",
      stage: "R03",
      title: ["Цель и расписание", "Target beside schedule"],
      note: [
        "Десктоп, EN. Переход со старой версии правила на 02 при тех же весах и повторах.",
        "Desktop, EN. Same weights and reps, with the original rule and version 02.",
      ],
      before: "r03/suggestion-light-en-1440-before.webp",
      after: "r03/suggestion-light-en-1440.webp",
    },
    {
      id: "evidence",
      stage: "R03",
      title: ["Засчитанные занятия", "Counted workouts"],
      note: [
        "В версии 02 видно, какие источники вошли в расчёт. Даты, номера ревизий, подходы и шаг можно сверить.",
        "Version 02 marks the inputs that count. Dates, revisions, sets and weight increments are visible.",
      ],
      before: "r03/evidence-dark-ru-390-before.webp",
      after: "r03/evidence-dark-ru-390.webp",
    },
    {
      id: "base-confirm",
      stage: "R03",
      title: ["Решение о рабочем весе", "Working weight decision"],
      note: [
        "Отдельное подтверждение для будущих занятий личной программы. Шаг 50 → 52,5 кг.",
        "A separate decision for future workouts in the personal program. From 50 to 52.5 kg.",
      ],
      after: "r03/confirm-base-dark-ru-390.webp",
    },
    {
      id: "mixed",
      stage: "R03",
      title: ["Три способа учёта", "Three types of load"],
      note: [
        "Один факт после повтора команды. Вес снаряда, вес каждой гантели и отжимания показаны раздельно.",
        "One workout after a retry. Total weight, weight per dumbbell and bodyweight reps are separate.",
      ],
      after: "r03/mixed-dark-ru-360.webp",
    },
    {
      id: "one-match",
      stage: "R03",
      title: ["Одно занятие из двух", "One matching workout"],
      note: [
        "Free с локальным API. Подтверждена только первая попытка, план ещё 50 кг.",
        "Free with local API. The first attempt counts and the plan remains at 50 kg.",
      ],
      after: "r03/today-one-dark-ru-390.webp",
    },
    {
      id: "double",
      stage: "R03",
      title: ["Расчёт после занятия", "Calculation after a workout"],
      note: [
        "Free с локальным API. Два выполнения по 2 × 8 дают предложение 52,5 кг на 2 × 6. Решение впереди.",
        "Free with local API. Two sessions of 2 × 8 lead to a suggestion of 52.5 kg for 2 × 6. Approval is still pending.",
      ],
      after: "r03/summary-double-dark-ru-390.webp",
    },
    {
      id: "pending",
      stage: "R03",
      title: ["Итог на устройстве", "On-device summary"],
      note: [
        "Офлайн после разового принятия. Один подход выполнен с 52,5 кг, второй пропущен. Ближайшая цель ждёт синхронизации.",
        "Offline after a one-time increase. One set at 52.5 kg, one skipped. The next target waits for sync.",
      ],
      after: "r03/pending-dark-ru-390.webp",
    },
    {
      id: "gym",
      stage: "R03",
      title: ["К настройке зала", "Set up the gym"],
      note: [
        "Локальный API. Двух занятий достаточно для сравнения. Чтобы выбрать доступный вес, нужен зал.",
        "Local API. Two matches are available. The gym is needed to select a weight.",
      ],
      after: "r03/no-gym-dark-ru-390.webp",
    },
    {
      id: "free-cycle",
      stage: "R04",
      title: [
        "Пример Free в списке программ",
        "Free example in the program list",
      ],
      note: [
        "Пустой список на аккаунте Pro. Шаблон Free и создание с нуля доступны сразу.",
        "Empty list on a Pro account. Open the Free template or start from scratch.",
      ],
      before: "r04/empty-dark-ru-390-before.webp",
      after: "r04/empty-dark-ru-390.webp",
    },
    {
      id: "free-cycle-en",
      stage: "R04",
      title: ["Первая программа на компьютере", "First plan on desktop"],
      note: [
        "Светлая тема. Видно, какой инвентарь понадобится. Генератор Pro остаётся отдельной возможностью.",
        "Light theme. Required equipment is listed. Pro generation remains a separate option.",
      ],
      before: "r04/empty-light-en-1440-before.webp",
      after: "r04/empty-light-en-1440.webp",
    },
    {
      id: "starter-free",
      stage: "R04",
      title: ["Первый план на Free", "First plan on Free"],
      note: [
        "360 × 800. Карточка Free видна целиком. Подбор программы отделён и подписан Pro.",
        "360 × 800. The entire Free card is visible. The plan generator is marked Pro.",
      ],
      after: "r04/example-dark-ru-360.webp",
    },
    {
      id: "weights",
      stage: "R04",
      title: [
        "Как работает двойная прогрессия",
        "How double progression works",
      ],
      note: [
        "Пояснение к стратегии под выбранным вариантом напоминает о режиме аккаунта.",
        "A short explanation below the selected strategy also describes the required mode.",
      ],
      before: "r04/day-dark-ru-390-before.webp",
      after: "r04/day-dark-ru-390.webp",
    },
    {
      id: "total-weight",
      stage: "R04",
      title: ["Общий вес у поля ввода", "Total weight on the input"],
      note: [
        "При гоблет-приседании одна гантель в обеих руках. Учитывается вся её масса.",
        "For a goblet squat, record the total mass of the single dumbbell held with both hands.",
      ],
      before: "r04/day-dark-ru-1440-before.webp",
      after: "r04/day-dark-ru-1440.webp",
    },
    {
      id: "sharing",
      stage: "R04",
      title: [
        "Основное и запасное упражнение",
        "Main and alternative exercises",
      ],
      note: [
        "Два личных упражнения. Переход к каждому из редактора доступен до сохранения.",
        "Two personal exercises. Jump to either position before saving.",
      ],
      after: "r04/sharing-dark-ru-390.webp",
    },
    {
      id: "replacements",
      stage: "R04",
      title: ["Замена личного упражнения", "Replacing a personal exercise"],
      note: [
        "Запасной вариант в фокусе. Для замены основного жима гантелями вес нужно ввести заново.",
        "The alternative has focus. Switching the main press to dumbbells requires a new weight.",
      ],
      after: "r04/private-light-en-360.webp",
    },
    {
      id: "row",
      stage: "R04",
      title: ["Тяга штанги в наклоне", "Bent-over barbell row"],
      note: [
        "Горизонтальная тяга. Укажите весь вес со штангой.",
        "Horizontal pull. Enter the full weight including the bar.",
      ],
      after: "r04/barbellRow-dark-ru-390.webp",
    },
    {
      id: "row-db",
      stage: "R04",
      title: ["Тяга двух гантелей в наклоне", "Bent-over dumbbell row"],
      note: [
        "Горизонтальная тяга. В поле вводят вес одной гантели.",
        "Horizontal pull. Enter the weight of one dumbbell.",
      ],
      after: "r04/dumbbellRow-light-ru-430.webp",
    },
    {
      id: "cable",
      stage: "R04",
      title: ["Тяга верхнего блока", "Lat pulldown"],
      note: [
        "Вертикальная тяга. Схема, техника, источник и переход к подтягиваниям.",
        "Vertical pull. Diagram, instructions, source and link to pull-ups.",
      ],
      after: "r04/latPulldown-light-en-1440.webp",
    },
    {
      id: "pull-up",
      stage: "R04",
      title: ["Подтягивания", "Pull-ups"],
      note: [
        "Вертикальная тяга с собственным весом. Отдельно учитываются повторения.",
        "Bodyweight vertical pull. Reps are tracked separately.",
      ],
      after: "r04/pullup-dark-en-768.webp",
    },
    {
      id: "rdl",
      stage: "R04",
      title: ["Румынская тяга со штангой", "Barbell Romanian deadlift"],
      note: [
        "Наклон в тазобедренных суставах. Вес штанги с дисками.",
        "Hip hinge. Enter the mass of the bar and plates.",
      ],
      after: "r04/romanianDeadlift-dark-ru-1280.webp",
    },
    {
      id: "rdl-db",
      stage: "R04",
      title: ["Румынская тяга с гантелями", "Dumbbell Romanian deadlift"],
      note: [
        "Наклон в тазобедренных суставах. Учёт за одну гантель.",
        "Hip hinge. Record the weight of one dumbbell.",
      ],
      after: "r04/dumbbellRdl-light-en-390.webp",
    },
    {
      id: "copy",
      stage: "R04",
      title: ["Рабочий вес в редакторе", "Working weight in the editor"],
      note: [
        "Free, локальный API. Перенос 12,5 кг за гантель на рабочие подходы.",
        "Free, local API. Copy 12.5 kg per dumbbell to working sets.",
      ],
      after: "r04/copy-dark-ru-390.webp",
    },
    {
      id: "setup",
      stage: "R04",
      title: ["Выбор адаптивного режима", "Enabling adaptive mode"],
      note: [
        "У жима выбрана двойная прогрессия. Режим аккаунта меняется отдельно.",
        "The press uses double progression. Account mode is set separately.",
      ],
      after: "r04/setup-dark-ru-390.webp",
    },
    {
      id: "one-weight",
      stage: "R04",
      title: ["Одна гантель при записи", "One dumbbell when logging"],
      note: [
        "День C. В упражнении две гантели, записывается вес одной.",
        "Day C. The exercise uses two dumbbells. Log one dumbbell’s weight.",
      ],
      after: "r04/one-weight-dark-ru-390.webp",
    },
    {
      id: "after-c",
      stage: "R04",
      title: ["После второго цикла A–B–C", "After the second A–B–C cycle"],
      note: [
        "Free, локальный API. Два отдельных объёма и решение для A. Время отражает быстрый тест, а не длительность реального занятия.",
        "Free, local API. Two separate volumes and a decision for A. Elapsed time reflects an automated test.",
      ],
      after: "r04/after-c-dark-ru-390.webp",
    },
    {
      id: "period",
      stage: "R05",
      title: ["3 тренировки за 7 дней", "3 workouts in 7 days"],
      note: [
        "Те же три тренировки. Раньше в центре был дневной максимум 1, теперь видны итог, время и рабочие подходы.",
        "The same three workouts. The period total, time and working sets take priority over the daily peak of one.",
      ],
      before: "r05/overview-dark-ru-390-before.webp",
      after: "r05/overview-dark-ru-390.webp",
    },
    {
      id: "period-en",
      stage: "R05",
      title: ["График и таблица периода", "Period chart and table"],
      note: [
        "Светлая тема. Рядом с упражнением видны оба интервала без смешения единиц.",
        "Light theme. Both periods stay visible next to the selected exercise. Units remain separate.",
      ],
      before: "r05/overview-light-en-1440-before.webp",
      after: "r05/overview-light-en-1440.webp",
    },
    {
      id: "partial-time",
      stage: "R05",
      title: [
        "Известно время двух тренировок",
        "Timing available for two workouts",
      ],
      note: [
        "Free, ширина 360 px. Учитываются три занятия и известная длительность двух из них.",
        "Free at 360 px. All three sessions count. Time is available for two of them.",
      ],
      after: "r05/week-dark-ru-360.webp",
    },
    {
      id: "exercise-days",
      stage: "R05",
      title: ["Значения по дням", "Daily values"],
      note: [
        "Длинное название. Вес одной гантели от 10 до 12,5 кг, таблица под графиком.",
        "Long exercise name. Per-dumbbell weight changes from 10 to 12.5 kg. The table opens below the chart.",
      ],
      after: "r05/days-dark-ru-390.webp",
    },
    {
      id: "strength",
      stage: "R05",
      title: ["Динамика расчётного 1ПМ", "Estimated 1RM trend"],
      note: [
        "64,3 кг и 60 кг в разные даты. Показана разница, доступна методика расчёта.",
        "64.3 kg and 60 kg on different dates. The change and estimation method are available.",
      ],
      before: "r05/strength-dark-ru-390-before.webp",
      after: "r05/strength-dark-ru-390.webp",
    },
    {
      id: "strength-lb",
      stage: "R05",
      title: ["Динамика за гантель", "Per-dumbbell performance"],
      note: [
        "Free. Тот же выбор упражнения при переходе из обзора. Фунты не пересчитываются в килограммы.",
        "Free. The exercise selected on Overview remains selected. Recorded pounds are preserved.",
      ],
      after: "r05/selected-light-en-390.webp",
    },
    {
      id: "record-source",
      stage: "R05",
      title: ["Исходный подход", "Source set"],
      note: [
        "Локальный API. После исправления тренировки рекорд открывает вторую рабочую строку в актуальной ревизии.",
        "Local API. After a correction, the record opens the second working set in the latest revision.",
      ],
      after: "r05/mvp-source-dark-ru-390.webp",
    },
    {
      id: "measurements",
      stage: "R05",
      title: ["Сводка замеров", "Measurement summary"],
      note: [
        "Одна запись 158,125 lb. В сводке 71,7 кг. Разрыв линии обозначает пропуск дат.",
        "The same 158.125 lb entry now shows 71.7 kg on the summary. A gap represents missing dates.",
      ],
      before: "r05/trend-dark-ru-390-before.webp",
      after: "r05/trend-dark-ru-390.webp",
    },
    {
      id: "measurement-reading",
      stage: "R05",
      title: [
        "Исходное значение и полный пересчёт",
        "Source value and full conversion",
      ],
      note: [
        "158,125 lb дают 71,72429350625 кг. Изменение с первой записи вычислено до округления.",
        "158.125 lb is 71.72429350625 kg. The difference from the first reading is calculated before rounding.",
      ],
      after: "r05/reading-dark-ru-390.webp",
    },
    {
      id: "measurement-goal",
      stage: "R05",
      title: ["Цель в других единицах", "Goal in different units"],
      note: [
        "Единицы цели и записи сохранены. Знаком ≈ отмечено приближённое отображение пересчёта.",
        "The original units of the goal and entry are preserved. ≈ marks an approximate conversion.",
      ],
      after: "r05/goal-reading-light-en-1440.webp",
    },
    {
      id: "measurement-history",
      stage: "R05",
      title: ["Даты, единицы и изменения", "Dates, units and edits"],
      note: [
        "Исходные показания и пересчёт в единицы профиля. У каждого действия своя область нажатия.",
        "Original values and conversions to the profile units. Each action has its own touch target.",
      ],
      before: "r05/history-light-en-390-before.webp",
      after: "r05/history-light-en-390.webp",
    },
    {
      id: "coach-permission",
      stage: "R06",
      title: [
        "Клиент решает, показывать ли веса",
        "The client decides whether to share loads",
      ],
      note: [
        "Development, реальные запросы. Разрешены результаты и обсуждение. У нового флажка нет заранее выставленного согласия.",
        "Development with the live API. Results and discussion are enabled. The new permission starts off.",
      ],
      before: "r06/live-privacy-dark-ru-390-before.webp",
      after: "r06/live-privacy-dark-ru-390.webp",
    },
    {
      id: "coach-load",
      stage: "R06",
      title: ["Два занятия по 24 повтора", "Two sessions with 24 reps each"],
      note: [
        "Development, принятая версия. После отдельного согласия виден фактический вес 60 кг в каждом подходе второй тренировки. В плане было 50 кг.",
        "Development, accepted assignment. With consent, all three sets of the second workout show 60 kg. The target was 50 kg.",
      ],
      before: "r06/live-with-facts-dark-ru-390-before.webp",
      after: "r06/live-with-facts-dark-ru-390.webp",
    },
    {
      id: "coach-40",
      stage: "R06",
      title: ["В первом занятии было 40 кг", "The first workout used 40 kg"],
      note: [
        "Тот же клиент выполнил три подхода по восемь. Тренер открыл первое занятие в Development.",
        "The same client completed three sets of eight. The trainer opened the first workout in Development.",
      ],
      after: "r06/live-load-40-dark-ru-390.webp",
    },
    {
      id: "coach-revoked",
      stage: "R06",
      title: [
        "После отзыва остаётся сводка",
        "The summary remains after revocation",
      ],
      note: [
        "Открытая вкладка тренера в Development. Без ручного обновления исчезли строки подходов и кнопка их запроса.",
        "Live Development tab. The set values and the request button disappeared without a manual refresh.",
      ],
      after: "r06/live-revoked-details-dark-ru-390.webp",
    },
    {
      id: "coach-limits",
      stage: "R06",
      title: ["Отключение результатов", "Turning results off"],
      note: [
        "Тестовая форма в светлой теме. Зависимые разрешения выключаются вместе со сводкой.",
        "Light theme fixture. Turning off results also removes both dependent permissions.",
      ],
      before: "r06/permissions-light-en-1440-before.webp",
      after: "r06/permissions-light-en-1440.webp",
    },
    {
      id: "coach-lb",
      stage: "R06",
      title: ["Фунты и общий вес", "Pounds and total weight"],
      note: [
        "Проверка с подставленным ответом. Показаны исходные единицы и два разных результата. Фокус находится на кнопке закрытия.",
        "Fixture response. Two different rep counts in the recorded unit. Closing the set list is keyboard accessible.",
      ],
      after: "r06/facts-light-en-390.webp",
    },
    {
      id: "coach-narrow",
      stage: "R06",
      title: ["Подходы на ширине 360", "Sets at 360 px"],
      note: [
        "Проверка с подставленным ответом. Веса, повторы и тип помещаются в одну строку.",
        "Fixture response. The load, reps and set type fit on one line.",
      ],
      after: "r06/facts-dark-ru-360.webp",
    },
    {
      id: "coach-save",
      stage: "R06",
      title: ["Кнопка сохранения на 360 × 800", "Save at 360 × 800"],
      note: [
        "Промежуточная и финальная версии той же формы. Все три разрешения и кнопка сохранения целиком видны при открытии.",
        "Intermediate and final versions of the same form. All permissions and the save button are visible on open.",
      ],
      before: "r06/consent-dark-ru-360-before.webp",
      after: "r06/consent-dark-ru-360.webp",
    },
    {
      id: "trial-plan",
      stage: "R07",
      title: ["Три подхода и следующая цель", "Three sets and the next target"],
      note: [
        "Сайт · 3 × 60 × 8 дают 1 440 кг. Под итогом отдельный пример DP-B по двум условным занятиям.",
        "Website · 3 × 60 × 8 gives 1,440 kg. A separate DP-B example below uses two sample workouts.",
      ],
      before: "r07/volume-dark-ru-390-before.webp",
      after: "r07/volume-dark-ru-390.webp",
    },
    {
      id: "trial-en",
      stage: "R07",
      title: ["Пример в фунтах", "Pound example"],
      note: [
        "На сайте для фунтов задан отдельный пример. Два раза по 2 × 8 с 110 фунтами, затем 115 с шагом 5.",
        "The lb example has its own sample data. After two sessions of 2 × 8 at 110 lb, the next weight is 115 lb.",
      ],
      after: "r07/volume-lb-light-en-390.webp",
    },
    {
      id: "trial-wide",
      stage: "R07",
      title: ["Проба на большом экране", "Desktop trial"],
      note: [
        "Главное действие открывает пустой план. Расчёт объёма и шаг веса остаются видимыми.",
        "The primary action opens a blank plan. Volume and the weight increment stay visible.",
      ],
      after: "r07/volume-dark-ru-1440.webp",
    },
    {
      id: "trial-blank",
      stage: "R07",
      title: ["Свой план с нуля", "Start a blank plan"],
      note: [
        "Живой API · после регистрации с сайта поля пусты. На сервере нет программ и занятий.",
        "Live API · fields are blank after registration from the website. No programs or workouts on the server.",
      ],
      after: "r07/live-blank-light-en-390.webp",
    },
    {
      id: "weekly-example",
      stage: "R07",
      title: ["Пример сравнения недель", "Weekly comparison example"],
      note: [
        "Free · переход из отчёта. Видны подпись примера, условные недели и возврат в отчёт.",
        "Free · reached from a report. A labelled example, two sample weeks and a link back.",
      ],
      before: "r07/subscription-dark-ru-390-before.webp",
      after: "r07/subscription-dark-ru-390.webp",
    },
    {
      id: "weekly-wide",
      stage: "R07",
      title: ["Пример и текущие права", "Example and current access"],
      note: [
        "Пример в светлой теме визуально отделён от текущих прав и таблицы тарифов.",
        "Light theme · the example sits apart from the current access and plan comparison.",
      ],
      after: "r07/subscription-light-en-1440.webp",
    },
    {
      id: "report-return",
      stage: "R07",
      title: ["Вернуться к тому же упражнению", "Return to the same exercise"],
      note: [
        "Free · свои даты, раздел «Сила», тяга гантелей и повторы. После смены порядка строк упражнение осталось тем же.",
        "Free · custom dates, Strength, dumbbell row and reps. Selection survives reordering of the exercise list.",
      ],
      after: "r07/returned-dark-ru-390.webp",
    },
  ],
};
