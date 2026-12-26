import { offlineText, type Locale } from "@enix/i18n";
import type { Journal } from "../training/useJournal";
import type { Device } from "./device";

type SyncInput = {
  locale: Locale;
  phase: ReturnType<Device["peek"]>["phase"];
  issue?: string;
  pending: number;
  offline: boolean;
  saving: boolean;
  failure?: NonNullable<Journal["failure"]>["kind"];
};

// The current edit can fail even while an earlier batch drains successfully.
function currentState({
  failure,
  saving,
  issue,
  phase,
  pending,
  offline,
}: SyncInput) {
  if (failure) return failure === "saveError" ? "unconfirmed" : "unsaved";
  if (saving) return "saving";
  if (issue) return "conflict";
  if (phase === "storage") return phase;
  if (pending) return "queued";
  return offline ? "cached" : phase;
}

export function syncState(input: SyncInput) {
  const { locale, phase, issue, pending, offline, saving, failure } = input;
  const t = offlineText[locale];
  const state = currentState(input);
  const problem = issue === "invalid" ? t.invalid : t.conflict;
  const label = {
    unconfirmed: t.notConfirmed,
    unsaved: t.notSaved,
    saving: t.saving,
    conflict: problem,
    storage: t.storage,
    queued: t.pending,
    cached: t.cached,
    waiting: t.waiting,
    syncing: t.sending,
    ready: t.synced,
  }[state];
  const lines: string[] = [];
  if (offline) lines.push(t.offline);
  else if (pending && phase === "waiting") lines.push(t.waiting);
  else if (pending && phase === "syncing") lines.push(t.sending);
  if (pending) lines.push(t.queued + " " + pending);
  if (phase === "storage" && state !== "storage") lines.push(t.storage);
  const alert = !!(failure || issue || phase === "storage");
  const retry =
    !offline &&
    !issue &&
    !saving &&
    (phase === "waiting" ||
      phase === "storage" ||
      (pending > 0 && phase !== "syncing"));
  return { state, label, detail: lines.join(" · "), problem, alert, retry };
}
