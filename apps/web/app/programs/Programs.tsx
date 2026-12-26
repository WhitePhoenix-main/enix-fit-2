import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CalendarDays,
  ChevronRight,
  Layers3,
  Plus,
  Repeat2,
  SlidersHorizontal,
} from "lucide-react";
import { Button, Notice, Panel } from "@enix/ui";
import {
  AccountError,
  isFeatureRequired,
  type AppliedTarget,
  type Library,
  changeProgram,
  type ProgramBook,
  type ProgramCommand,
  type ProgramPlan,
  type ProgramView,
} from "@enix/api-client";
import { programText, workoutText, libraryText, type Locale } from "@enix/i18n";
import type { AccountState } from "../account/session";
import type { Journal } from "../training/useJournal";
import {
  SessionEvidence,
  type SessionSource,
} from "../training/SessionEvidence";
import { Builder } from "./Builder";
import { needsPro } from "./tier";
import { PlanDetail } from "./PlanDetail";
import { Planner } from "../planner/Planner";
import { useProgramBook } from "./useProgramBook";
import { PrimaryProgram } from "./PrimaryProgram";
import { hasCoachEdits, planSnapshot } from "./schedule";
import {
  editCommand,
  plannedStart,
  template,
  type Template,
  exampleKeys,
  hasTemplate,
  examples,
  editablePreview,
} from "./model";
import "./programs.css";

type View =
  | { kind: "list" }
  | { kind: "detail"; id: string }
  | { kind: "planner"; original: ProgramView | null }
  | { kind: "edit"; original: ProgramView | null; initial: ProgramPlan };
