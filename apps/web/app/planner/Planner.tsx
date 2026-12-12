"use client";

import { useLayoutEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ChartNoAxesCombined,
  RefreshCw,
  Sparkles,
} from "lucide-react";
import {
  AccountError,
  isFeatureRequired,
  previewPlan,
  type Profile,
  type Library,
  type ProgramPlan,
  type ProgramView,
  type WorkoutSession,
} from "@enix/api-client";
import { builderText, plannerText, programText } from "@enix/i18n";
import { Button, Notice, Panel } from "@enix/ui";
import { todayInZone } from "../programs/schedule";
import {
  buildRequest,
  canEdit,
  initialForm,
  sameRequest,
  toggle,
  type PlannerForm,
  type Review,
} from "./plannerModel";
import { Result } from "./Result";
import { Settings } from "./Settings";
import "./planner.css";

type Props = {
  profile: Profile;
  library: Library;
  program: ProgramView | null;
  history: WorkoutSession[];
  disabled: boolean;
  recheck: () => void;
  onRequired: () => void;
  onRefresh: () => void;
  onCancel: () => void;
  onSource: (id: string) => void;
  onEdit: (plan: ProgramPlan) => void;
};
type ErrorKey = keyof typeof plannerText.ru.errors;

function errorCode(error: unknown): ErrorKey {
  if (!(error instanceof AccountError)) return "unavailable";
  if (
    error.status === 401 ||
    error.status === 403 ||
    error.code === "actor_changed"
  )
    return "session";
  if (error.status === 409) return "conflict";
  if (error.status === 404) return "library";
  if (error.status === 429) return "busy";
  if (error.code === "invalid_selection") return "selection";
  if (error.status === 400 || error.status === 413) return "invalid";
  return "unavailable";
}

export function Planner(props: Props) {
  const { profile, library, program } = props;
  if (profile.id !== library.userId)
    return (
      <Notice kind="error">{plannerText[profile.locale].errors.session}</Notice>
    );
  return (
    <Screen
      key={[profile.id, program?.id, program?.revision].join("/")}
      {...props}
    />
  );
}

