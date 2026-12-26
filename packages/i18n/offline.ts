const ru = {
  title: "Тренировки без сети",
  intro:
    "На личном устройстве можно вести дневник и открыть его снова без интернета.",
  enable: "Настроить офлайн-доступ",
  about:
    "Сохраним на устройстве зашифрованные копии журнала и каталога. Доступ действует до 24 часов после входа в аккаунт.",
  caution:
    "Используйте отдельную фразу от 15 символов. При потере фразы или очистке браузера записи без синхронизации пропадут.",
  phrase: "Локальная парольная фраза",
  repeat: "Повторите фразу",
  mismatch: "Фразы не совпадают.",
  create: "Подготовить устройство",
  busy: "Подождите…",
  unavailable:
    "Не удалось подготовить локальный журнал. Проверьте сеть и свободное место, закройте другие вкладки приложения и повторите попытку.",
  expired:
    "Срок офлайн-доступа истёк. Войдите в аккаунт заново с подключением к сети.",
  incorrect: "Не удалось открыть журнал. Проверьте парольную фразу.",
  locked: "Для открытия журнала нужен повторный вход.",
  unlockTitle: "Открыть дневник",
  unlockHint:
    "Введите парольную фразу этого устройства. Она хранится только у вас.",
  unlock: "Разблокировать",
  skip: "Продолжить только по сети",
  ready: "Устройство готово",
  until: "Без сети до",
  lock: "Заблокировать",
  remove: "Отключить на устройстве",
  removeWarning:
    "Локальная копия дневника будет удалена. Записи на сервере сохранятся.",
  unsent:
    "Записи, которые ещё не отправлены на сервер, будут удалены без возможности восстановления.",
  confirm: "Удалить локальную копию",
  back: "Вернуться",
  pending: "На устройстве",
  queued: "В очереди",
  notSaved: "Не сохранено",
  notConfirmed: "Нет подтверждения",
  saving: "Сохраняем…",
  offline: "Нет сети",
  cached: "Локальная копия",
  readOnly:
    "Настройки профиля и каталог можно изменить при подключении к сети.",
  synced: "Синхронизировано",
  sending: "Синхронизация…",
  retry: "Повторить отправку",
  waiting: "Нет ответа сервера",
  storage: "Не удалось обновить локальную копию. Проверьте свободное место.",
  conflict: "Версии тренировки различаются",
  invalid: "Сервер отклонил изменение",
  compare: "Сравнить версии",
  local: "На устройстве",
  remote: "На сервере",
  gone: "Тренировка отменена или недоступна.",
  chooseLocal: "Сохранить мою версию",
  chooseRemote: "Оставить серверную версию",
  adjustmentRejected:
    "Принятые цели устарели. Сервер не принял старт этой тренировки.",
  planRejected:
    "Программа или расписание изменились. Сервер не принял старт этой тренировки.",
  chooseFree: "Сохранить как свободную",
  dropWorkout: "Удалить тренировку с устройства",
  freeWarning:
    "Все записанные подходы, заметки и время сохранятся. Тренировка больше не будет связана с программой и не сдвинет её расписание.",
  replaceRemote:
    "Тренировка на сервере будет целиком заменена вашей версией. Если запись снова изменилась, потребуется повторная проверка.",
  replaceLocal:
    "Все ожидающие правки этой тренировки на устройстве будут удалены.",
  apply: "Подтвердить выбор",
  paused: "На паузе",
  completed: "Завершена",
  active: "Идёт тренировка",
  noEntries: "Упражнений пока нет.",
};
const en: typeof ru = {
  title: "Offline workouts",
  intro:
    "Use a personal device to log workouts and reopen the journal without a connection.",
  enable: "Set up offline access",
  about:
    "This device will keep encrypted copies of your log and library. Access lasts up to 24 hours after sign-in.",
  caution:
    "Choose a separate passphrase of at least 15 characters. Losing the phrase or clearing browser data will erase unsynced changes.",
  phrase: "Local passphrase",
  repeat: "Repeat passphrase",
  mismatch: "Passphrases do not match.",
  create: "Prepare device",
  busy: "Please wait…",
  unavailable:
    "Could not prepare the local journal. Check your connection and free space, close other app tabs and try again.",
  expired:
    "Offline access has expired. Sign in again with an internet connection.",
  incorrect: "Could not open the journal. Check your passphrase.",
  locked: "Sign in again to open this journal.",
  unlockTitle: "Open your journal",
  unlockHint: "Enter the passphrase for this device. Only you know it.",
  unlock: "Unlock",
  skip: "Continue online only",
  ready: "Device ready",
  until: "Offline access until",
  lock: "Lock journal",
  remove: "Disable on this device",
  removeWarning:
    "This will erase the local journal. Your data on the server will be kept.",
  unsent: "Changes that have not reached the server will be permanently lost.",
  confirm: "Delete local copy",
  back: "Go back",
  pending: "On this device",
  queued: "Queued",
  notSaved: "Not saved",
  notConfirmed: "Save unconfirmed",
  saving: "Saving…",
  offline: "Offline",
  cached: "Local copy",
  readOnly: "Connect to edit your profile and library.",
  synced: "Synced",
  sending: "Syncing…",
  retry: "Retry sync",
  waiting: "No response from server",
  storage: "Could not update the local copy. Check available storage.",
  conflict: "Workout versions differ",
  invalid: "The server rejected this change",
  compare: "Compare versions",
  local: "On this device",
  remote: "On server",
  gone: "Workout cancelled or unavailable.",
  chooseLocal: "Save my version",
  chooseRemote: "Keep server version",
  adjustmentRejected:
    "Accepted targets are out of date. The server could not start this workout.",
  planRejected:
    "The program or its schedule changed. The server could not start this workout.",
  chooseFree: "Save as a free workout",
  dropWorkout: "Delete workout from this device",
  freeWarning:
    "All recorded sets, notes and times will be kept. The workout will be unlinked from the program and will not advance its schedule.",
  replaceRemote:
    "Your version will replace the entire workout on the server. Further changes will require another review.",
  replaceLocal:
    "All pending changes to this workout on this device will be removed.",
  apply: "Confirm choice",
  paused: "Paused",
  completed: "Completed",
  active: "In progress",
  noEntries: "No exercises yet.",
};
export const offlineText = { ru, en };
