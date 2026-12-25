import {
  ChartNoAxesCombined,
  ChevronDown,
  Dumbbell,
  House,
  Layers3,
  Moon,
  Sun,
  UserRound,
} from "lucide-react";
import { Wordmark } from "@enix/ui";
import { accountText, scheduleText, workoutText } from "@enix/i18n";
import type { Options, Sample, Variant } from "./sample";

const sections = [
  ["home", House],
  ["workout", Dumbbell],
  ["plans", Layers3],
  ["progress", ChartNoAxesCombined],
  ["profile", UserRound],
] as const;
export type Section = (typeof sections)[number][0];

export function Controls({
  settings,
  data,
  change,
  navigate,
  active,
}: {
  settings: Options;
  data: Sample;
  change: (options: Partial<Options>) => void;
  navigate: (section: Section) => void;
  active: boolean;
}) {
  const { lang, theme, unit, variant } = settings;
  const { t, labels } = data;
  const variants = [
    ["a", accountText[lang].today],
    ["b", scheduleText[lang].week],
    ["c", labels.next],
  ] as const;
  const otherLang = lang === "ru" ? "EN" : "RU";
  const weightUnit = workoutText[lang][unit];
  const brand = (
    <span className="wordmark">
      <Wordmark />
    </span>
  );
  return (
    <>
      <header>
        {brand}
        <label className="hc-picker">
          {t.demo} · {variant.toUpperCase()} <ChevronDown size={15} />
          <select
            data-home-picker
            aria-label={
              t.demo + " · " + variant.toUpperCase() + " · " + t.design
            }
            value={variant}
            onChange={(event) =>
              change({ variant: event.target.value as Variant })
            }
          >
            {variants.map(([v, title]) => (
              <option key={v} value={v}>
                {v.toUpperCase()} · {title}
              </option>
            ))}
          </select>
        </label>
        <div className="hc-options" role="group" aria-label={t.design}>
          <strong>{t.demo}</strong>
          {variants.map(([v, title]) => (
            <button
              type="button"
              data-variant={v}
              key={v}
              aria-pressed={variant === v}
              onClick={() => change({ variant: v })}
            >
              {v.toUpperCase()} · {title}
            </button>
          ))}
        </div>
        <div className="hc-prefs">
          <button
            data-locale
            aria-label={otherLang + " · " + t.language}
            onClick={() => change({ lang: lang === "ru" ? "en" : "ru" })}
          >
            {otherLang}
          </button>
          <button
            data-unit
            aria-label={weightUnit + " · " + t.units}
            onClick={() => change({ unit: unit === "kg" ? "lb" : "kg" })}
          >
            {weightUnit}
          </button>
          <button
            data-theme-toggle
            aria-label={t.theme}
            onClick={() =>
              change({ theme: theme === "dark" ? "light" : "dark" })
            }
          >
            {theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
          </button>
        </div>
      </header>
      <nav aria-label={accountText[lang].menu}>
        {brand}
        {sections.map(([key, Icon]) => (
          <button
            type="button"
            key={key}
            data-nav={key}
            onClick={() => navigate(key)}
            aria-current={key === "home" ? "page" : undefined}
          >
            <Icon size={21} />
            {t[key]}
            {key === "workout" && active && (
              <>
                <i aria-hidden />
                <span className="hc-reader">{t.active}</span>
              </>
            )}
          </button>
        ))}
        <div className="hc-person">
          <b>{t.alex[0]}</b>
          <span>
            {t.alex}
            <small>{t.sample}</small>
          </span>
        </div>
      </nav>
    </>
  );
}
