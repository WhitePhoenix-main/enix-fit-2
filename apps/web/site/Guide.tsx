"use client";
import { useState } from "react";
import type { Locale } from "@enix/i18n";
import { Plus, Search } from "lucide-react";
type Lines = readonly { title: string; body: string }[];
export function Articles({ items }: { items: Lines }) {
  return (
    <div className="guide-items">
      {items.map(({ title, body }) => (
        <details key={title}>
          <summary>
            {title}
            <Plus size={22} />
          </summary>
          <p>{body}</p>
        </details>
      ))}
    </div>
  );
}
export function SearchGuide({ lang, items }: { lang: Locale; items: Lines }) {
  const [query, update] = useState("");
  const ru = lang === "ru";
  const clean = (s: string) => s.toLowerCase().replaceAll("ё", "е").trim();
  const list = items.filter((item) =>
    clean(item.title + " " + item.body).includes(clean(query)),
  );
  const label = ru ? "Поиск по справке" : "Search the help center";
  return (
    <>
      <label className="guide-search">
        <Search size={21} />
        <input
          aria-label={label}
          type="search"
          maxLength={100}
          value={query}
          onChange={(e) => update(e.target.value)}
          placeholder={label}
        />
      </label>
      <div role="status">
        {!list.length && (
          <p data-no-results>
            {ru
              ? "Ничего не найдено. Попробуйте другое слово."
              : "No results. Try a different word."}{" "}
            <button type="button" onClick={() => update("")}>
              {ru ? "Показать все" : "Show all"}
            </button>
          </p>
        )}
      </div>
      <Articles items={list} />
    </>
  );
}
