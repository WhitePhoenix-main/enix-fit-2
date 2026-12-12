# Решения

Стек и границы согласованы в [исходном задании](BRIEF.md). Внутренние решения отделены от приёмки продукта.

- [ADR 0001](adr/0001-modules.md) определяет модульный монолит. Выделять общую сборку BuildingBlocks будем при появлении повторного использования.
- [ADR 0002](adr/0002-api.md) задаёт единый origin и клиент из OpenAPI.
- [ADR 0003](adr/0003-offline-sync.md) описывает будущую синхронизацию.
- [ADR 0004](adr/0004-history.md) описывает версионирование истории.
- Внутренний MVP предложен на Stage 09. Это точка проверки самостоятельной тренировки. Дальнейшие этапы сохраняются.
- Один npm lockfile и workspaces. Выбраны [Next.js 16](https://nextjs.org/docs/app/getting-started/installation), [React 19](https://react.dev/versions), [Tailwind 4](https://tailwindcss.com/docs/installation/framework-guides/nextjs), [Node 26](https://nodejs.org/en/about/previous-releases), [TanStack Query](https://tanstack.com/query/latest/docs/framework/react/installation). [OpenAPI TypeScript](https://openapi-ts.dev/introduction) 7.13.0 объявляет peer dependency typescript ^5.x. Поэтому зафиксирована совместимая [ветка 5.9](https://www.typescriptlang.org/docs/handbook/release-notes/typescript-5-9.html). Перед обновлением перепроверить npm view openapi-typescript peerDependencies.
- Инструменты проверок — [Vitest](https://vitest.dev/guide/), [Playwright](https://playwright.dev/docs/intro) и [Storybook](https://storybook.js.org/docs/get-started/install). Конкретные версии зафиксированы в package-lock.json. Серверные источники — в [backend](../backend/README.md).
- Поддерживаемая [ветка PostgreSQL 18](https://www.postgresql.org/support/versioning/) используется локально и в CI. Для [образа 18](https://hub.docker.com/_/postgres) монтируется /var/lib/postgresql. Compose обслуживает БД, оба приложения запускаются отдельными процессами разработки. Переносимый сервер Windows даёт альтернативу при недоступном Docker.
- **Stage 02.4 · Accepted.** Владелец утвердил A · Carbon как основное направление с возможностью дальнейшей дизайнерской доработки. Зафиксированы тёмная и светлая темы, лаймовый акцент, контрастная строка текущего подхода и адаптивная навигация. Допустимо уточнять типографику и нумерацию с учётом опыта Tempo в пределах Carbon. Другие направления доступны только в архиве сравнения. Переход к Stage 03 разрешён. Решение не распространяется на приёмку новых функций и экранов.

- **Stage 03.** Корневой маршрут открывает рабочий аккаунт. Фрагмент адреса хранит только раздел. Владелец данных определяется серверным сеансом. Демонстрационные данные из /demo не используются в профиле. Уведомления между вкладками через [BroadcastChannel](https://developer.mozilla.org/en-US/docs/Web/API/Broadcast_Channel_API) инициируют повторное чтение с сервера без передачи содержимого профиля или токенов. Изменения настроек записываются при явном сохранении.
- Для [первой версии PWA](PWA.md) выбран статический список публичных ресурсов с проверкой целостности и штатное ожидание обновления. Профиль и API в Cache Storage не попадают. Синхронизация запланирована в [ADR 0003](adr/0003-offline-sync.md).
