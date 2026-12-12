import { useState, useContext } from "react";
import { LocalContext, useDeviceState } from "../offline/useDevice";
import { useQuery } from "@tanstack/react-query";
import { getLibrary, type Exercise, type Profile } from "@enix/api-client";
import { libraryText } from "@enix/i18n";
import { Button, Field, Notice } from "@enix/ui";
import { Dumbbell, Plus } from "lucide-react";
import { empty, matches } from "../library/search";
import { labels } from "../library/Details";
import { hasDiagram } from "../library/media";
import { Motion } from "../library/Motion";

export function Picker({
  profile,
  choose,
}: {
  profile: Profile;
  choose: (item: Exercise) => void;
}) {
  const { id, locale } = profile;
  const t = libraryText[locale];
  const [query, search] = useState("");
  const cached = useDeviceState(useContext(LocalContext));
  const {
    data = cached?.data.library,
    error,
    refetch,
  } = useQuery({
    enabled: !cached,
    queryKey: ["library", id],
    queryFn: ({ signal }) => getLibrary(id, signal),
    gcTime: 0,
    retry: false,
    networkMode: "always",
  });
  if (!data)
    return error ? (
      <Notice kind="error">
        {t.error}
        <Button onClick={() => void refetch()}>{t.retry}</Button>
      </Notice>
    ) : (
      <Notice kind="loading">{t.loading}</Notice>
    );
  const list = matches(data.exercises, data.gyms, { ...empty, query });
  return (
    <div className="work-sheet">
      <Field
        label={t.search}
        type="search"
        value={query}
        onChange={(e) => search(e.target.value)}
        placeholder={t.find}
        maxLength={100}
      />
      {list.length === 0 && <Notice kind="empty">{t.noMatches}</Notice>}
      <div className="picker-list">
        {list.map((e) => (
          <button
            type="button"
            className="exercise-row"
            key={e.id}
            onClick={() => choose(e)}
          >
            <span aria-hidden="true" className="lib-thumb">
              {hasDiagram(e) ? (
                <Motion compact media={e.media} locale={locale} />
              ) : (
                <Dumbbell size={22} />
              )}
            </span>
            <span className="lib-desc">
              <b>{e[locale].name}</b>
              <small>{labels([e.load], t.loads)}</small>
            </span>
            <Plus size={18} />
          </button>
        ))}
      </div>
    </div>
  );
}
