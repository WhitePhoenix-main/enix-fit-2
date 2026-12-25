import { useState, useMemo, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { getPrograms, getLibrary } from "@enix/api-client";
import type { AccountState } from "../account/session";
import { asOf } from "./schedule";

// The diary and the program list must use the same local copy, civil date
// and projected next day. Never advance a slot that is already in progress.
export function useProgramBook(
  state: AccountState,
  activeProgramId?: string,
  enabled = true,
) {
  const {
    profile,
    storage: { device, local },
  } = state;
  const userId = profile!.id;
  const key = ["programs", userId] as const;
  const query = useQuery({
    queryKey: key,
    queryFn: async ({ signal }) => {
      const [book, library] = await Promise.all([
        getPrograms(userId, signal),
        getLibrary(userId, signal),
      ]);
      return { book, library };
    },
    enabled: enabled && !device,
    retry: false,
    networkMode: "always",
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
  const stored = device ? local?.data.book : query.data?.book;
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const update = () => setNow(new Date());
    const timer = setInterval(update, 60_000);
    window.addEventListener("focus", update);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", update);
    };
  }, []);
  const book = useMemo(
    () =>
      stored && {
        ...stored,
        programs: stored.programs.map((p) =>
          activeProgramId === p.id ? p : asOf(p, now),
        ),
      },
    [stored, now, activeProgramId],
  );
  const library = device ? local?.data.library : query.data?.library;

  return { key, query, book, library, now };
}
