"use client";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { ArrowRight, ArrowUpRight, Menu, Moon, Sun, X } from "lucide-react";
import { Wordmark } from "@enix/ui";
import type { Locale } from "@enix/i18n";
import { pages, pathFor, siteMap, type SitePage } from "./routes";
const labels = {
  ru: {
    skip: "К содержанию",
    nav: "Разделы сайта",
    menu: "Меню",
    theme: "Переключить тему",
    login: "Войти",
    register: "Создать аккаунт",
    plan: "Создать свой план",
    demo: "Открыть демо",
    local: "Локальная версия. Используйте только тестовые данные.",
    footer: "Дополнительные ссылки",
  },
  en: {
    skip: "Skip to content",
    nav: "Site navigation",
    menu: "Menu",
    theme: "Switch theme",
    login: "Sign in",
    register: "Create account",
    plan: "Create my plan",
    demo: "Open demo",
    local: "Local preview. Use test data only.",
    footer: "More links",
  },
};
type Theme = "light" | "dark";
const Display = createContext<{ lang: Locale; theme: Theme }>({
  lang: "ru",
  theme: "dark",
});
export function Entry({
  action,
}: {
  action: "register" | "login" | "demo" | "plan";
}) {
  const { lang, theme } = useContext(Display);
  const display = "lang=" + lang + "&theme=" + theme;
  const destination = action === "plan" ? "plans/new" : action;
  const demo = action === "demo",
    login = action === "login";
  return (
    <a
      className={
        login ? "site-login" : "btn " + (demo ? "outlined" : "primary")
      }
      data-entry={action}
      href={
        demo
          ? "/demo?concept=carbon&" + display
          : "/?" + display + "#" + destination
      }
    >
      {labels[lang][action]}
      {demo ? <ArrowUpRight size={18} /> : <ArrowRight size={18} />}
    </a>
  );
}
export function Frame({
  lang,
  page,
  children,
}: {
  lang: Locale;
  page: SitePage;
  children: ReactNode;
}) {
  const t = labels[lang],
    other = lang === "ru" ? "en" : "ru";
  const [theme, setTheme] = useState<Theme>("dark"),
    [ready, setReady] = useState(false);
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    try {
      if (sessionStorage.getItem("enix-site-theme") === "light")
        setTheme("light");
    } catch {}
    setReady(true);
    function close(e: Event) {
      const el = menu.current;
      if (!el?.open) return;
      if (e instanceof KeyboardEvent) {
        if (e.key !== "Escape") return;
        el.querySelector("summary")?.focus();
      } else if (e.target instanceof Node && el.contains(e.target)) return;
      el.open = false;
    }
    document.addEventListener("keydown", close);
    document.addEventListener("focusin", close);
    document.addEventListener("click", close);
    return () => {
      document.removeEventListener("keydown", close);
      document.removeEventListener("focusin", close);
      document.removeEventListener("click", close);
    };
  }, []);
  function changeTheme() {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    try {
      sessionStorage.setItem("enix-site-theme", next);
    } catch {}
  }
  const links = pages.slice(1).map((p) => (
    <a
      key={p}
      href={pathFor(lang, p)}
      aria-current={page === p ? "page" : undefined}
    >
      {siteMap[lang][p][0]}
    </a>
  ));
  const mark = (
    <a
      className="wordmark"
      href={pathFor(lang, "home")}
      aria-label={"Enix Fit · " + siteMap[lang].home[0]}
    >
      <Wordmark />
    </a>
  );
  return (
    <Display.Provider value={{ lang, theme }}>
      <div
        data-site={page}
        className="site"
        lang={lang}
        data-concept="carbon"
        data-theme={theme}
      >
        <a className="site-skip" href="#content">
          {t.skip}
        </a>
        <header className="site-head">
          <div className="wrap">
            {mark}
            <nav className="site-wide" aria-label={t.nav}>
              {links.slice(0, 4)}
            </nav>
            <div className="site-actions">
              <a
                data-site-locale
                href={pathFor(other, page)}
                lang={other}
                hrefLang={other}
                aria-label={other === "en" ? "EN · English" : "RU · Русский"}
              >
                {other.toUpperCase()}
              </a>
              <button
                data-site-theme
                disabled={!ready}
                aria-label={t.theme}
                onClick={changeTheme}
              >
                {theme === "dark" ? <Sun size={20} /> : <Moon size={20} />}
              </button>
              <Entry action="login" />
              <details ref={menu} data-site-menu>
                <summary aria-label={t.menu}>
                  <Menu size={23} />
                  <X size={23} />
                </summary>
                <nav aria-label={t.nav}>
                  {links}
                  <Entry action="register" />
                </nav>
              </details>
            </div>
          </div>
        </header>
        <main id="content" tabIndex={-1}>
          {children}
        </main>
        <footer className="site-footer">
          <div className="wrap">
            {mark}
            <nav aria-label={t.footer}>{links}</nav>
            <p>{t.local}</p>
          </div>
        </footer>
      </div>
    </Display.Provider>
  );
}