type Failed = {
  body: ProgramCommand;
  kind: "invalid" | "failed" | "conflict" | "protectedSlot";
};
type Props = { state: AccountState; journal: Journal; date: string };
function ProgramCard({
  program,
  choose,
  locale,
}: {
  program: ProgramView;
  choose: () => void;
  locale: Locale;
}) {
  const { plan, next, version, slots } = program;
  const t = programText[locale];
  const Icon = plan.mode === "fixed" ? CalendarDays : Repeat2;
  const target = next && planSnapshot(program, next);
  const completed = slots.filter((s) => s.status === "done").length;
  return (
    <button
      type="button"
      className="book-card"
      data-open-program={program.id}
      onClick={choose}
    >
      <span className="book-metadata">
        <Icon size={16} />
        {plan.mode === "fixed" ? t.fixed : t.floating} · v{version}
        <b>
          {completed} / {slots.length}
        </b>
      </span>
      <strong>{plan.name}</strong>
      <span className="book-meter" aria-hidden="true">
        {slots.length <= 24 ? (
          slots.map((s) => (
            <i
              key={s.id}
              data-progress={next?.id === s.id ? "next" : s.status}
            />
          ))
        ) : (
          <i
            style={{ width: (100 * completed) / slots.length + "%" }}
            data-progress="done"
          />
        )}
      </span>
      <span className="book-call">
        {target ? (
          <span>
            <small>
              {next!.status === "started" ? t.started : t.next} ·{" "}
              {target.deload ? t.deload : t.week + " " + target.week}
            </small>
            {target.day.name}
          </span>
        ) : (
          t.complete
        )}
        <ChevronRight size={20} />
      </span>
    </button>
  );
}
function Book({
  state,
  book,
  library,
  pro,
  locale,
  date,
  open,
  create,
  generate,
  blocked,
}: {
  state: AccountState;
  book: ProgramBook;
  library: Library;
  pro: boolean;
  locale: Locale;
  date: string;
  open: (id: string) => void;
  create: (kind: Template) => void;
  generate: () => void;
  blocked: boolean;
}) {
  const t = programText[locale];
  const empty = !book.programs.length;
  const featured = empty && hasTemplate(library, "threeDays");
  const featuredEquipment = examples.threeDays.gear
    .map((key) => libraryText[locale].equipmentNames[key])
    .join(" · ");
  const actions = (
    <div className="book-actions">
      <Button
        disabled={blocked}
        data-new-program
        variant={featured ? "outline" : "primary"}
        onClick={() => create("blank")}
      >
        <Plus size={19} aria-hidden />
        {featured ? t.blank : t.new}
      </Button>
      {pro ? (
        <Button
          variant="outline"
          disabled={blocked}
          data-generate-program
          title={t.customize}
          onClick={generate}
        >
          <SlidersHorizontal size={17} aria-hidden />
          {t.generate}
        </Button>
      ) : (
        <a
          data-tier-generate
          className="btn outlined program-tier"
          href="#subscription"
        >
          {t.generate} · Pro
        </a>
      )}
    </div>
  );
  return (
    <>
      <div className="account-title book-head">
        <div>
          <p>{date}</p>
          <h1 tabIndex={-1}>{t.title}</h1>
        </div>
        {!empty && actions}
      </div>
      <PrimaryProgram state={state} book={book} />
      {empty ? (
        <Panel className="book-empty" data-featured={featured || undefined}>
          <svg viewBox="0 0 310 200" aria-hidden="true">
            {(featured ? [0, 1, 2] : [0, 1, 2, 3]).map((i) => (
              <g
                key={i}
                transform={
                  "translate(" +
                  i * (featured ? 86 : 68) +
                  " " +
                  (i % 2 === 0 ? 36 : 4) +
                  ") skewX(-11)"
                }
              >
                <rect
                  x={32}
                  y={0}
                  width={featured ? 75 : 60}
                  height={156}
                  rx={13}
                  fill="currentColor"
                  opacity={0.12 + i * 0.2}
                />
                <text
                  x={featured ? 69.5 : 62}
                  y="55"
                  fontSize="30"
                  textAnchor="middle"
                  fill={i < 2 ? "var(--accent)" : "var(--on-accent)"}
                >
                  {String.fromCharCode(i + 65)}
                </text>
                {[0, 1, 2].map((n) => (
                  <path
                    key={n}
                    d={"M 48 " + (96 + n * 12) + " h " + (n === 2 ? 18 : 28)}
                    stroke={i < 2 ? "var(--accent)" : "var(--on-accent)"}
                    strokeWidth={4}
                    strokeLinecap="round"
                  />
                ))}
              </g>
            ))}
          </svg>
          <div>
            <p className="kicker">{featured ? t.starter : t.blank}</p>
            <h2>{featured ? t.threeDays : t.empty}</h2>
            <p>{featured ? t.threeDaysLead : t.intro}</p>
            {featured && (
              <>
                <div className="book-gear">{featuredEquipment}</div>
                <Button
                  data-template="threeDays"
                  disabled={blocked}
                  onClick={() => create("threeDays")}
                >
                  {t.template}
                  <ArrowRight size={17} />
                </Button>
              </>
            )}
            {actions}
          </div>
        </Panel>
      ) : (
        <div className="book-grid">
          {book.programs.map((p) => (
            <ProgramCard
              key={p.id}
              locale={locale}
              program={p}
              choose={() => open(p.id)}
            />
          ))}
        </div>
      )}
      <section className="program-templates">
        <h2>
          <Layers3 size={21} />
          {t.ready}
        </h2>
        <p>{t.hint}</p>
        <div className="book-grid">
          {exampleKeys
            .filter((kind) => !featured || kind !== "threeDays")
            .map((kind) => {
              const { fixed, gear } = examples[kind];
              const available = hasTemplate(library, kind);
              const Icon = fixed ? CalendarDays : Repeat2;
              const equipment = libraryText[locale].equipmentNames;
              return (
                <button
                  key={kind}
                  type="button"
                  data-template={kind}
                  className="book-template"
                  disabled={blocked || !available}
                  onClick={() => create(kind)}
                >
                  <span className="book-metadata">
                    <Icon size={17} />
                    {fixed ? t.fixed : t.floating}
                    {kind === "threeDays" && <b>Free</b>}
                  </span>
                  <strong>{t[kind]}</strong>
                  <span>{t[`${kind}Lead`]}</span>
                  <span className="book-gear">
                    {gear.length
                      ? gear.map((key) => equipment[key]).join(" · ")
                      : equipment.none}
                  </span>
                  <span className="book-call">
                    {available ? t.template : t.missingTemplate}
                    {available && <ArrowRight size={17} />}
                  </span>
                </button>
              );
            })}
        </div>
      </section>
    </>
  );
}

