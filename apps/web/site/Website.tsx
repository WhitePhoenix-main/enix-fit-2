import {
  ArrowRight,
  ArrowDown,
  CalendarDays,
  ChartNoAxesCombined,
  Check,
  ClipboardList,
  Dumbbell,
  WifiOff,
  Users,
} from "lucide-react";
import { billingText, type Locale } from "@enix/i18n";
import { Entry } from "./Frame";
import { Trial } from "./Trial";
import { Articles, SearchGuide } from "./Guide";
import { pathFor, siteMap, type SitePage } from "./routes";
import { guides } from "./guides";

const copy = {
  ru: {
    main: ["Каждый подход", "на счету."],
    intro:
      "Составляйте программу, отмечайте вес и повторения между подходами. Сравнивайте результат с прошлой тренировкой.",
    try: "Попробовать",
    tryTitle: "Запишите три подхода",
    tryBody:
      "Меняйте вес и число повторений. После каждого подхода дневник прибавит его объём к общему результату.",
    trial: "Пример тренировки",
    inside: "Как устроен дневник",
    more: "Все возможности",
    next: "Начните с дневника",
    local:
      "Локальная версия. Для регистрации используйте только тестовые данные.",
    features: [
      [
        "До тренировки",
        "Соберите программу из своих упражнений или каталога. Закрепите занятия за днями недели или проходите их по очереди.",
      ],
      [
        "Между подходами",
        "Сверьтесь с прошлым результатом. Запишите новый вес, повторения и запас сил. На время отдыха включите таймер.",
      ],
      [
        "После зала",
        "Посмотрите объём, рекорды и динамику по упражнениям. Из отчёта можно перейти к конкретной записи и исправить ошибку.",
      ],
      [
        "В зале без связи",
        "Подготовьте личное устройство заранее. Отдельная парольная фраза открывает записи в течение 24 часов с последнего входа. Спорные изменения после подключения вы выбираете сами.",
      ],
      [
        "Следующая цель",
        "Enix Engine показывает, на каких подходах основано предложение. Вы можете принять его, изменить вес или отказаться. В Free входят три стратегии, в Pro и Trainer доступны все семь.",
      ],
      [
        "Вместе с другими",
        "Поделитесь версией программы с другом или подключитесь к тренеру по приглашению. Замеры и фотографии остаются закрытыми.",
      ],
    ],
    terms: "Условия использования",
    privacy: "Как мы обрабатываем данные",
    draft:
      "Рабочие проекты для локального тестирования. До запуска в России и Европейской экономической зоне предстоит правовая проверка.",
    pricing:
      "При регистрации доступен Free. Pro и Trainer можно проверить только на локальном стенде. Цены не установлены, оплата отключена.",
    plus: "Дополнительно к",
    basic: "Включено",
    work: "Как работает кабинет",
    coachHeading: "План на двоих. Решение за клиентом.",
    coachBody:
      "Кабинет доступен для локального тестирования на тарифе Trainer. Клиенту достаточно Free.",
    steps: [
      [
        "Приглашение",
        "Передайте одноразовый код клиенту и подтвердите заявку. Согласуйте, какие результаты занятий по назначенной программе будут доступны.",
      ],
      [
        "Назначение",
        "Отправьте программу на рассмотрение. После принятия у клиента появится собственная копия с расписанием.",
      ],
      [
        "Обратная связь",
        "Обсудите выполненные подходы в комментариях. Предложите правку будущей тренировки. Клиент подтверждает каждое изменение отдельно.",
      ],
      [
        "Завершение работы",
        "Любая сторона может прекратить связь. История и принятые программы останутся у клиента.",
      ],
    ],
    example: "Пример правки",
    movement: "Жим штанги лёжа",
    scheduled: "По плану",
    proposed: "Предложено",
    kg: "кг",
    pending: "Ожидает решения клиента",
    protected:
      "Изменится только будущая тренировка. Начатые и завершённые занятия сохранят прежние цели.",
  },
  en: {
    main: ["Every set", "counts."],
    intro:
      "Build a program, log weights and reps between sets, and see how today compares with your last workout.",
    try: "Try it here",
    tryTitle: "Log three sets",
    tryBody:
      "Change the weight or the number of reps. Every time you log a set, its volume is added to your total.",
    trial: "Sample workout",
    inside: "Inside the log",
    more: "All features",
    next: "Start your log",
    local: "Local preview. Create an account with test data only.",
    features: [
      [
        "Before training",
        "Build a program from your own exercises or the library. Assign workouts to specific days or go through them in order.",
      ],
      [
        "Between sets",
        "Check your previous result. Record your weight, reps and reps in reserve, then start a rest timer.",
      ],
      [
        "After training",
        "Review volume, records and trends by exercise. Jump straight from a report to the original entry if something needs fixing.",
      ],
      [
        "Offline at the gym",
        "Prepare your personal device in advance. Use a separate passphrase for up to 24 hours after signing in. When you reconnect, you decide how to resolve conflicting edits.",
      ],
      [
        "Your next target",
        "Enix Engine shows the sets behind each suggestion. Accept the change, edit the weight or decline. Free includes three strategies. Pro and Trainer include all seven.",
      ],
      [
        "With others",
        "Share a program version with a friend or accept an invitation from a coach. Your measurements and photos stay private.",
      ],
    ],
    terms: "Terms of use",
    privacy: "How we handle data",
    draft:
      "Drafts for local testing. Legal review is still required before launch in Russia and the European Economic Area.",
    pricing:
      "New accounts start on Free. Pro and Trainer are available for local testing only. Prices are undecided and payments are disabled.",
    plus: "In addition to",
    basic: "Included",
    work: "Explore coaching",
    coachHeading: "A shared plan. The client decides.",
    coachBody:
      "The coaching workspace is available for local testing on Trainer. Clients can participate on Free.",
    steps: [
      [
        "Invite",
        "Send your client a single-use code and confirm their request. Agree on access to results from the assigned program.",
      ],
      [
        "Assign",
        "Share a program for review. Once accepted, the client gets an independent copy with a schedule.",
      ],
      [
        "Discuss",
        "Comment on completed sets and suggest edits to a future workout. The client approves each change individually.",
      ],
      [
        "End access",
        "Either person can end the connection. The client keeps their history and accepted programs.",
      ],
    ],
    example: "Sample edit",
    movement: "Barbell bench press",
    scheduled: "Planned",
    proposed: "Proposed",
    kg: "kg",
    pending: "Awaiting client approval",
    protected:
      "Only an upcoming workout can change. Active and completed sessions retain their original targets.",
  },
} as const;
const icons = [
  CalendarDays,
  Dumbbell,
  ChartNoAxesCombined,
  WifiOff,
  ClipboardList,
  Users,
];
type Input = { lang: Locale; page: SitePage };
export function Website({ lang, page }: Input) {
  const t = copy[lang],
    b = billingText[lang],
    g = guides[lang],
    nav = siteMap[lang];
  const home = page === "home";
  const link = (to: SitePage, label: string) => (
    <a className="site-next" href={pathFor(lang, to)}>
      {label}
      <ArrowRight size={19} />
    </a>
  );
  const features = (
    <div className="feature-grid">
      {t.features.slice(0, home ? 3 : 6).map(([title, body], i) => {
        const Icon = icons[i]!;
        return (
          <article key={title}>
            <Icon size={28} strokeWidth={1.75} />
            {home ? <h3>{title}</h3> : <h2>{title}</h2>}
            <p>{body}</p>
          </article>
        );
      })}
    </div>
  );
  const trial = (
    <section id="try" className="split wrap">
      <div>
        <p className="eyebrow">{t.trial}</p>
        <h2>{t.tryTitle}</h2>
        <p className="explain">{t.tryBody}</p>
        <Entry action="demo" />
      </div>
      <Trial lang={lang} />
    </section>
  );
  return (
    <>
      {home ? (
        <section className="site-hero">
          <div className="wrap">
            <p className="eyebrow">{nav.home[1]}</p>
            <h1>
              {t.main[0]} <em>{t.main[1]}</em>
            </h1>
            <p className="hero-intro">{t.intro}</p>
            <div className="hero-actions">
              <Entry action="register" />
              <a className="btn outlined" href="#try">
                {t.try}
                <ArrowDown size={18} />
              </a>
            </div>
          </div>
        </section>
      ) : (
        <div className="wrap page-intro">
          <p className="eyebrow">
            {page === "help" ? "Enix Fit" : nav[page][0]}
          </p>
          <h1>{page === "trainers" ? t.coachHeading : nav[page][1]}</h1>
          {page !== "help" && (
            <p className="explain">
              {page === "legal"
                ? t.draft
                : page === "pricing"
                  ? t.pricing
                  : page === "trainers"
                    ? t.coachBody
                    : nav[page][2]}
            </p>
          )}
        </div>
      )}
      {home && trial}
      {(home || page === "features") && (
        <section className="wrap site-features">
          {home && <h2>{t.inside}</h2>}
          {features}
          {home ? link("features", t.more) : link("pricing", b.heading)}
        </section>
      )}
      {page === "features" && trial}
      {page === "pricing" && (
        <div className="wrap">
          <div className="plan-group">
            {(
              [
                ["Free", b.basic, b.rows.slice(0, 6)],
                ["Pro", b.pro, b.rows.slice(6, 10)],
                ["Trainer", b.trainer, b.rows.slice(10)],
              ] as const
            ).map(([name, description, items], i) => (
              <section className="plan panel" key={name}>
                <h2>{name}</h2>
                <p>{description}</p>
                <strong>
                  {i === 0 ? t.basic : t.plus + (i === 1 ? " Free" : " Pro")}
                </strong>
                <ul>
                  {items.map((item) => (
                    <li key={item}>
                      <Check size={18} />
                      {item}
                    </li>
                  ))}
                </ul>
                {i === 2 && link("trainers", t.work)}
              </section>
            ))}
          </div>
          <p className="plan-note">{b.details}</p>
        </div>
      )}
      {page === "trainers" && (
        <section className="wrap split coaching">
          <ol>
            {t.steps.map(([title, body], i) => (
              <li key={title}>
                <span>0{i + 1}</span>
                <div>
                  <h2>{title}</h2>
                  <p>{body}</p>
                </div>
              </li>
            ))}
          </ol>
          <div className="coach-sample panel">
            <p className="eyebrow">{t.example}</p>
            <h2>{t.movement}</h2>
            <dl>
              {[t.scheduled, t.proposed].map((label, i) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>
                    {i === 0
                      ? 60
                      : (62.5).toLocaleString(
                          lang === "ru" ? "ru-RU" : "en-US",
                        )}{" "}
                    {t.kg} × 8
                  </dd>
                </div>
              ))}
            </dl>
            <strong>{t.pending}</strong>
            <p>{t.protected}</p>
            {link("pricing", b.heading)}
          </div>
        </section>
      )}
      {page === "help" && (
        <section className="wrap site-guide">
          <SearchGuide items={g.help} lang={lang} />
        </section>
      )}
      {page === "legal" && (
        <div className="wrap site-guide">
          <section id="privacy">
            <h2>{t.privacy}</h2>
            <Articles items={g.privacy} />
          </section>
          <section id="terms">
            <h2>{t.terms}</h2>
            <Articles items={g.terms} />
          </section>
        </div>
      )}
      {page !== "legal" && (
        <aside className="site-end wrap">
          <div>
            <h2>{t.next}</h2>
            <p>{t.local}</p>
          </div>
          <Entry action="register" />
        </aside>
      )}
    </>
  );
}
