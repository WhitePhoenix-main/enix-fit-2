# Enix Fit API · Identity

## Контракт перед реализацией

Хост EnixFit.Api объединяет модули в одном процессе. Модуль Identity владеет собственной схемой PostgreSQL `identity` и контекстом `IdentityStore`. Ключи пользователей и ролей имеют тип Guid (uuid). В схеме хранятся стандартные сущности ASP.NET Core Identity версии 3. Пользователь связан с ролями через таблицу членства, с утверждениями, внешними логинами, ключами доступа и токенами по UserId. Уникальность нормализованного адреса электронной почты проверяют Identity и индекс БД. История миграций хранится в `identity.__EFMigrationsHistory`. Другие модули будут ссылаться на UserId через контракты. Данных профиля или тренировок в первой миграции нет.

| Маршрут GET | Доступ | Ответ |
|---|---|---|
| `/api/health/live` | публичный | 200, `{"status":"healthy"}` независимо от БД |
| `/api/health/ready` | публичный | 200 при доступной БД с применёнными миграциями и доступной таблицей пользователей, иначе 503 и `{"status":"unhealthy"}` |
| `/openapi/v1.json` | Development | описание HTTP-контракта без адреса конкретной машины |

Проверки состояния не возвращают идентификаторы, строки подключения или подробности ошибок.

## Контракт Stage 03

Миграция `ProfilesAndSessions` добавляет в схему `identity` две таблицы. Первичный ключ закрытого профиля `Profiles.UserId` одновременно ссылается на пользователя. Профиль отделён от учётных данных. Поля включают отображаемое имя, локаль, тему, единицы, часовой пояс IANA и завершение настройки. Ревизия обнаруживает одновременные записи в БД в рамках обработки запроса. Для ранее существовавших пользователей создаются пустые профили. Новая регистрация создаёт профиль и аккаунт вместе.

В `Sessions` у каждого входа отдельный случайный UUID, ссылка на пользователя и абсолютное время истечения в UTC. Подписанный и зашифрованный билет содержит идентификаторы пользователя и сессии, а также метку безопасности Identity. Каждый запрос с билетом сверяется с сервером. Выход удаляет конкретную сессию, остальные устройства не затрагиваются. Удаление пользователя каскадно удаляет его профиль и сессии. В таблицах профилей и сессий нет паролей, содержимого cookies и CSRF-токенов.

| Метод и путь | Успех |
|---|---|
| GET `/api/v1/auth/csrf` | 200, токен для заголовка `X-CSRF-TOKEN` и id активного аккаунта либо null |
| POST `/api/v1/auth/register` | 200, новый сеанс и профиль |
| POST `/api/v1/auth/login` | 200, новый сеанс и профиль |
| POST `/api/v1/auth/logout` | 204, отзыв текущего сеанса |
| GET `/api/v1/profile` | 200, только собственный профиль |
| PUT `/api/v1/profile` | 200, обновлённый профиль с завершённой первичной настройкой |

Настройки по умолчанию — пустое имя, ru, dark, kg, UTC, `onboarded=false`. При сохранении требуются имя от 1 до 64 кодовых единиц UTF-16 после удаления пробелов по краям, ru или en, dark или light, kg или lb, IANA-зона вида Asia/Irkutsk или UTC. Идентификатор владельца берётся из сеанса. Лишние поля JSON отклоняются. Лимит тела запроса Kestrel для `/api/v1` составляет 16 КиБ.

Пароль регистрации имеет длину 15–128 кодовых единиц UTF-16. Нет обязательных классов символов. При входе и регистрации применяется Identity V3 с 220 000 итераций PBKDF2. Ошибка входа одинакова для неверного пароля и неизвестного адреса. Повторная регистрация возвращает общую ошибку 400. Успешная регистрация сразу создаёт сеанс, поэтому по различию ответов 200 и 400 можно косвенно определить занятость адреса. До публичного запуска решить вопрос подтверждения почты, восстановления доступа и блокировки скомпрометированных паролей.

