# Enix Fit API · Stage 01

## Контракт перед реализацией

Хост EnixFit.Api объединяет модули в одном процессе. Модуль Identity владеет собственной схемой PostgreSQL `identity` и контекстом `IdentityStore`. Ключи пользователей и ролей имеют тип Guid (uuid). В схеме хранятся стандартные сущности ASP.NET Core Identity версии 3. Пользователь связан с ролями через таблицу членства, с утверждениями, внешними логинами, ключами доступа и токенами по UserId. Уникальность нормализованного адреса электронной почты проверяют Identity и индекс БД. История миграций хранится в `identity.__EFMigrationsHistory`. Другие модули будут ссылаться на UserId через контракты. Данных профиля или тренировок в первой миграции нет.

| Маршрут GET | Доступ | Ответ |
|---|---|---|
| `/api/health/live` | публичный | 200, `{"status":"healthy"}` независимо от БД |
| `/api/health/ready` | публичный | 200 при доступной БД с применёнными миграциями и доступной таблицей пользователей, иначе 503 и `{"status":"unhealthy"}` |
| `/openapi/v1.json` | Development | описание HTTP-контракта без адреса конкретной машины |

Проверки состояния не возвращают идентификаторы, строки подключения или подробности ошибок. Регистрация, сессии, авторизация на уровне объектов и CSRF относятся к Stage 03. До их реализации пользовательские данные через API недоступны.

## Сборка и запуск

Выполняйте команды из корня репозитория. Требуется SDK .NET 10 согласно [global.json](../global.json). Для локальной работы используйте актуальный патч безопасности. Восстановление зависимостей проверяет `packages.lock.json` каждого проекта. Сборка API автоматически генерирует [openapi.json](openapi.json). Обновляйте клиент при изменении этого файла.

```sh
dotnet restore backend/EnixFit.slnx --locked-mode
dotnet build backend/EnixFit.slnx --no-restore
dotnet test --solution backend/EnixFit.slnx --no-build
```

Для разработки задайте переменную среды `ConnectionStrings__Postgres` со строкой подключения Npgsql к локальной БД. Хост сам не запускает миграции. Перед первым стартом выполните команду `--migrate`, которая завершает процесс после применения ожидающих миграций. Для обычного старта используется [профиль](EnixFit.Api/Properties/launchSettings.json) Development на `http://127.0.0.1:5080`.

```sh
dotnet run --project backend/EnixFit.Api --no-build -- --migrate
dotnet run --project backend/EnixFit.Api --no-build
```

Задайте `ENIX_TEST_POSTGRES` отдельно для интеграционного теста. Используйте изолированный экземпляр PostgreSQL и одноразовую базу с суффиксом `_test`. Тест выполняет миграции дважды, проверяет готовность БД и уникальность почты, затем откатывает транзакцию с тестовыми данными. Миграции остаются в тестовой базе. Без переменной тест отображается как пропущенный. В CI требуются все тесты.

Для разработки миграций используется локальная версия `dotnet-ef`. Выполняйте следующие команды в каталоге `backend`. После генерации проверьте операции `Up` и `Down`, затем запустите тесты на чистой тестовой БД.

```sh
dotnet tool restore
dotnet ef migrations add MigrationName --project Modules/Identity --startup-project EnixFit.Api
```

OpenTelemetry собирает метрики и трассировки ASP.NET Core под именем `EnixFit.Api`. Для передачи задайте `OTEL_EXPORTER_OTLP_ENDPOINT` доверенного коллектора. По умолчанию экспорт отключён.

## Источники выбора версий

Проверены 12 декабря 2026 года. Версии пакетов зафиксированы в проектах и файлах блокировки.

- [Ветка .NET 10 LTS и исправления безопасности](https://dotnet.microsoft.com/en-us/download/dotnet/10.0), [Identity EF Core](https://www.nuget.org/packages/Microsoft.AspNetCore.Identity.EntityFrameworkCore/10.0.16) и [EF Core Design](https://www.nuget.org/packages/Microsoft.EntityFrameworkCore.Design/10.0.16) версии 10.0.16.
- [Генерация OpenAPI при сборке в ASP.NET Core 10](https://learn.microsoft.com/aspnet/core/fundamentals/openapi/aspnetcore-openapi?view=aspnetcore-10.0).
- [Провайдер Npgsql](https://www.npgsql.org/efcore/) для [линии EF Core 10](https://www.nuget.org/packages/Npgsql.EntityFrameworkCore.PostgreSQL/10.0.4) версии 10.0.4.
- [OpenTelemetry для ASP.NET Core](https://opentelemetry.io/docs/languages/dotnet/getting-started/) и [экспортёр OTLP 1.21.0](https://www.nuget.org/packages/OpenTelemetry.Exporter.OpenTelemetryProtocol/1.21.0).
- [xUnit.net v3 4.0.4](https://xunit.net/releases/v3/4.0.4) с [Microsoft.Testing.Platform для SDK 10](https://xunit.net/docs/getting-started/v3/microsoft-testing-platform).
