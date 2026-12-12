import { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AccountError,
  getTraining,
  saveWorkout,
  type Profile,
  type TrainingLog,
  type WorkoutCommand,
  type WorkoutSession,
} from "@enix/api-client";
type Failure = {
  kind: "saveError" | "invalid" | "conflict";
  request: WorkoutCommand;
};

function applySession(log: TrainingLog, session: WorkoutSession): TrainingLog {
  const completed = session.status === "completed";
  const closed = completed || session.status === "discarded";
  const history = completed
    ? [session, ...log.history.filter((w) => w.id !== session.id)]
        .sort((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
        .slice(0, 50)
    : log.history;
  return {
    ...log,
    active: closed
      ? log.active?.id === session.id
        ? null
        : log.active
      : session,
    history,
  };
}
export function useJournal(
  profile: Profile,
  enabled: boolean,
  recheck: () => void,
) {
  const userId = profile.id;
  const client = useQueryClient();
  const key = ["training", userId] as const;
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const { data, error, refetch } = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getTraining(userId, signal),
    enabled,
    retry: false,
    networkMode: "always",
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  useEffect(() => {
    if (error instanceof AccountError && [401, 403, 409].includes(error.status))
      recheck();
  }, [error, recheck]);
  useEffect(() => {
    if (!busy && !failure) return;
    function warn(e: BeforeUnloadEvent) {
      e.preventDefault();
      e.returnValue = true;
    }
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [busy, failure]);
  async function send(request: WorkoutCommand) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    try {
      await client.cancelQueries({ queryKey: key });
      const saved = await saveWorkout(userId, request);
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<TrainingLog>(key, (log) =>
        log ? applySession(log, saved) : undefined,
      );
      setFailure(null);
      return saved;
    } catch (e) {
      const code = e instanceof AccountError ? e.status : 0;
      if ([401, 403, 409].includes(code)) recheck();
      setFailure({
        request,
        kind:
          code === 409 || code === 404
            ? "conflict"
            : code === 400 || code === 413
              ? "invalid"
              : "saveError",
      });
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  return {
    data,
    error,
    busy,
    failure,
    send,
    reload: async () => {
      if (lock.current) return;
      const response = await refetch();
      if (!response.error) setFailure(null);
    },
    retry: () => failure && send(failure.request),
  };
}
export type Journal = ReturnType<typeof useJournal>;
