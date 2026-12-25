import { useEffect, useState, useContext, useRef } from "react";
import { useGymSelection } from "../engine/GymTrip";
import { LocalContext, useDeviceState } from "../offline/useDevice";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowLeft,
  Building2,
  ChevronRight,
  Dumbbell,
  LockKeyhole,
  NotebookPen,
  Plus,
  Search,
} from "lucide-react";
import {
  AccountError,
  addExercise,
  getLibrary,
  saveGym,
  saveNote,
  type Gym,
  type Library,
  type Profile,
} from "@enix/api-client";
import { libraryText } from "@enix/i18n";
import { Button, Notice, Panel, Sheet } from "@enix/ui";
import { CreateExercise, GymEditor, GymList, options } from "./Editors";
import { Details, labels } from "./Details";
import { Motion } from "./Motion";
import { hasDiagram } from "./media";
import { empty, matches, type Filters } from "./search";
import "./library.css";

type Modal =
  | { view: "detail"; id: string }
  | { view: "create" }
  | { view: "gyms" }
  | { view: "gym"; gym?: Gym };
type Props = {
  profile: Profile;
  offline: boolean;
  recheck: () => void;
  gymFor?: string | null;
};
const expired = (err: unknown) =>
  err instanceof AccountError && [401, 403, 409].includes(err.status);

