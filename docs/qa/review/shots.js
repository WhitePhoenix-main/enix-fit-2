// Относительные пути к WebP внутри docs/qa. Все подписи задаются парой [RU, EN].
// homes — три объекта { id, phone, desktop } с id «a», «b» и «c».
// pairs — { id, stage, title, note, before, after }. Уникальный id — часть ссылки #id.
// Для нового экрана можно опустить before. Полную страницу указывайте отдельно
// в fullBefore и fullAfter. differentSize: true допустимо при разборе неверного размера.
window.enixReview = {
  homes: [],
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
  ],
};
