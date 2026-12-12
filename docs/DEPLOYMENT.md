# Локальная среда и проверки

## Чистый запуск

Понадобятся Git, PowerShell 7.2+, Node.js 26 с npm 11, SDK .NET 10.0.300 или новее в пределах 10.0, Docker с Linux-контейнерами и Compose. Рекомендуются актуальные исправления безопасности. Все команды из корня. Локальные данные должны быть тестовыми.

```powershell
npm ci
dotnet restore backend/EnixFit.slnx --locked-mode
dotnet build backend/EnixFit.slnx --no-restore
npm run api:generate
. ./infrastructure/local.ps1
dotnet run --project backend/EnixFit.Api --no-build -- --migrate
dotnet run --project backend/EnixFit.Api --no-build
```

Во втором терминале выполните `npm run dev`. Приложение доступно на [127.0.0.1:3000](http://127.0.0.1:3000), проверка соединения на [/status](http://127.0.0.1:3000/status), схема в [Development](http://127.0.0.1:5080/openapi/v1.json). Назначение прокси ENIX_API_ORIGIN задаётся при сборке.

Скрипт создаёт случайный пароль в .local/postgres.password и задаёт переменные среды текущей оболочки. Не публикуйте эту папку, не используйте учётную запись владельца кластера вне изолированной разработки. Не меняйте файл пароля для существующего тома. Для повторного подключения используйте `. ./infrastructure/local.ps1 env`. Compose публикует только loopback 55432. На первом запуске создаются enixfit и enixfit_test. Остановка через `docker compose stop` в той же оболочке сохраняет данные. Сервер и web останавливаются Ctrl+C.

### Windows без Docker

Скачайте архив 18.7 x64 с [официальной страницы EDB](https://www.enterprisedb.com/download-postgresql-binaries), проверьте SHA-256 по ссылке checksum и распакуйте в .local/postgres так, чтобы существовал файл .local/postgres/pgsql/bin/pg_ctl.exe. Выполните `. ./infrastructure/local.ps1 portable` вместо вызова без параметра. Варианты используют один порт, одновременно их не запускают. Для остановки запустите `& .local/postgres/pgsql/bin/pg_ctl.exe -D .local/data -m fast -w stop`.

### Проверки

```powershell
. ./infrastructure/local.ps1 env
dotnet test --solution backend/EnixFit.slnx --no-build
npm run typecheck
npm test
npm run build
npx playwright install chromium --only-shell
$env:ENIX_LIVE = "1"
npm run e2e
git diff --exit-code -- backend/openapi.json packages/api-client/schema.ts
```

Для E2E оставьте API запущенным и освободите порт 3000 для собранного Next.js. Без ENIX_LIVE пропускаются сценарии с реальным API. Без ENIX_TEST_POSTGRES пропускаются интеграционные проверки PostgreSQL. [CI](../.github/workflows/ci.yml) готовит отдельные базы и выполняет проверки без публикации. Для доступа к локальному браузеру используйте только доверенную машину.

### Локальные аккаунты и PWA

В Development используйте один адрес на протяжении сеанса, например [127.0.0.1:3000](http://127.0.0.1:3000/). Для команд разрешены только локальные origin, перечисленные в [описании API](../backend/README.md). Профиль хранится в PostgreSQL. Отдельная сессия создаётся при каждом входе. Команда выхода закрывает текущую сессию во всех вкладках этого профиля браузера. Пароль, почта и одноразовые данные проверки запроса не должны попадать в отчёты.

При ENIX_LIVE=1 [сценарий аккаунта](../tests/e2e/account.spec.ts) создаёт случайный адрес в example.invalid в базе запущенного API. [Сценарий библиотеки](../tests/e2e/library.spec.ts) использует ещё два аккаунта. При успешном завершении сеансы закрыты, тестовые записи остаются в БД. Для отдельного прогона после инициализации среды остановите обычный API. В новом терминале выполните команды ниже. Сохраните порт 5080 для одного процесса. Отключите тестовый API перед возвратом к обычной базе.

```powershell
. ./infrastructure/local.ps1 env
$env:ConnectionStrings__Postgres = $env:ENIX_TEST_POSTGRES
dotnet run --project backend/EnixFit.Api --no-build -- --migrate
dotnet run --project backend/EnixFit.Api --no-build
```

Для [проверки PWA](PWA.md) в отдельном профиле браузера используйте `npm run build` и `npm run start`. В dev новая регистрация Service Worker отключена. Вне Development требуется HTTPS и точный Security__BrowserOrigin. Перед внешним доступом проверить [ограничения](SECURITY.md).

### Обновление каталога

После изменений [каталога](../backend/Modules/Exercises/Content/exercises.json) пересоберите API. При запуске с --migrate последовательно обновляются схемы Identity и Exercises. Поддерживайте [реестр схем](EXERCISE_MEDIA.md) в той же версии сайта и перезапускайте процессы после сборки. Изменения карточек и геометрии проверяет `npm test`. Для выборочной проверки библиотеки на тестовой БД используйте `npm run e2e -- tests/e2e/library --workers=3` с ENIX_LIVE=1. При ENIX_SHOTS=1 снимки сохраняются в test-results/library. Реальную учётную запись в этих проверках использовать нельзя.

## До production

Отдельно спроектировать сборку образов, управление ключами, TLS, отдельные роли для миграций и приложения, S3, маршрутизацию, сбор телеметрии без личных данных и сигналы готовности. До миграции сохранить резервную копию и проверить восстановление на отдельном экземпляре, сверить версии, число записей и связи, измерить время восстановления и допустимую потерю данных. Сначала применять совместимую схему, затем приложение. При ошибке остановить запись, вернуть совместимый выпуск, при необходимости восстановить проверенную копию в отдельной БД и сверить изменения. Это требования к Stage 18. Производственные процедуры пока не испытаны.

## Сравнение вариантов

Команда `npm run storybook` открывает сервер [Storybook](http://127.0.0.1:6006/?path=/story/enix-panel--gallery). Для сборки отдельных примеров выполните `npm run storybook:build`. Для проверки документации есть `node tests/docs/check.mjs`.

Для повторения матрицы из корня выполните следующие команды с запущенным API, собранным приложением и свободным портом 3000.

```powershell
$env:ENIX_SHOTS = "1"
$env:ENIX_LIVE = "1"
npm run e2e -- --workers=3
node tests/e2e/export-review.mjs
```

Последняя команда готовит сравнение в test-results/review-candidate. Эталоны в docs/review остаются неизменными. На Windows запустите `npm run e2e -- tests/e2e/carbon.spec.ts --workers=2` для 12 сравнений в Chromium. Остальные ОС используют функциональную матрицу. Данные зафиксированы параметром freeze=1. Размеры 390 × 844 и 1440 × 900 отражают видимую часть страницы. [Галерея](review/index.html) открывается локально без сервера. Для перехода в демо требуется запущенный Next.js.

Режимы проверки на странице /demo задаются параметрами concept=carbon|pulse|tempo, screen=home|workout|progress, theme=dark|light, lang=ru|en, unit=kg|lb и state=normal|empty|loading|error|offline. Образец [английской аналитики](http://127.0.0.1:3000/demo?concept=carbon&screen=progress&lang=en&theme=light&unit=lb). Параметр offline показывает демонстрационное состояние интерфейса. Для реальной записи без сети используйте корневой маршрут и подготовку устройства через профиль.

### Свободная тренировка

На Stage 05 команда --migrate дополнительно обновляет схему training. Выполняйте `npm run e2e -- tests/e2e/training --workers=3` с ENIX_LIVE=1 и тестовыми данными. Набор создаёт три отдельных синтетических аккаунта в базе запущенного API. При ENIX_SHOTS=1 снимки состояний с подставленными ответами сохраняются в test-results/training. Не запускайте проверки прав и доступности таблиц xUnit одновременно с браузерными на одной БД. Для проверки в двух терминалах используйте отдельные enixfit и enixfit_test.

Для Stage 06 повторите --migrate перед запуском. Миграции Identity и Training заполняют даты входа и действий для прежних записей. Сборка веб-клиента включает [подготовку оболочки](PWA.md). Для проверки используйте отдельный профиль браузера и тестовые БД. При установленном ENIX_LIVE=1 выполните `npm run e2e -- tests/e2e/offline tests/e2e/pwa --workers=2`. Шесть сквозных сценариев используют семь синтетических аккаунтов. Часть специально теряет клиентские cookies, записи тестовых сеансов остаются в БД до истечения. Набор с ENIX_SHOTS=1 сохраняет только экраны с данными тестовых тренировок и визуальные фикстуры, без ключей и введённых фраз. Дополнительный запуск с профилем Pixel доступен через `npm run e2e -- --config playwright.mobile.config.ts --project=pixel`. Дайте лимитам локального API восстановиться между частыми повторными прогонами.

Для отдельной проверки восстановления с профилем iPhone 13 используйте `npx playwright install webkit` и `npm run e2e -- --config playwright.mobile.config.ts --project=iphone`. При использовании собственного PLAYWRIGHT_BROWSERS_PATH установите один и тот же путь перед обеими командами. Этот сценарий использует синтетические начальные GET без авторизации. Серверный вход с Secure cookies проверяйте отдельно на доверенном HTTPS-стенде. Профили воспроизводят параметры [эмуляции Playwright](https://playwright.dev/docs/emulation). Для приёмки нужны и физические устройства.
