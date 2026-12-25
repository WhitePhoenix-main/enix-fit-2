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
  ],
};
