"use client";

import { useEffect } from "react";
import { copy } from "@enix/i18n";
import { Button, Notice } from "@enix/ui";
import { initialize, update, useDemo } from "../../demo";
import { Toolbar, Navigation } from "../../shell";
import { Home, Progress } from "../../overview";
import { Workout } from "../../workout";
import "../../review.css";

export default function Page() {
  const {
    concept,
    theme,
    screen,
    state,
    lang,
    ready,
    unit,
    freeze,
    paused,
    finished,
  } = useDemo();
  const t = copy[lang];
  useEffect(() => {
    initialize(new URLSearchParams(location.search));
  }, []);
  useEffect(() => {
    if (!ready) return;
    document.documentElement.lang = lang;
    const url = new URL(location.href);
    for (const [key, value] of Object.entries({
      concept,
      theme,
      screen,
      lang,
      unit,
      state,
    }))
      url.searchParams.set(key, value);
    history.replaceState(null, "", url);
  }, [concept, theme, screen, state, lang, unit, ready]);
  useEffect(() => {
    if (freeze || paused || finished || !ready || screen !== "workout") return;
    const start = Date.now();
    let last = 0;
    const timer = setInterval(() => {
      const now = Math.floor((Date.now() - start) / 1000);
      const diff = now - last;
      last = now;
      update((d) => ({
        elapsed: d.elapsed + diff,
        rest: Math.max(0, d.rest - diff),
      }));
    }, 1000);
    return () => clearInterval(timer);
  }, [screen, ready, freeze, paused, finished]);
  return (
    <div
      data-concept={concept}
      data-theme={theme}
      lang={lang}
      data-screen={screen}
      data-state={state}
      data-ready={ready}
      className="review"
    >
      <div className="frame">
        <Toolbar />
        <Navigation />
        <main className="workspace">
          {state === "offline" && <Notice kind="offline">{t.offline}</Notice>}
          {state !== "normal" && state !== "offline" ? (
            <>
              <h1>{t[screen]}</h1>
              <Notice kind={state}>
                {t[state]}
                {state !== "loading" && (
                  <Button
                    data-retry
                    onClick={() => update({ state: "normal" })}
                  >
                    {t.retry}
                  </Button>
                )}
              </Notice>
            </>
          ) : screen === "home" ? (
            <Home />
          ) : screen === "workout" ? (
            <Workout />
          ) : (
            <Progress />
          )}
        </main>
      </div>
    </div>
  );
}
