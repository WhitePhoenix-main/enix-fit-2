import { useContext, useEffect, useRef, useState } from "react";
import { applySession, Changed } from "../offline/queue";
import { LocalContext, useDeviceState } from "../offline/useDevice";
import { canOpenOffline } from "../offline/vault";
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
  kind: "saveError" | "invalid" | "conflict" | "localError";
  request: WorkoutCommand;
};

export function useJournal(
  profile: Profile,
  enabled: boolean,
  recheck: () => void,
) {
  const userId = profile.id;
  const device = useContext(LocalContext);
  const local = useDeviceState(device);
  const client = useQueryClient();
  const key = ["training", userId] as const;
  const [failure, setFailure] = useState<Failure | null>(null);
  const [busy, setBusy] = useState(false);
  const [summaryId, showSummary] = useState<string | null>(null);
  const lock = useRef(false);
  const { data, error, refetch } = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getTraining(userId, signal),
    enabled: enabled && !device,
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
    function saved(result: WorkoutSession) {
      if (request.action === "finish" && result.status === "completed")
        showSummary(result.id);
      if (request.action === "start") showSummary(null);
      setFailure(null);
      return result;
    }
    try {
      if (device) {
        request = {
          ...request,
          occurredAt: request.occurredAt ?? new Date().toISOString(),
        };
        return saved(await device.record(request));
      }
      await client.cancelQueries({ queryKey: key });
      const result = await saveWorkout(userId, request);
      await client.cancelQueries({ queryKey: key });
      client.setQueryData<TrainingLog>(key, (log) =>
        log ? applySession(log, result) : undefined,
      );
      return saved(result);
    } catch (e) {
      if (device) {
        setFailure({
          request,
          kind: e instanceof Changed ? "conflict" : "localError",
        });
        return;
      }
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
    data: local?.data.log ?? data,
    summaryId,
    showSummary,
    protected: !!device,
    blocked: !!local?.issue || (!!device && !canOpenOffline(device.grant)),
    queued: !!local?.data.queue.length,
    error,
    busy,
    failure,
    send,
    reload: async () => {
      if (lock.current) return;
      if (device) {
        setFailure(null);
        device.sync();
        return;
      }
      const response = await refetch();
      if (!response.error) setFailure(null);
    },
    retry: () => failure && send(failure.request),
  };
}
export type Journal = ReturnType<typeof useJournal>;