### Обмен с браузером

1. При запуске и смене вкладки проверять актуальность сеанса через GET профиля. При 401 скрыть приватные данные.
2. Перед изменением получить новый токен через GET `/api/v1/auth/csrf`. Сверить поле `id` с текущим аккаунтом или null для входа. При расхождении обновить состояние и остановить команду. Хранить токен только в памяти.
3. Отправлять JSON и заголовок `X-CSRF-TOKEN` с того же origin. ASP.NET Core Antiforgery проверяет пару cookie и токена, пользователя и идентификатор сеанса. Выход выполняется без тела. После входа или выхода предыдущий токен для нового сеанса не подходит.
4. При отказе проверять HTTP-статус. В теле Problem Details передаются `code` и `traceId`. 400 означает отклонённый ввод, 401 — отсутствие сессии или неуспешный вход, 403 — нарушение требований источника, транспорта или CSRF, 409 — конфликт состояния, 429 — превышение лимита. Приватные ответы используют `Cache-Control: no-store`.

Cookie `__Host-enix` имеет атрибуты Secure, HttpOnly, SameSite=Lax и Path=/. Срок билета 8 часов со скользящим продлением. Серверное ограничение 14 дней с момента входа. Истёкшие записи удаляются при следующем входе пользователя. Cookie `__Host-enix-csrf` использует SameSite=Strict, Secure и HttpOnly.

Только локальный Development допускает HTTP на loopback через Next.js с origin `http://127.0.0.1:3000` или `http://localhost:3000`. Заголовки Set-Cookie всегда содержат Secure. В остальных средах API требует HTTPS. Задайте точный публичный origin с https без завершающего слеша в `Security__BrowserOrigin`. До настройки доверенного прокси и защиты ключей ASP.NET Data Protection для production использовать только тестовую среду. Стандартное хранилище ключей потребует доступа к профилю пользователя при старте приложения и генерации OpenAPI.

Лимиты действуют внутри одного процесса в фиксированных окнах по минуте. Регистрация и вход вместе допускают 30 запросов на адрес и 8 корректно сформированных попыток на нормализованную почту. Для остальных маршрутов аккаунта предусмотрено 240 запросов на адрес, для проверки готовности — 120. Через локальный Next.js сервер видит адрес прокси. Произвольные forwarded-заголовки игнорируются. Перед публичным запуском нужны проверка доверенных прокси и настройка порогов под реальную нагрузку.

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

Задайте `ENIX_TEST_POSTGRES` отдельно для интеграционных тестов. Используйте изолированный экземпляр PostgreSQL и одноразовую базу с суффиксом `_test`. Тест хранилища выполняет миграции дважды, проверяет готовность БД и уникальность почты, затем откатывает транзакцию. HTTP-тесты создают синтетические аккаунты с уникальными адресами в example.invalid и удаляют их после проверок. Миграции остаются в тестовой базе. Без переменной проверки PostgreSQL отображаются как пропущенные. В CI требуются все тесты.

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

## Основания решений Stage 03

Проверены 13 декабря 2026 года.

- [Настройки Identity](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/identity-configuration?view=aspnetcore-10.0), [требования к паролям](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html) и [параметры PBKDF2](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).
- [Проверка cookie при каждом запросе](https://learn.microsoft.com/en-us/aspnet/core/security/authentication/cookie?view=aspnetcore-10.0), [атрибуты и префиксы Set-Cookie](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Set-Cookie).
- [ASP.NET Core Antiforgery](https://learn.microsoft.com/en-us/aspnet/core/security/anti-request-forgery?view=aspnetcore-10.0), [проверка Origin](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) и [ограничение частоты запросов](https://learn.microsoft.com/en-us/aspnet/core/performance/rate-limit?view=aspnetcore-10.0).
