export const guides = {
  ru: {
    help: [
      {
        title: "Как начать тренировку с программой или без неё?",
        body: "Для свободного занятия откройте «Тренировки» → «Начать тренировку» → «Добавить упражнение». Для занятия по плану откройте свою программу в разделе «Программы» и нажмите «Начать тренировку» в блоке «Следующая тренировка». В обоих случаях откройте строку подхода, внесите результат и нажмите «Выполнено». Чтобы завершить занятие, отметьте хотя бы один подход и нажмите «Завершить».",
      },
      {
        title: "Где исправить или повторить прошлую тренировку?",
        body: "Откройте «Тренировки» → «История тренировок». Выберите дату в календаре, откройте занятие и нажмите «Исправить» или «Повторить». Если другая тренировка ещё идёт, сначала завершите её. История показывает до 50 последних завершённых занятий. Дата соответствует часовому поясу на момент старта.",
      },
      {
        title: "Как подготовить дневник для работы без сети?",
        body: "На личном устройстве войдите в аккаунт по сети. Откройте «Профиль» → «Настроить офлайн-доступ», дважды введите отдельную фразу из 15–128 символов и нажмите «Подготовить устройство». Проверьте срок «Без сети до». Доступ действует до 24 часов с момента входа. Чтобы продлить его, снова войдите по сети. Потеря фразы или очистка браузера может лишить вас неотправленных записей.",
      },
      {
        title: "Что делать, если версии тренировки различаются?",
        body: "Подключитесь к сети и откройте «Сравнить версии». Сверьте подходы и заметки перед выбором. Сохранение вашей версии заменит всю запись на сервере. Выбор серверной версии удалит ожидающие правки этой тренировки. Если сервер отклонил старт из-за изменения плана или целей, проверьте, доступно ли «Сохранить как свободную». Так вы сохраните результат без сдвига расписания.",
      },
      {
        title: "Как проверить и отменить предложение Enix Engine?",
        body: "В программе у следующей тренировки откройте «Enix Engine». Для расчёта по сети выберите «Адаптивный», упражнение и стратегию, затем нажмите «Рассчитать». Сверьте цель и исходные подходы. После принятия можно выбрать «Начать с изменениями» или «Начать по исходному плану». До старта кнопка «Отменить принятие» снимает одобрение, даже если доступ к стратегии Pro приостановлен.",
      },
      {
        title: "Как записать замер и исправить значение за тот же день?",
        body: "При подключении к сети откройте «Прогресс» → «Замеры». Выберите показатель, нажмите «Добавить замер», проверьте дату и единицу, затем сохраните значение. Для одного показателя доступна одна запись в день. Чтобы её исправить, в истории замеров нажмите значок редактирования рядом с датой.",
      },
      {
        title: "Как проверить CSV перед импортом?",
        body: "Откройте «Профиль» → «Мои данные» → «Выбрать CSV». Нужен файл UTF-8 до 1 МиБ в формате Enix Fit, Liftosaur или FitNotes для iOS. Проверьте единицы и часовой пояс, разрешите отправку на сервер и нажмите «Проверить файл». Сопоставьте упражнения и выберите «Проверить заново». Сверьте вес одной гантели и общий вес. После подтверждения «Добавить тренировки» перенесёт только готовые занятия, пропустив дубли и записи с ошибками.",
      },
      {
        title: "Как скачать архив и найти полную историю?",
        body: "Синхронизируйте записи со всех устройств. Откройте «Профиль» → «Мои данные» → «Получить архив», введите пароль аккаунта и нажмите «Скачать ZIP». В training.json находится история с сервера. В workouts.csv входят только выполненные обычные подходы. Архив содержит и личные фотографии. Ограничение до сжатия — 128 МиБ.",
      },
      {
        title: "Как закрыть другу доступ к программе?",
        body: "Откройте «Профиль» → «Друзья и обмен». В разделе «Обмен программами» найдите версию, которой поделились. Сверьте псевдоним и номер связи. Нажмите «Закрыть доступ» и подтвердите выбор. Если друг уже сохранил отдельную копию, она останется у него.",
      },
      {
        title: "Как ограничить доступ тренера или завершить работу?",
        body: "Откройте «Профиль» → «Тренер и клиенты» → «Я клиент». У нужного тренера нажмите «Открыть» → «Изменить права». Здесь можно скрыть результаты и обсуждение. Даже при скрытых результатах тренер видит будущие цели назначения без дат, пока связь активна и вы не опубликовали свою версию. Чтобы закрыть доступ полностью, выберите «Завершить работу». Ваши программы и история останутся у вас.",
      },
      {
        title: "Как удалить тестовый аккаунт или отменить удаление?",
        body: "В локальной среде разработки откройте «Профиль» → «Мои данные» → «Удалить аккаунт». Введите пароль, отметьте подтверждение и нажмите «Запланировать удаление». Сеансы завершатся сразу. На отмену есть семь суток. До указанного срока на экране входа введите почту и пароль, выберите «Отменить удаление» и войдите заново. Прежние связи и разрешения восстановятся.",
      },
    ],
    privacy: [
      {
        title: "Записи на локальном сервере",
        body: "Для входа и работы дневника сервер хранит адрес почты, хеш пароля, настройки профиля и состояние доступа. В аккаунте сохраняются отправленные тренировки, заметки, программы, решения по рекомендациям, замеры и сведения о связях. Для проверки сеанса приложение использует файлы cookie. Сайт запоминает тему в хранилище вкладки.",
      },
      {
        title: "Копия в браузере",
        body: "При настройке офлайн-доступа браузер сохраняет зашифрованную копию дневника, каталога, программ и ожидающих изменений. Локальная фраза не передаётся серверу. После выхода копия остаётся заблокированной. На другом устройстве без сети доступ к прежней копии возможен до 24 часов после входа.",
      },
      {
        title: "Файлы и фотографии",
        body: "При проверке импорта сервер получает содержимое CSV. Для фото браузер отправляет дату, размеры и обработанные пиксели без имени файла и исходных метаданных. Видимое на изображении сохраняется. Личный ZIP содержит данные и фотографии без шифрования. Скачанные файлы остаются на устройстве.",
      },
      {
        title: "Друзья и тренер",
        body: "Друг видит псевдоним, открытое вами имя и переданные ему версии программ. Тренер видит цели своих назначений. По вашему разрешению ему доступны даты занятий, число подходов и повторений, а также обсуждения. При повторном открытии доступа могут снова появиться прошлые записи. Друзьям и тренеру недоступны ваши личные замеры и фото.",
      },
      {
        title: "После запроса на удаление",
        body: "Сервер приостанавливает доступ к аккаунту. Через семь суток срок отмены истекает и начинается необратимая очистка. Фотографии удаляются отдельным процессом. Время завершения зависит от работы сервера и хранилища. Самостоятельные копии программ у получателей и ранее скачанные архивы сохраняются.",
      },
      {
        title: "Что предстоит определить",
        body: "Требования России и Европейской экономической зоны ещё предстоит проверить независимо. Для публичной версии остаётся определить оператора, канал для обращений, условия обработки данных, места и сроки хранения, порядок работы с резервными копиями и запросами пользователей.",
      },
    ],
    terms: [
      {
        title: "Локальное тестирование",
        body: "Эта сборка предназначена для проверки функций Enix Fit. Используйте только вымышленные профили, записи, изображения и файлы. Для обмена и тренерских сценариев используйте тестовые аккаунты.",
      },
      {
        title: "Расчёты и решения",
        body: "Enix Engine рассчитывает варианты целей по заданным правилам и доступным записям. Перед принятием проверьте исходные подходы, вес и единицы. Расчёт относится к конкретной тренировке. Вы можете оставить исходный план.",
      },
      {
        title: "Совместная работа",
        body: "Перед выдачей доступа сверяйте получателя и номер связи. Друг может сохранить независимую копию программы. В тренерском режиме клиент отдельно подтверждает каждое назначение и каждую предложенную правку.",
      },
      {
        title: "Проверка тарифов",
        body: "Free, Pro и Trainer обозначают тестовые наборы функций. В разделе «Профиль» → «Подписка» можно сверить доступ. Оплата и автоматические списания отключены. При переходе на Free сохраняются программы и история. Для редактирования расширенной программы может понадобиться упростить её настройки.",
      },
      {
        title: "Условия публичного запуска",
        body: "Сторона договора, возрастные ограничения, порядок поддержки, коммерческие условия и правила прекращения обслуживания ещё не определены. Этот проект описывает только локальную проверку.",
      },
    ],
  },
  en: {
    help: [
      {
        title: "How do I start a workout with or without a program?",
        body: "For an unplanned session, go to Workouts → Start workout → Add exercise. To follow a plan, open your program under Programs and select Start workout under Next workout. In either case, open a set, enter your result and select Done. Mark at least one set as complete before selecting Finish.",
      },
      {
        title: "Where can I edit or repeat a past workout?",
        body: "Go to Workouts → Workout history. Pick a date on the calendar, open a session and select Edit or Repeat. Finish any workout in progress first. The list shows up to 50 recent completed workouts. Each date uses the time zone recorded at the start of that session.",
      },
      {
        title: "How do I prepare my log for offline use?",
        body: "Sign in online on a personal device. Go to Profile → Set up offline access, enter a separate passphrase of 15–128 characters twice and select Prepare device. Check the time shown under “Offline access until”. You have up to 24 hours from sign-in. Sign in online again to renew access. Losing the passphrase or clearing browser data can make unsent entries unrecoverable.",
      },
      {
        title: "What if the workout versions differ?",
        body: "Reconnect and select Compare versions. Check the sets and notes before choosing. Save my version replaces the entire server record. Keep server version discards pending edits for this workout. If a change to the plan or targets prevented the workout from starting on the server, look for Save as a free workout. That keeps the results without advancing the schedule.",
      },
      {
        title: "How do I review or withdraw an Enix Engine suggestion?",
        body: "Open Enix Engine under the next workout in your program. While online, select Adaptive, choose an exercise and strategy, then select Evaluate. Check the target against the source sets. Once you accept, you can choose Start with changes or Start with original plan. Before starting, select Withdraw approval to cancel your decision, even if access to the Pro strategy is on hold.",
      },
      {
        title: "How do I record a measurement or correct one for the same day?",
        body: "While online, go to Progress → Body. Choose a metric, select Add measurement, check the date and unit, then save the value. Each metric allows one entry per day. To correct an entry, use the edit icon next to its date in the measurement history.",
      },
      {
        title: "How do I check a CSV before importing it?",
        body: "Go to Profile → My data → Choose CSV. Select a UTF-8 file up to 1 MiB in Enix Fit, Liftosaur or FitNotes for iOS format. Check the units and time zone, allow the upload and select Check file. Match exercises and select Check again. Verify whether each weight is per dumbbell or a combined total. Confirm and select Add workouts. Only ready sessions are added. Duplicates and sessions with errors are skipped.",
      },
      {
        title: "How do I download an archive and find my full history?",
        body: "Sync all devices first. Go to Profile → My data → Get archive, enter your account password and select Download ZIP. The training.json file contains your history on the server. The workouts.csv file includes only completed regular sets. The archive also contains personal photos. The size limit is 128 MiB before compression.",
      },
      {
        title: "How do I revoke a friend’s access to a program?",
        body: "Go to Profile → Friends and sharing. Under Shared programs, find the version you shared and check the alias and connection number. Select Revoke access and confirm. If your friend already saved a separate copy, they keep it.",
      },
      {
        title: "How do I limit a coach’s access or end coaching?",
        body: "Go to Profile → Coaching → I’m a client. Find your coach and select Open → Change permissions. You can hide results and discussions here. Even when results are private, your coach can see upcoming targets without dates while you’re connected and until you publish your own version. Select End coaching to close access completely. You keep your programs and training history.",
      },
      {
        title: "How do I delete a test account or cancel deletion?",
        body: "In the local development environment, go to Profile → My data → Delete account. Enter your password, check the confirmation box and select Schedule deletion. All sessions end immediately. You have seven days to cancel. Before the deadline, enter your email and password on the sign-in screen, choose Cancel deletion and sign in again. This restores previous connections and permissions.",
      },
    ],
    privacy: [
      {
        title: "Records on the local server",
        body: "For sign-in and the workout log, the server stores an email address, a password hash, profile settings and access status. The account holds submitted workouts, notes, programs, suggestion decisions, measurements and connection details. The app uses cookies to verify the session. The site remembers your theme in the browser tab’s session storage.",
      },
      {
        title: "Browser storage",
        body: "When you set up offline access, the browser saves an encrypted copy of your log, library, programs and pending changes. The browser does not send the passphrase to the server. Signing out locks the copy. Another device that stays offline may retain access to its last copy for up to 24 hours after sign-in.",
      },
      {
        title: "Files and photos",
        body: "The server receives the CSV contents when you check an import. For a photo, the browser sends the date, dimensions and processed pixels without the original file name or metadata. Visible details remain in the image. Your personal ZIP contains unencrypted records and photos. Downloaded files remain on your device.",
      },
      {
        title: "Friends and coaches",
        body: "A friend sees your alias, any name you choose to show and the program versions you share with them. A coach sees targets from their assignments. With your permission, they can see workout dates, set and rep counts, and discussions. Restoring access may reveal previous entries again. Friends and coaches cannot view your personal measurements or photos.",
      },
      {
        title: "After a deletion request",
        body: "The server suspends access to the account. After seven days the cancellation window closes and permanent removal begins. Photos are removed separately. Completion time depends on the server and storage system. Recipients keep independent program copies, and previously downloaded archives remain available on the device.",
      },
      {
        title: "Open questions",
        body: "An independent review of requirements in Russia and the European Economic Area is pending. The service operator, contact channel, data processing terms, storage locations and retention periods, backup procedures and handling of user requests for a public version remain open.",
      },
    ],
    terms: [
      {
        title: "Local testing",
        body: "This build is for testing Enix Fit features. Use only fictional profiles, records, images and files. Use test accounts for sharing and coaching scenarios.",
      },
      {
        title: "Calculations and decisions",
        body: "Enix Engine uses defined rules and available records to suggest targets. Check the source sets, weight and units before accepting. A suggestion applies to one workout. You can keep the original plan.",
      },
      {
        title: "Working with others",
        body: "Check the recipient and connection number before granting access. A friend can save a separate program copy. In coaching, the client confirms each assignment and each proposed change separately.",
      },
      {
        title: "Testing plan access",
        body: "Free, Pro and Trainer are test feature sets. Check access under Profile → Subscription. Payments and automatic charges are disabled. Programs and history remain available after a switch to Free. Saving edits to an advanced program may require simplifying its settings.",
      },
      {
        title: "Public launch terms",
        body: "The contracting party, age requirements, support process, commercial terms and conditions for ending service are still open. This draft covers local testing only.",
      },
    ],
  },
} as const;
