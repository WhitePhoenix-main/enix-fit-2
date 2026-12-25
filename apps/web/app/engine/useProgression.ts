import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AccountError,
  changeEngine,
  getEngine,
  isFeatureRequired,
  type EngineCommand,
  type ProgramView,
} from "@enix/api-client";
import { adjustmentText, engineText } from "@enix/i18n";
import { basicStrategy } from "../programs/tier";
import type { AccountState } from "../account/session";
import { acceptedOnly, forNext } from "./adjustments";
import { proRules, restrictedCard } from "./engineModel";

type Failure = { message: string; retry?: EngineCommand; refresh?: boolean };

export function useProgression(
  state: AccountState,
  program: ProgramView,
  enabled: boolean,
  offline: boolean,
) {
  const {
    profile,
    storage: { device, local },
    recheck,
  } = state;
  const { id, locale } = profile!;
  const pro = profile!.entitlements?.pro === true;
  const tierMessage = engineText[locale].featureRequired;
  const t = adjustmentText[locale];
  const client = useQueryClient();
  const key = ["progression", id, program.revision, program.id, pro] as const;
  const [writing, wait] = useState(false);
  const [failure, fail] = useState<Failure | null>(null);
  const [visible, toggle] = useState(state.engineFor === program.id);
  const lock = useRef(false);
  const query = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => getEngine(id, signal),
    enabled: enabled && !offline,
    gcTime: 0,
    retry: false,
    networkMode: "always",
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const current = query.data;
  const newerPlan =
    current?.cards.some(
      (card) =>
        card.reference.programId === program.id &&
        card.baseline?.status === "saved" &&
        card.baseline.programVersion > program.version,
    ) === true;
  const allowed = proRules(pro, current);
  const cached = local?.data.targets;
  const outOfDate = !!(current && cached && cached.revision > current.revision);
  const projected = current && acceptedOnly(current);
  const preparing =
    !!device &&
    !!current &&
    !outOfDate &&
    JSON.stringify(cached) !== JSON.stringify(projected);
  const [storageFailed, mark] = useState(false);
  useEffect(() => {
    if (!device || !current || !preparing || offline || !enabled || writing)
      return;
    let open = true;
    mark(false);
    void device.setTargets(current).then((ok) => {
      if (open) mark(!ok);
    });
    return () => {
      open = false;
    };
  }, [device, current, preparing, offline, enabled, writing]);
  useEffect(() => {
    if (isFeatureRequired(query.error)) {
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
    if (visible && enabled && !offline) {
      const frame = requestAnimationFrame(() => {
        const header = document.querySelector<HTMLElement>(
          "[data-engine-panel] h2",
        );
        header?.focus({ preventScroll: true });
        header?.scrollIntoView({ block: "start" });
      });
      return () => cancelAnimationFrame(frame);
    }
  }, [visible, enabled, offline]);
  async function send(command: EngineCommand) {
    if (
      lock.current ||
      offline ||
      !enabled ||
      !current ||
      current.revision !== command.baseRevision
    )
      return;
    const card = current.cards.find((c) => c.id === command.cardId);
    if (
      (command.action === "evaluate" &&
        !allowed &&
        !basicStrategy(command.options?.strategy)) ||
      (command.action === "accept" && (!card || restrictedCard(card, allowed)))
    ) {
      fail({ message: tierMessage, refresh: true });
      return;
    }
    lock.current = true;
    wait(true);
    fail(null);
    try {
      await client.cancelQueries({ queryKey: key });
      const updated = await changeEngine(id, command);
      client.setQueryData(key, updated);
      if (device) mark(!(await device.setTargets(updated)));
      if (command.action === "saveBase") {
        if (device) device.sync();
        else await client.invalidateQueries({ queryKey: ["programs", id] });
      }
    } catch (error) {
      if (isFeatureRequired(error)) {
        fail({ message: tierMessage, refresh: true });
        state.retry();
        return;
      }
      const result = error instanceof AccountError ? error : null;
      if (
        result &&
        ([401, 403].includes(result.status) || result.code === "actor_changed")
      )
        recheck();
      if (result?.status === 409 || result?.status === 404)
        fail({ message: t.stale, refresh: true });
      else if (result?.status === 400 || result?.status === 413)
        fail({ message: t.invalid });
      else fail({ message: t.failed, retry: command });
    } finally {
      wait(false);
      lock.current = false;
    }
  }
  const refresh = () => {
    if (lock.current || offline) return;
    fail(null);
    mark(false);
    if (device) device.sync();
    else if (failure?.refresh || newerPlan)
      void client.invalidateQueries({ queryKey: ["programs", id] });
    void query.refetch();
  };
  const blocked =
    !!failure?.refresh || !!failure?.retry || outOfDate || newerPlan;
  const waiting =
    writing ||
    (!offline && (query.isFetching || (preparing && !storageFailed)));
  const warning =
    failure?.message ??
    (newerPlan
      ? engineText[locale].newVersion
      : isFeatureRequired(query.error)
        ? tierMessage
        : query.error
          ? t.unavailable
          : outOfDate
            ? t.stale
            : storageFailed && preparing
              ? t.cache
              : null);
  const accepted = !enabled
    ? []
    : offline
      ? forNext(program, cached, allowed)
      : !current || blocked || query.error || preparing
        ? []
        : forNext(program, projected, allowed);
  return {
    accepted,
    waiting,
    visible,
    toggle,
    warning,
    tierDenied: warning === tierMessage,
    refresh,
    saving: writing,
    stalePlan: newerPlan,
    needsRefresh: blocked || !!query.error || (storageFailed && preparing),
    retry: failure?.retry,
    panel: {
      book:
        offline || !enabled || query.error || blocked || query.isFetching
          ? undefined
          : current,
      busy: waiting || offline,
      error: warning,
      onCommand: (cmd: EngineCommand) => void send(cmd),
      onRefresh: refresh,
    },
  };
}
