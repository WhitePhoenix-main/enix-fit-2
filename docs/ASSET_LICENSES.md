# Источники и права

| Материал | Источник и условия | Использование |
|---|---|---|
| Manrope Variable | [OFL 1.1](../apps/web/public/licenses/manrope.txt), @fontsource-variable/manrope | Основной текст и цифры, локальные WOFF2 |
| Roboto Condensed Variable | [OFL 1.1](../apps/web/public/licenses/roboto-condensed.txt), @fontsource-variable/roboto-condensed | Заголовки, локальные WOFF2 |
| Lucide React | [ISC и MIT для производных Feather](../apps/web/public/licenses/lucide.txt) | Пиктограммы интерфейса |
| Dexie 4.4.4 | [Apache 2.0](../apps/web/public/licenses/dexie.txt), [уведомление](../apps/web/public/licenses/dexie-notice.txt) | Взаимодействие с IndexedDB, локальный дневник |

Для каждого нового файла фиксировать автора, источник, разрешённые способы использования, атрибуцию и проверку перед публикацией.

## Stage 02

[Спортсмен Carbon](../apps/web/public/carbon.webp) и [диски Tempo](../apps/web/public/tempo.webp) созданы для Enix Fit встроенным ImageGen 12.12.2026 по текстовым запросам без референсов или фотографий пользователей. В проект включены WebP. Изображения служат иллюстрациями вариантов, не инструкциями по технике. Перед внешней публикацией проверить условия сервиса и права на коммерческое использование. Реальные фотографии пользователей отсутствуют.

Знак из трёх штрихов и циферблат Pulse созданы в коде проекта. Скриншоты в docs/review получены из локального интерфейса с демонстрационными данными. Проверка товарного знака пока не проводилась.

Stage 03 использует тот же Carbon на экране входа и в пустом дневнике. Четыре [PNG для PWA](../apps/web/public/icons/) получены из [знака Enix Fit](../apps/web/app/icon.svg). Размеры, фон и версия maskable описаны в [реестре PWA](PWA.md). Снимки в docs/qa/stage03 сделаны в Chromium с тестовыми данными.

### Запрос Carbon

> Use case: photorealistic-natural. Full bleed landscape 2:1, an original luxury sports editorial photograph for a workout dashboard, no typography, no text, no watermark. A single athletic adult man in a sleeveless dark training shirt, bent forward in concentration, chin down, about to start a heavy set, chalk on hands. Tight three-quarter side profile looking down to the LEFT. Camera level with shoulders. Strong muscular shoulder, arms and face, close-up with short hair, perspiration on skin, hard light tracing the shoulder. Keep head and arms visible in the right half of frame, face around 68 percent from left, isolated against a totally black industrial gym background with very soft out-of-focus equipment. Left third nearly solid black for future overlay. High contrast pure black and white silver gelatin photo, sharp fine detail, dramatic premium performance campaign. No brands, no letters, no borders, no interface, no color.

### Запрос Tempo

> Use case: stylized-concept. A luxury sports design magazine still life, 3:2 landscape crop, close-up of three matte graphite black heavy round weightlifting bumper plates on a short polished chrome barbell sleeve seen at an oblique angle against a solid vibrant vermilion red-orange studio background. Strong diagonal composition with the three enormous graphic concentric circles filling the frame, silver cylindrical metal end receding towards the upper right, sharply defined cast shadows falling to lower left. Finely textured rubber, sculptural, crisp hard sunlight and striking graphic proportions. Big bold forms that will read clearly at small size. No people, no text, NO writing on plates, no lettering, no logo, no labels, no border, no UI.

## Stage 04 · Библиотека

Четырнадцать [программных схем движений](EXERCISE_MEDIA.md) и их миниатюры созданы в репозитории Enix Fit. [Реестр схем](../assets/exercises/registry.json) содержит идентификаторы и версии. Графика рисуется локально. Внешние фотографии, видео и модели отсутствуют. [Материалы о технике и мышечных группах](EXERCISE_SOURCES.md) использованы для проверки фактов. Инструкции, описания ошибок и переводы написаны для каталога. Ссылки на источники не дают прав на включение чужих медиафайлов. Материалы предназначены для локальной проверки. До публичного релиза остаются экспертиза техники и проверка прав.

**Дополнение R04 от 26.12.2026.** Позиции 09–14 в [таблице источников](EXERCISE_SOURCES.md) и [реестре](../assets/exercises/registry.json) включают шесть оригинальных двуязычных инструкций и шесть программных SVG-схем версии 1. Варианты тяги, верхний блок, перекладина, гриф и гантели построены локально. Для проверки техники использованы опубликованные тексты ACE и StrengthLog. Чужие иллюстрации и анимации в дистрибутив не входят. Сторонних медиалицензий и расходов не добавлено. Экспертная проверка и разрешение на публикацию остаются открытыми.

## Stage 11 · Фото прогресса

В снимках B01 используются только [тестовые цветовые полосы](../tests/fixtures/pixels.ts) из числового массива RGB. Изображения людей и внешние материалы для проверки не нужны. Снимки тестовой матрицы и инструменты хранения не входят в публичные ресурсы приложения.

В локальном сайте Stage 16 повторно используется существующая иллюстрация Carbon в шапке и метаданных предпросмотра. Правила проверки перед публикацией остаются прежними. Новые внешние иллюстрации и шрифты не добавлялись.
