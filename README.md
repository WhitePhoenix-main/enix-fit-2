# Enix Fit 2.0

Веб-приложение для дневника силовых тренировок, прогрессии нагрузки и работы с тренером. Проект в разработке. [Состояние и следующий шаг](docs/PROGRESS.md) · [спецификация](docs/PRODUCT_SPEC.md) · [архитектура](docs/ARCHITECTURE.md) · [результаты проверок](docs/QA_REPORT.md).

## Визуальный эталон

Владелец утвердил [Carbon](docs/DESIGN_SYSTEM.md) как Master Reference. [Архив сравнения](docs/review/index.html) работает без сервера. После локального запуска доступны [демо Carbon](http://127.0.0.1:3000/demo?concept=carbon), [Pulse](http://127.0.0.1:3000/demo?concept=pulse) и [Tempo](http://127.0.0.1:3000/demo?concept=tempo). Данные на /demo синтетические и сбрасываются при перезагрузке.

## Запуск разработки

Требуются Node.js 26, SDK .NET 10, PowerShell 7.2+ и Docker Compose. В [инструкции](docs/DEPLOYMENT.md) есть вариант Windows без Docker и команды проверок.

```powershell
npm ci
dotnet build backend/EnixFit.slnx
npm run api:generate
. ./infrastructure/local.ps1
dotnet run --project backend/EnixFit.Api --no-build -- --migrate
dotnet run --project backend/EnixFit.Api --no-build
```

В другом терминале запустите `npm run dev`. Откройте [веб-приложение](http://127.0.0.1:3000) или [проверку API и PostgreSQL](http://127.0.0.1:3000/status).

Правила работы изложены в [AGENTS.md](AGENTS.md). Исходный документ с требованиями находится в [docs/BRIEF.md](docs/BRIEF.md).
