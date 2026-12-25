import type { ProgressPeriod } from "@enix/api-client";
import { analyticsText, type Locale } from "@enix/i18n";
import { elapsed, number } from "./selectors";

type Props = { period: ProgressPeriod; lang: Locale };

export function headline(period: ProgressPeriod, lang: Locale) {
  const { sessions, from, to } = period;
  const length = 1 + (Date.parse(to) - Date.parse(from)) / 86400000;
  const t = analyticsText[lang],
    plural = new Intl.PluralRules(lang);
  const form = (n: number, labels: typeof t.daysCase) => {
    const key = plural.select(n);
    return key === "one" || key === "few" ? labels[key] : labels.other;
  };
  return [
    number(sessions, lang),
    form(sessions, t.sessionsCase),
    t.within,
    length,
    form(length, t.daysCase),
  ].join(" ");
}

export function PeriodResult({ period, lang }: Props) {
  const t = analyticsText[lang];
  const known = period.workouts.filter((row) => !row.durationUnknown).length;
  return (
    <section className="period-result" data-report-result aria-live="polite">
      <h2>{headline(period, lang)}</h2>
      <dl>
        <div>
          <dt>{t.withoutPauses}</dt>
          <dd>
            <span data-report-time>
              {known ? elapsed(period.durationMs, lang) : "—"}
            </span>
            {known < period.sessions && (
              <small>
                {t.timed(number(known, lang), number(period.sessions, lang))}
              </small>
            )}
          </dd>
        </div>
        <div>
          <dt>{t.working}</dt>
          <dd data-report-work>
            {period.sessions ? number(period.workSets, lang) : "—"}
          </dd>
        </div>
      </dl>
    </section>
  );
}