function Screen({
  profile,
  library,
  program,
  history,
  disabled,
  recheck,
  onRequired,
  onRefresh,
  onCancel,
  onEdit,
  onSource,
}: Props) {
  const { id, locale: lang } = profile,
    t = plannerText[lang],
    book = programText[lang];
  const [form, setForm] = useState(() =>
    initialForm(profile, program, todayInZone(profile.timeZone)),
  );
  const [busy, wait] = useState(false);
  const [selected, select] = useState<string[]>([]);
  const [review, show] = useState<Review | null>(null);
  const [checked, check] = useState(false);
  const [failure, fail] = useState<ErrorKey | null>(null);
  const task = useRef<AbortController | null>(null);
  const region = useRef<HTMLDivElement>(null);
  const focus = useRef<"error" | "result" | null>(null);
  const compiled = buildRequest(form, profile, library, program, selected);
  const error = checked ? compiled.error : null;
  const stale = !!review && !sameRequest(review.request, compiled.request);
  const ready =
    !!review &&
    !disabled &&
    !failure &&
    !busy &&
    canEdit(id, review, compiled.request);
  function cancel() {
    task.current?.abort();
    task.current = null;
    wait(false);
  }
  function reset() {
    cancel();
    fail(null);
    show(null);
    select([]);
  }
  function change(patch: Partial<PlannerForm>) {
    reset();
    setForm({ ...form, ...patch });
  }
  useLayoutEffect(() => {
    if (disabled) reset();
    return () => {
      task.current?.abort();
      task.current = null;
    };
  }, [disabled]);
  useLayoutEffect(() => {
    if (!focus.current) return;
    const dest =
      focus.current === "error"
        ? "[aria-invalid=true], [data-planner-error]"
        : "[data-planner-result] h2";
    const target = region.current?.querySelector<HTMLElement>(dest);
    target?.focus({ preventScroll: true });
    target?.scrollIntoView({ block: "start" });
    focus.current = null;
  });

  async function run() {
    if (task.current || disabled) return;
    const { request } = compiled;
    if (!request) {
      check(true);
      focus.current = "error";
      if (checked)
        region.current
          ?.querySelector<HTMLElement>(
            "[aria-invalid=true], [data-planner-error]",
          )
          ?.focus();
      return;
    }
    const job = new AbortController();
    task.current = job;
    fail(null);
    wait(true);
    try {
      const preview = await previewPlan(id, request, job.signal);
      if (task.current !== job) return;
      if (preview.userId !== id) throw new AccountError(409, "actor_changed");
      if (
        request.selectedIds.some(
          (key) => !preview.patches.some((p) => p.id === key),
        )
      )
        throw new AccountError(400, "invalid_selection");
      show({ request, preview });
      focus.current = "result";
    } catch (error) {
      if (task.current !== job) return;
      if (isFeatureRequired(error)) return onRequired();
      const code = errorCode(error);
      if (code === "session") recheck();
      if (code !== "unavailable" && code !== "busy") {
        show(null);
        select([]);
      }
      fail(code);
      focus.current = "error";
    } finally {
      if (task.current === job) {
        task.current = null;
        wait(false);
      }
    }
  }

  const retry = failure === "unavailable" || failure === "busy";
  const refresh =
    failure === "conflict" || failure === "library" || error === "library";
  return (
    <div
      ref={region}
      className="pg-screen pg-stack"
      data-planner={program ? "optimize" : "generate"}
    >
      <header className="pg-stack">
        <Button
          variant="quiet"
          className="pg-back"
          data-planner-back
          onClick={() => {
            cancel();
            onCancel();
          }}
        >
          <ArrowLeft size={17} />
          {program ? program.plan.name : builderText[lang].back}
        </Button>
        <h1 tabIndex={-1}>{program ? t.optimize : t.generate}</h1>
        <p className="pg-meta">
          {program ? t.optimizationLead : t.generationLead}
        </p>
      </header>
      <div data-planner-settings className="pg-stack">
        <Settings {...{ form, change, lang, library, program, error }} />
        <Panel className="pg-actions">
          <p className="pg-meta">{t.privacy}</p>
          <Button
            data-planner-preview
            disabled={disabled || busy}
            onClick={() => void run()}
          >
            {program ? (
              <ChartNoAxesCombined size={18} />
            ) : (
              <Sparkles size={18} />
            )}
            {program ? t.check : t.preview}
          </Button>
        </Panel>
      </div>
      {disabled ? (
        <div data-planner-offline>
          <Notice kind="offline">{t.offline}</Notice>
        </div>
      ) : busy ? (
        <div data-planner-loading>
          <Notice kind="loading">{t.working}</Notice>
        </div>
      ) : (
        (error || failure) && (
          <div data-planner-error tabIndex={-1}>
            <Notice kind="error">
              {t.errors[(error ?? failure)!]}
              {retry && (
                <Button
                  variant="outline"
                  data-planner-retry
                  onClick={() => void run()}
                >
                  <RefreshCw size={17} />
                  {book.retry}
                </Button>
              )}
              {refresh && (
                <Button
                  variant="outline"
                  data-planner-refresh
                  onClick={onRefresh}
                >
                  <RefreshCw size={17} />
                  {book.refresh}
                </Button>
              )}
            </Notice>
          </div>
        )
      )}
      {review && !disabled && (
        <Result
          {...{
            review,
            library,
            history,
            program,
            selected,
            stale,
            ready,
            onSource,
          }}
          busy={busy}
          choose={(key) => {
            select(toggle(selected, key));
            fail(null);
          }}
          recompute={() => void run()}
          edit={() => {
            const plan = review.preview.draft;
            if (ready && plan) onEdit(plan);
          }}
          settings={() => {
            const h = region.current?.querySelector("h1");
            h?.focus({ preventScroll: true });
            h?.scrollIntoView({ block: "start" });
          }}
        />
      )}
    </div>
  );
}
