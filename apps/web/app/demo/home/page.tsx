"use client";

import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCheck,
  ChevronRight,
  Pause,
  Play,
} from "lucide-react";
import { Button, Sheet } from "@enix/ui";
import { engineText, workoutText } from "@enix/i18n";
import { Controls, type Section } from "./Controls";
import { DashboardPanels } from "./Panels";
import { initial, options, sample, type Entry, type Options } from "./sample";
import "./home.css";

type View = Exclude<Section, "home"> | "choice" | "active" | number;
type Status = "planned" | "active" | "paused" | "finished";

export default function HomeVariants() {
  const [settings, setSettings] = useState<Options>(initial);
  const [ready, setReady] = useState(false);
  const [view, open] = useState<View | null>(null);
  const [day, selectDay] = useState(12);
  const [decision, decide] = useState<"keep" | "accept" | null>(null);
  const [phase, setPhase] = useState<Status>("planned");
  const [sets, setSets] = useState([false, false]);
  const { lang, theme, variant } = settings;
  const active = phase === "active" || phase === "paused";
  const finished = phase === "finished";
  const accepted = decision === "accept";
  const data = sample(settings, accepted);
  const {
    t,
    labels,
    first,
    previous,
    last,
    offer,
    today,
    plan,
    target,
    date,
    mass,
  } = data;
  const e = engineText[lang],
    w = workoutText[lang];
  const history = finished ? [today, last, previous] : [last, previous];
  const entry = history.find((row) => row.day === view);
  const count = sets.filter(Boolean).length;
  useEffect(() => {
    setSettings(options(new URLSearchParams(location.search)));
    setReady(true);
  }, []);
  useEffect(() => {
    if (!ready) return;
    document.documentElement.lang = lang;
    window.history.replaceState(
      null,
      "",
      location.pathname + "?" + new URLSearchParams(settings),
    );
  }, [lang, ready, settings]);

  function change(patch: Partial<Options>) {
    if (patch.variant) selectDay(12);
    setSettings((current) => ({ ...current, ...patch }));
  }
  function navigate(section: Section) {
    if (section === "home") {
      selectDay(12);
      window.scrollTo(0, 0);
    } else open(section);
  }
  function reset() {
    decide(null);
    setPhase("planned");
    setSets([false, false]);
    selectDay(12);
    open(null);
  }
  function start() {
    if (finished) return open(12);
    if (!active) setPhase("active");
    selectDay(12);
    open("active");
  }
  const title = entry
    ? entry.day === 12
      ? entry.title + " · " + t.completed
      : entry.title
    : view === "choice"
      ? e.title
      : view === "active"
        ? t.lift
        : view && typeof view === "string"
          ? t[view]
          : t.home;
  const choose = (answer: "accept" | "keep") => {
    decide(answer);
    selectDay(12);
    open(null);
  };
  const facts = (row: Entry) => (
    <div className="hc-detail">
      <small>
        {row.split} · {date(row.day)}
      </small>
      <strong>{row.load}</strong>
      <p>
        {t.total} · {mass(row.volume)}
      </p>
    </div>
  );
  return (
    <div
      data-concept="carbon"
      data-theme={theme}
      data-home-variant={variant}
      data-ready={ready}
      lang={lang}
      className="hc"
    >
      <div className="hc-frame">
        <Controls {...{ settings, data, change, navigate, active }} />
        <main>
          <DashboardPanels
            {...{
              settings,
              data,
              day,
              selectDay,
              history,
              active,
              finished,
              accepted,
            }}
            paused={phase === "paused"}
            marks={count}
            decided={decision !== null}
            onHistory={(row) => open(row.day)}
            onChoice={() => open("choice")}
            onStart={start}
            onPlan={() => open("plans")}
          />
        </main>
      </div>
      {view !== null && (
        <Sheet
          title={title}
          locale={lang}
          theme={theme}
          label={t.close}
          onClose={() => open(null)}
        >
          <div className="hc-dialog">
            {view === "choice" && (
              <>
                <div className="hc-detail">
                  <small>
                    {labels.dayA} · {t.lift}
                  </small>
                  <strong>{offer.load}</strong>
                  <p>
                    {e.original} · {plan}
                  </p>
                </div>
                <p>
                  {labels.chooseHint} {labels.gym}
                </p>
                <dl>
                  {[first, previous].map((row) => (
                    <div key={row.day} data-source>
                      <dt>{date(row.day)}</dt>
                      <dd>{row.load}</dd>
                    </div>
                  ))}
                </dl>
                <small>{t.sample} · ENIX-PROG-02</small>
                <p>{e.scope}</p>
                <Button data-accept onClick={() => choose("accept")}>
                  {e.accept}
                </Button>
                <Button
                  data-keep
                  variant="outline"
                  onClick={() => choose("keep")}
                >
                  {e.reject}
                </Button>
              </>
            )}
            {view === "active" && (
              <>
                <div className="hc-title">
                  <strong>
                    {phase === "paused" ? w.paused : w.active} ·{" "}
                    <span data-set-count>{count} / 2</span>
                  </strong>
                  <Button
                    data-pause
                    variant="outline"
                    onClick={() =>
                      setPhase(phase === "paused" ? "active" : "paused")
                    }
                  >
                    {phase === "paused" ? (
                      <Play size={16} />
                    ) : (
                      <Pause size={16} />
                    )}
                    {phase === "paused" ? w.resume : w.pause}
                  </Button>
                </div>
                <p>
                  {accepted ? labels.increase : labels.plan} · {target}
                </p>
                {sets.map((done, index) => (
                  <div className="hc-set" key={index}>
                    <span>{index + 1}</span>
                    <div>
                      <small>
                        {w.previous} · {mass(previous.kg)} × {previous.reps}
                      </small>
                      <strong data-current-set>
                        {mass(today.kg)} × {today.reps}
                      </strong>
                    </div>
                    <Button
                      data-mark
                      variant={
                        done || index !== sets.indexOf(false)
                          ? "outline"
                          : "primary"
                      }
                      disabled={phase === "paused"}
                      aria-pressed={done}
                      aria-label={
                        (done ? w.undo : w.complete) + " " + (index + 1)
                      }
                      onClick={() =>
                        setSets((rows) =>
                          rows.map((mark, i) => (index === i ? !mark : mark)),
                        )
                      }
                    >
                      {done ? <CheckCheck size={21} /> : <Check size={21} />}
                    </Button>
                  </div>
                ))}
                <small>{t.summary}</small>
                {count === 2 && (
                  <Button
                    data-finish
                    disabled={phase === "paused"}
                    onClick={() => {
                      setPhase("finished");
                      open(12);
                    }}
                  >
                    {w.finish}
                  </Button>
                )}
              </>
            )}
            {view === "profile" && (
              <>
                <strong>
                  {t.alex} · {t.sample}
                </strong>
                <p>{t.summary}</p>
                <Button data-reset onClick={reset}>
                  {t.reset}
                </Button>
              </>
            )}
            {view === "plans" && (
              <>
                <strong>{t.split}</strong>
                <dl>
                  <div>
                    <dt>{t.lift}</dt>
                    <dd>{plan}</dd>
                  </div>
                  <div>
                    <dt>{labels.squat}</dt>
                    <dd>{last.load}</dd>
                  </div>
                </dl>
                {accepted && (
                  <p>
                    {labels.increase} · {today.load}
                  </p>
                )}
              </>
            )}
            {(view === "workout" || view === "progress") && (
              <>
                <div className="hc-detail">
                  <small>
                    {t.weekOf} · {t.total}
                  </small>
                  <strong>
                    {mass(
                      history.reduce((total, row) => total + row.volume, 0),
                    )}
                  </strong>
                </div>
                {history.map((row) => (
                  <button
                    key={row.day}
                    className="hc-entry"
                    onClick={() => open(row.day)}
                  >
                    {date(row.day)} · {row.title}
                    <ChevronRight size={17} />
                  </button>
                ))}
              </>
            )}
            {(view === "workout" || view === "plans") && !finished && (
              <Button onClick={start}>
                {active ? w.resume : w.start} <ArrowRight size={17} />
              </Button>
            )}
            {entry && (
              <>
                {facts(entry)}
                <ol>
                  {Array.from({ length: entry.count }, (_, i) => (
                    <li className="hc-entry" key={i}>
                      {w.set} {i + 1}
                      <strong>
                        {mass(entry.kg)} × {entry.reps}
                      </strong>
                    </li>
                  ))}
                </ol>
                <small>{t.summary}</small>
                {view === 12 && (
                  <Button data-reset onClick={reset}>
                    {t.again}
                  </Button>
                )}
              </>
            )}
          </div>
        </Sheet>
      )}
    </div>
  );
}