export function Programs({ state, journal, date }: Props) {
  const {
    profile,
    storage: { local, device },
    offline,
    recheck,
    takeNewPlan,
  } = state;
  const { id: userId, locale } = profile!;
  const [denied, setDenied] = useState(false);
  const pro = profile!.entitlements?.pro === true;
  const t = programText[locale];
  const [view, setView] = useState<View>(() =>
    state.programId
      ? { kind: "detail", id: state.programId }
      : { kind: "list" },
  );
  const [evidence, openEvidence] = useState<SessionSource | null>(null);
  const [failure, setFailure] = useState<Failed | null>(null);
  const [message, setMessage] = useState<
    "saved" | "copied" | "moved" | "skipped" | null
  >(null);
  const [busy, wait] = useState(false);
  const lock = useRef(false);
  const client = useQueryClient();
  const { key, query, book, library } = useProgramBook(
    state,
    journal.data?.active?.plan?.reference.programId,
  );
  const selected =
    view.kind === "detail"
      ? book?.programs.find((p) => p.id === view.id)
      : null;
  const editor = view.kind === "edit" ? view : null;
  const unavailable = query.error || journal.error;
  const pending = !!(
    selected?.next &&
    journal.data?.history.some(
      (session) => session.plan?.reference.slotId === selected.next!.id,
    )
  );
  const offlineEdit = offline || !!local?.issue || !!local?.data.queue.length;
  // Keep the link intact through loading and retries. Consume it once the
  // same local draft as the normal "blank" action can actually be opened.
  useLayoutEffect(() => {
    if (
      book &&
      library &&
      journal.data &&
      !unavailable &&
      !offlineEdit &&
      !busy &&
      takeNewPlan?.()
    )
      go({
        kind: "edit",
        original: null,
        initial: template(profile!, library, "blank"),
      });
  }, [
    book,
    library,
    journal.data,
    unavailable,
    offlineEdit,
    busy,
    takeNewPlan,
    profile,
  ]);
  useEffect(() => {
    if (isFeatureRequired(query.error)) {
      setDenied(true);
      state.retry();
      return;
    }
    if (
      query.error instanceof AccountError &&
      [401, 403, 409].includes(query.error.status)
    )
      recheck();
  }, [query.error, recheck]);
  useEffect(() => {
    const heading = document.querySelector<HTMLElement>(".program-screen h1");
    heading?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [view, !!book, !!journal.data]);
  function go(next: View) {
    setDenied(false);
    openEvidence(null);
    setView(next);
    setFailure(null);
    setMessage(null);
  }
  const back = () => {
    if (state.programId) location.hash = "plans";
    else go({ kind: "list" });
  };
  async function execute(body: ProgramCommand) {
    if (lock.current || offlineEdit) return;
    lock.current = true;
    wait(true);
    setDenied(false);
    setMessage(null);
    setFailure(null);
    try {
      const saved = await changeProgram(userId, body);
      if (device) await device.setProgram(saved);
      else
        client.setQueryData<typeof query.data>(
          key,
          (prev) =>
            prev && {
              ...prev,
              book: {
                ...prev.book,
                programs: [
                  saved,
                  ...prev.book.programs.filter((p) => p.id !== saved.id),
                ],
              },
            },
        );
      setView({ kind: "detail", id: saved.id });
      setMessage(
        body.action === "publish"
          ? "saved"
          : body.action === "copy"
            ? "copied"
            : body.action === "move"
              ? "moved"
              : "skipped",
      );
    } catch (e) {
      if (isFeatureRequired(e)) {
        setDenied(true);
        state.retry();
        window.scrollTo(0, 0);
        return;
      }
      const error = e instanceof AccountError ? e : null;
      if (
        error &&
        ([401, 403].includes(error.status) || error.code === "actor_changed")
      )
        recheck();
      setFailure({
        body,
        kind:
          error?.code === "protected_slot"
            ? "protectedSlot"
            : error?.status === 409 || error?.status === 404
              ? "conflict"
              : error?.status === 400 || error?.status === 413
                ? "invalid"
                : "failed",
      });
      window.scrollTo(0, 0);
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  async function start(targets: AppliedTarget[]) {
    if (
      !selected?.next ||
      pending ||
      journal.data?.active ||
      journal.busy ||
      journal.blocked ||
      journal.failure ||
      (!device && offline)
    )
      return;
    const result = await journal.send(
      plannedStart(profile!, selected, targets),
    );
    if (result) location.hash = "workout";
    else window.scrollTo(0, 0);
  }
  function reload() {
    if (device) device.sync();
    else void query.refetch();
    void journal.reload();
    back();
  }
  const stalled = failure?.kind === "failed" || failure?.kind === "conflict";
  return (
    <div className="program-screen">
      {denied && view.kind !== "planner" && (
        <div data-tier-denied>
          <Notice kind="error">
            {t.featureRequired}{" "}
            <a className="btn outlined program-tier" href="#subscription">
              {t.subscription}
            </a>
          </Notice>
        </div>
      )}
      {message && (
        <p className="confirmation" role="status">
          {t[message]}
        </p>
      )}
      {failure && (!editor || stalled) && (
        <Notice kind="error">
          {t[failure.kind]}
          {failure.kind === "failed" && (
            <Button
              disabled={offlineEdit || busy}
              onClick={() => void execute(failure.body)}
            >
              {t.retrySave}
            </Button>
          )}
          {failure.kind === "conflict" && (
            <Button disabled={offline} onClick={reload}>
              {t.refresh}
            </Button>
          )}
        </Notice>
      )}
      {journal.failure && (
        <Notice kind="error">
          {workoutText[locale][journal.failure.kind]}
          {["localError", "saveError"].includes(journal.failure.kind) ? (
            <Button
              disabled={busy || (offline && !device)}
              onClick={async () => {
                if (await journal.retry()) location.hash = "workout";
              }}
            >
              {journal.failure.kind === "localError"
                ? workoutText[locale].retryLocal
                : t.retrySave}
            </Button>
          ) : (
            <Button onClick={reload}>{t.refresh}</Button>
          )}
        </Notice>
      )}
      {(offline || pending || !!local?.data.queue.length) && book && (
        <Notice kind="offline">
          {pending || !!local?.data.queue.length ? t.pending : t.offline}
        </Notice>
      )}
      {!book || !library || !journal.data ? (
        <>
          <div className="account-title">
            <p>{date}</p>
            <h1 tabIndex={-1}>{t.title}</h1>
          </div>
          {unavailable || (device && local?.phase !== "syncing") ? (
            <Notice kind="error">
              {offline ? t.noCache : t.unavailable}
              <Button onClick={reload}>{t.retry}</Button>
            </Notice>
          ) : (
            <Notice kind="loading">{t.loading}</Notice>
          )}
        </>
      ) : view.kind === "planner" ? (
        !pro || denied ? (
          <div data-tier-denied>
            <div className="account-title">
              <h1 tabIndex={-1}>{view.original ? t.optimize : t.generate}</h1>
            </div>
            <Notice kind="empty">
              {t.featureRequired}
              <a className="btn outlined program-tier" href="#subscription">
                {t.subscription}
              </a>
              <Button
                variant="outline"
                onClick={() =>
                  go(
                    view.original
                      ? { kind: "detail", id: view.original.id }
                      : { kind: "list" },
                  )
                }
              >
                {t.title}
              </Button>
            </Notice>
          </div>
        ) : (
          <>
            <Planner
              onRequired={() => {
                setDenied(true);
                openEvidence(null);
                state.retry();
              }}
              profile={profile!}
              library={library}
              program={view.original}
              history={journal.data.history}
              onRefresh={reload}
              onSource={(id) => {
                const workout = journal.data?.history.find((w) => w.id === id);
                if (workout)
                  openEvidence({ sessionId: id, revision: workout.revision });
              }}
              disabled={
                offlineEdit ||
                busy ||
                !!state.localOnly ||
                local?.phase === "syncing"
              }
              recheck={recheck}
              onCancel={() =>
                go(
                  view.original
                    ? { kind: "detail", id: view.original.id }
                    : { kind: "list" },
                )
              }
              onEdit={(plan) =>
                go({
                  kind: "edit",
                  original: view.original,
                  initial: editablePreview(plan, view.original),
                })
              }
            />
            {evidence && !offlineEdit && (
              <SessionEvidence
                profile={profile!}
                source={evidence}
                close={() => openEvidence(null)}
                recheck={recheck}
                refresh={() => {
                  openEvidence(null);
                  void journal.reload();
                }}
              />
            )}
          </>
        )
      ) : editor ? (
        <Builder
          profile={profile!}
          library={library}
          initial={editor.initial}
          editing={!!editor.original}
          resetsCoachEdits={!!editor.original && hasCoachEdits(editor.original)}
          busy={busy || offlineEdit || stalled}
          error={failure && !stalled ? t[failure.kind] : null}
          onCancel={() =>
            go(
              editor.original
                ? { kind: "detail", id: editor.original.id }
                : { kind: "list" },
            )
          }
          onSave={(plan) =>
            void execute(editCommand(editor.original, "publish", plan))
          }
        />
      ) : selected ? (
        <PlanDetail
          key={selected.id}
          state={state}
          profile={profile!}
          library={library}
          program={selected}
          busy={
            busy ||
            journal.busy ||
            journal.blocked ||
            !!journal.failure ||
            pending ||
            stalled ||
            (offline && !device)
          }
          offline={
            offlineEdit ||
            pending ||
            state.localOnly ||
            (!!local && local.phase !== "ready")
          }
          active={!!journal.data.active}
          onBack={back}
          onOptimize={() => go({ kind: "planner", original: selected })}
          onEdit={() =>
            go({
              kind: "edit",
              original: selected,
              initial: structuredClone(selected.plan),
            })
          }
          onCopy={() => {
            if (!pro && needsPro(selected.plan)) {
              go({
                kind: "edit",
                original: null,
                initial: editablePreview(selected.plan, null),
              });
            } else void execute(editCommand(selected, "copy"));
          }}
          onMove={(id, date) =>
            void execute(editCommand(selected, "move", null, id, date))
          }
          onSkip={(id) => void execute(editCommand(selected, "skip", null, id))}
          onStart={(targets) => void start(targets)}
        />
      ) : (
        <Book
          library={library}
          state={state}
          pro={pro}
          date={date}
          locale={locale}
          book={book}
          blocked={offlineEdit || busy}
          open={(id) => go({ kind: "detail", id })}
          generate={() => go({ kind: "planner", original: null })}
          create={(kind) =>
            go({
              kind: "edit",
              original: null,
              initial: template(profile!, library, kind),
            })
          }
        />
      )}
    </div>
  );
}
