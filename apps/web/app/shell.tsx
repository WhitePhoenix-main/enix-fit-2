import {
  ChartNoAxesCombined,
  House,
  Dumbbell,
  Layers3,
  UserRound,
  Moon,
  Sun,
  ChevronDown,
  X,
  ArrowUpRight,
  Check,
} from "lucide-react";
import { Dialog } from "radix-ui";
import { useState, type ReactNode } from "react";
import { copy } from "@enix/i18n";
import { Button } from "@enix/ui";
import {
  concepts,
  exercises,
  navigate,
  restart,
  update,
  useDemo,
  type Concept,
} from "./demo";

function Brand() {
  return (
    <button className="brand" onClick={() => navigate("home")}>
      <svg width="35" height="32" viewBox="0 0 35 32" aria-hidden="true">
        <path
          fill="currentColor"
          d="M10 2h25l-4.8 7H5.2zm-1 10.5h20l-4.8 7h-20zm-3.8 10.5h25l-4.8 7h-25z"
        />
      </svg>
      <span>
        ENIX <em>FIT</em>
      </span>
    </button>
  );
}
export function Toolbar() {
  const { concept, theme, lang, unit } = useDemo();
  const t = copy[lang];
  return (
    <header className="toolbar">
      <Brand />
      <div className="choices" aria-label={t.choose} role="group">
        <strong>{t.demo}</strong>
        {Object.entries(concepts).map(([id, label]) => (
          <button
            key={id}
            aria-pressed={concept === id}
            onClick={() => update({ concept: id as Concept })}
          >
            {label}
          </button>
        ))}
      </div>
      <label className="choose">
        {t.demo} · {concepts[concept][0]}
        <ChevronDown size={14} />
        <select
          aria-label={t.choose}
          value={concept}
          onChange={(e) => update({ concept: e.target.value as Concept })}
        >
          {Object.entries(concepts).map(([id, label]) => (
            <option key={id} value={id}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div className="prefs">
        <button
          data-locale
          aria-label={(lang === "ru" ? "EN" : "RU") + " · " + t.language}
          onClick={() => update({ lang: lang === "ru" ? "en" : "ru" })}
        >
          {lang === "ru" ? "EN" : "RU"}
        </button>
        <button
          data-unit
          aria-label={t.units + " · " + t[unit]}
          onClick={() => update({ unit: unit === "kg" ? "lb" : "kg" })}
        >
          {t[unit]}
        </button>
        <button
          data-theme-toggle
          aria-label={t.theme}
          onClick={() => update({ theme: theme === "dark" ? "light" : "dark" })}
        >
          {theme === "dark" ? <Sun size={19} /> : <Moon size={18} />}
        </button>
      </div>
    </header>
  );
}

export function Sheet({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const { lang, concept, theme } = useDemo();
  return (
    <Dialog.Root
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="cover" />
        <Dialog.Content
          className="sheet"
          data-concept={concept}
          data-theme={theme}
          lang={lang}
          aria-describedby={undefined}
        >
          <div className="row">
            <Dialog.Title>{title}</Dialog.Title>
            <Dialog.Close className="icon" aria-label={copy[lang].close}>
              <X size={20} />
            </Dialog.Close>
          </div>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
const tabs = [
  ["home", House],
  ["workout", Dumbbell],
  ["plans", Layers3],
  ["progress", ChartNoAxesCombined],
  ["profile", UserRound],
] as const;
export function Navigation() {
  const { lang, screen, finished } = useDemo();
  const t = copy[lang];
  const [dialog, setDialog] = useState<"profile" | "plans" | null>(null);
  return (
    <>
      <nav className="nav" aria-label="Enix Fit">
        <Brand />
        {tabs.map(([id, Icon]) => (
          <button
            key={id}
            data-nav={id}
            aria-current={id === screen ? "page" : undefined}
            onClick={() => {
              if (id === "profile" || id === "plans") setDialog(id);
              else navigate(id);
            }}
          >
            <Icon size={21} />
            <span>{t[id]}</span>
            {id === "workout" && !finished && <i />}
          </button>
        ))}
        <div className="identity">
          <b>{t.alex[0]}</b>
          <span>
            {t.alex}
            <small>{t.sample}</small>
          </span>
        </div>
      </nav>
      {dialog && (
        <Sheet title={t[dialog]} close={() => setDialog(null)}>
          {dialog === "profile" ? (
            <>
              <h3>
                {t.alex} · {t.demo}
              </h3>
              <p>{t.summary}</p>
              <Button
                onClick={() => {
                  restart();
                  setDialog(null);
                }}
              >
                {t.reset}
              </Button>
            </>
          ) : (
            <>
              <h3>
                {t.split} · {t.upper}
              </h3>
              {exercises.map((x) => (
                <div className="row" key={x.id}>
                  <span>{t[x.id]}</span>
                  <b>
                    {x.count} × {x.reps}
                  </b>
                </div>
              ))}
              <Button
                onClick={() => {
                  navigate("workout");
                  setDialog(null);
                }}
              >
                {finished ? t.ended : t.resume} <ArrowUpRight size={18} />
              </Button>
            </>
          )}
        </Sheet>
      )}
    </>
  );
}

export function WeekStrip() {
  const { lang } = useDemo();
  const t = copy[lang];
  return (
    <div className="weekdays">
      {t.weekdays.map((name, i) => {
        const done = i === 0 || i === 2;
        return (
          <div key={name} className={done ? "checked" : i === 5 ? "now" : ""}>
            <span>{name}</span>
            <b>
              {done ? (
                <>
                  <span className="sr-only">{t.done + " " + (7 + i)}</span>
                  <Check size={17} strokeWidth={3} />
                </>
              ) : (
                7 + i
              )}
            </b>
          </div>
        );
      })}
    </div>
  );
}