export function LibraryScreen({ profile, offline, recheck, gymFor }: Props) {
  const selectGym = useGymSelection();
  const opened = useRef(false);
  const returnLink = useRef<HTMLAnchorElement>(null);
  const { id: userId, locale, theme, unit } = profile;
  const t = libraryText[locale];
  const client = useQueryClient();
  const key = ["library", userId] as const;
  const device = useContext(LocalContext);
  const cached = useDeviceState(device);
  const {
    data: live,
    error,
    refetch,
  } = useQuery({
    enabled: !offline || !cached,
    queryKey: key,
    queryFn: ({ signal }) => getLibrary(userId, signal),
    retry: false,
    networkMode: "always",
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const data = live ?? cached?.data.library;
  useEffect(() => {
    if (live) device?.setLibrary(live);
  }, [device, live]);
  const [filters, setFilters] = useState<Filters>(empty);
  const [modal, open] = useState<Modal | null>(null);
  useEffect(() => {
    if (!gymFor || !live || opened.current || offline) return;
    opened.current = true;
    open(live.gyms.length ? { view: "gyms" } : { view: "gym" });
  }, [live, gymFor, offline]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [status, setStatus] = useState("");
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  useEffect(() => {
    if (expired(error)) recheck();
  }, [error, recheck]);
  function show(next: Modal | null) {
    setMessage("");
    setStatus("");
    open(next);
  }
  function filter(change: Partial<Filters>) {
    setStatus("");
    setFilters({ ...filters, ...change });
  }
  async function write<T>(
    request: () => Promise<T>,
    update: (old: Library, value: T) => Library,
    after?: (value: T) => void,
  ) {
    if (busy || offline) return;
    setMessage("");
    setBusy(true);
    try {
      const result = await request();
      // Only update the mounted account cache. Navigating away releases it.
      client.setQueryData<Library>(key, (old) =>
        old ? update(old, result) : undefined,
      );
      after?.(result);
    } catch (e) {
      if (expired(e)) {
        setMessage(
          e instanceof AccountError && e.status === 409 ? t.conflict : t.failed,
        );
        recheck();
        return;
      }
      const code = e instanceof AccountError ? e.status : 0;
      setMessage(code === 400 ? t.invalid : code === 429 ? t.busy : t.failed);
    } finally {
      setBusy(false);
    }
  }
  const items = data ? matches(data.exercises, data.gyms, filters) : [];
  const item =
    modal?.view === "detail"
      ? data?.exercises.find((e) => e.id === modal.id)
      : undefined;
  const note = data?.notes.find((n) => n.exerciseId === item?.id);
  const feedback = offline ? (
    <Notice kind="offline">{t.offline}</Notice>
  ) : message ? (
    <Notice kind="error">{message}</Notice>
  ) : null;
  const editor = { t, busy, blocked: busy || offline, feedback };
  const active = Object.values(filters).some(Boolean);
  const title =
    modal?.view === "gyms"
      ? t.gyms
      : modal?.view === "gym"
        ? (modal.gym?.name ?? t.newGym)
        : modal?.view === "create"
          ? t.create
          : (item?.[locale].name ?? "");
  return (
    <div className="library">
      <a
        ref={returnLink}
        href={gymFor ? "#plans/" + gymFor + "/engine" : "#workout"}
        className="lib-back"
        data-return-engine={gymFor ? "" : undefined}
      >
        <ArrowLeft size={17} />
        {gymFor ? t.backToEngine : t.back}
      </a>
      <div className="lib-head">
        <h1 tabIndex={-1}>{t.title}</h1>
        {data && (
          <div className="lib-actions">
            <Button variant="outline" onClick={() => show({ view: "gyms" })}>
              <Building2 size={18} />
              {t.gyms}
            </Button>
            <Button onClick={() => show({ view: "create" })}>
              <Plus size={19} />
              {t.create}
            </Button>
          </div>
        )}
      </div>
      {!data ? (
        error ? (
          <Panel className="lib-empty">
            <Notice kind="error">{t.error}</Notice>
            <Button onClick={() => void refetch()}>{t.retry}</Button>
          </Panel>
        ) : (
          <Notice kind="loading">{t.loading}</Notice>
        )
      ) : (
        <>
          <div className="lib-filters">
            <label className="lib-search">
              <Search size={20} />
              <input
                aria-label={t.search}
                type="search"
                autoComplete="off"
                maxLength={100}
                placeholder={t.find}
                value={filters.query}
                onChange={(e) => filter({ query: e.target.value })}
              />
            </label>
            <select
              aria-label={t.muscle}
              value={filters.muscle}
              onChange={(e) => filter({ muscle: e.target.value })}
            >
              <option value="">{t.anyMuscle}</option>
              {options(t.muscles)}
            </select>
            <select
              aria-label={t.equipment}
              value={filters.equipment}
              onChange={(e) => filter({ equipment: e.target.value })}
            >
              <option value="">{t.anyEquipment}</option>
              {options(t.equipmentNames)}
            </select>
            {data.gyms.length > 0 && (
              <select
                aria-label={t.gym}
                value={filters.gym}
                onChange={(e) => filter({ gym: e.target.value })}
              >
                <option value="">{t.anyGym}</option>
                {data.gyms.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.name}
                  </option>
                ))}
              </select>
            )}
          </div>
          <div className="lib-summary">
            <span aria-live="polite">
              {t.matches} · {items.length}
            </span>
            {active && (
              <button
                type="button"
                className="lib-reset"
                onClick={() => filter(empty)}
              >
                {t.reset}
              </button>
            )}
            <button
              type="button"
              className="mine-toggle"
              aria-pressed={filters.mine}
              onClick={() => filter({ mine: !filters.mine })}
            >
              <LockKeyhole size={15} />
              {t.mine}
            </button>
          </div>
          {status && (
            <p role="status" className="lib-success">
              {status}
            </p>
          )}
          {!items.length ? (
            <Panel className="lib-empty">
              <Search size={30} />
              <h2>{t.noMatches}</h2>
              <p>{t.suggest}</p>
            </Panel>
          ) : (
            <ul className="exercise-list">
              {items.map((e) => (
                <li key={e.id}>
                  <button
                    type="button"
                    className="exercise-row"
                    onClick={() => show({ view: "detail", id: e.id })}
                  >
                    <span className="lib-thumb" aria-hidden="true">
                      {hasDiagram(e) ? (
                        <Motion compact media={e.media} locale={locale} />
                      ) : (
                        <Dumbbell size={27} />
                      )}
                    </span>
                    <span className="lib-desc">
                      <b>{e[locale].name}</b>
                      <small>
                        {labels(e.primary, t.muscles)} ·{" "}
                        {labels(e.equipment, t.equipmentNames)}
                      </small>
                    </span>
                    <span className="lib-icon">
                      {data.notes.some((n) => n.exerciseId === e.id) && (
                        <NotebookPen size={15} aria-label={t.note} />
                      )}
                      {e.custom && (
                        <LockKeyhole size={15} aria-label={t.personal} />
                      )}
                      <ChevronRight size={18} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {modal && (
            <Sheet
              title={title}
              locale={locale}
              theme={theme}
              label={t.close}
              onClose={() => show(null)}
              wide={!!item}
              busy={busy}
            >
              {item && (
                <Details
                  key={item.id}
                  item={item}
                  exercises={data.exercises}
                  initialNote={note?.text ?? ""}
                  draft={drafts[item.id] ?? note?.text ?? ""}
                  setDraft={(value) =>
                    setDrafts((old) => ({ ...old, [item.id]: value }))
                  }
                  locale={locale}
                  change={(id) => show({ view: "detail", id })}
                  busy={busy}
                  blocked={editor.blocked}
                  feedback={feedback}
                  save={(text) =>
                    void write(
                      () => saveNote(userId, item.id, text),
                      (old, value) => ({
                        ...old,
                        notes: [
                          ...old.notes.filter((n) => n.exerciseId !== item.id),
                          ...(value.text ? [value] : []),
                        ],
                      }),
                      (value) =>
                        setDrafts((old) => ({ ...old, [item.id]: value.text })),
                    )
                  }
                />
              )}
              {modal.view === "create" && (
                <CreateExercise
                  {...editor}
                  save={(value) =>
                    void write(
                      () => addExercise(userId, value),
                      (old, e) => ({
                        ...old,
                        exercises: [e, ...old.exercises],
                      }),
                      () => {
                        setFilters({ ...empty, mine: true });
                        show(null);
                        setStatus(t.newEntry);
                      },
                    )
                  }
                />
              )}
              {modal.view === "gyms" && (
                <GymList
                  t={t}
                  gyms={data.gyms}
                  onEdit={(gym) => show({ view: "gym", gym })}
                />
              )}
              {modal.view === "gym" && (
                <GymEditor
                  {...editor}
                  unit={unit}
                  gym={modal.gym}
                  save={(value) =>
                    void write(
                      () => saveGym(userId, modal.gym?.id, value),
                      (old, g) => ({
                        ...old,
                        gyms: [g, ...old.gyms.filter((x) => x.id !== g.id)],
                      }),
                      (g) => {
                        setFilters({ ...empty, gym: g.id });
                        show(null);
                        setStatus(t.gymSaved);
                        if (gymFor) {
                          selectGym?.(g.id);
                          requestAnimationFrame(() =>
                            returnLink.current?.focus(),
                          );
                        }
                      },
                    )
                  }
                />
              )}
            </Sheet>
          )}
        </>
      )}
    </div>
  );
}
