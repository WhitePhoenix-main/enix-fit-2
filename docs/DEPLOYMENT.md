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

Для E2E оставьте API запущенным и освободите порт 3000 для собранного Next.js. Без ENIX_LIVE пропускается тест реального API. Без ENIX_TEST_POSTGRES пропускается тест PostgreSQL. [CI](../.github/workflows/ci.yml) готовит отдельные базы и выполняет проверки без публикации. Для доступа к локальному браузеру используйте только доверенную машину.

## До production

Отдельно спроектировать сборку образов, управление ключами, TLS, отдельные роли для миграций и приложения, S3, маршрутизацию, сбор телеметрии без личных данных и сигналы готовности. До миграции сохранить резервную копию и проверить восстановление на отдельном экземпляре, сверить версии, число записей и связи, измерить время восстановления и допустимую потерю данных. Сначала применять совместимую схему, затем приложение. При ошибке остановить запись, вернуть совместимый выпуск, при необходимости восстановить проверенную копию в отдельной БД и сверить изменения. Это требования к Stage 18. Производственные процедуры пока не испытаны.
