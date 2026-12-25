import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AccountError,
  authenticate,
  cancelDeletion,
  getProfile,
  putProfile,
  revokeSession,
  type Credentials,
  type Profile,
  type Settings,
} from "@enix/api-client";
import { accountText } from "@enix/i18n";
import { currentAccess } from "../billing/access";
import { useDevice } from "../offline/useDevice";
import {
  authSwitchHref,
  canOpenNewPlan,
  friendsRoute,
  newPlanRoute,
  programRoute,
  engineRoute,
  gymRoute,
} from "./friendsRoute";

export type Section = "home" | "workout" | "plans" | "progress" | "profile";
type Mode =
  | Section
  | "body"
  | "friends"
  | "coach"
  | "data"
  | "subscription"
  | "library"
  | "login"
  | "register"
  | "setup"
  | "loading"
  | "error";

export function currentScreen(
  hash: string,
  profile: Pick<Profile, "onboarded"> | null | undefined,
  failed: boolean,
): Mode {
  if (profile === undefined) return failed ? "error" : "loading";
  const planEntry = newPlanRoute(hash);
  if (!profile && planEntry) return planEntry;
  if (!profile) return hash === "register" ? "register" : "login";
  if (!profile.onboarded) return "setup";
  if (friendsRoute(hash)) return "friends";
  if (planEntry || programRoute(hash)) return "plans";
  if (gymRoute(hash)) return "library";
  if (hash === "profile/device") return "profile";
  if (hash === "data/import") return "data";
  switch (hash) {
    case "workout":
    case "library":
    case "plans":
    case "progress":
    case "body":
    case "coach":
    case "data":
    case "subscription":
    case "profile":
      return hash;
    default:
      return "home";
  }
}
function clearPlanEntry(hash: string) {
  return newPlanRoute(hash) ? "home" : hash;
}
type Display = Pick<Settings, "theme" | "locale">;
const key = ["session"] as const;
type Message =
  | "invalid"
  | "duplicate"
  | "badProfile"
  | "session"
  | "busy"
  | "exitFailed"
  | "unavailable";

export function useAccount() {
  const client = useQueryClient();
  const session = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => getProfile(signal),
    retry: false,
    networkMode: "always",
    gcTime: 0,
    refetchOnWindowFocus: true,
    refetchOnReconnect: true,
  });
  const [route, go] = useState("");
  const planEntry = newPlanRoute(route);
  const [planOwner, bindPlan] = useState<string | null>();
  const redirect = useRef<string | null>(null);
  const [guest, setGuest] = useState<Display>({ locale: "ru", theme: "dark" });
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    if (params.has("lang") || params.has("theme")) {
      setGuest({
        locale: params.get("lang") === "en" ? "en" : "ru",
        theme: params.get("theme") === "light" ? "light" : "dark",
      });
    }
  }, []);
  const [preview, setPreview] = useState<Display | null>(null);
  const [message, setMessage] = useState<Message | null>(null);
  const [deleteAt, setDeleteAt] = useState<string | null>(null);
  const [restored, setRestored] = useState(false);
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [offline, setOffline] = useState(false);
  const channel = useRef<BroadcastChannel | null>(null);
  const generation = useRef(0);
  const recheck = useCallback(() => {
    generation.current++;
    go(clearPlanEntry);
    setPreview(null);
    setMessage("session");
    void client.invalidateQueries({ queryKey: key });
  }, [client]);
  const storage = useDevice(session.data, session.error, offline, recheck);
  const sourceProfile =
    session.error instanceof AccountError &&
    [401, 403].includes(session.error.status)
      ? null
      : (session.data ?? storage.local?.data.profile ?? session.data);
  const [expiredAt, expire] = useState<number | null>(null);
  const profile = useMemo(
    () => currentAccess(sourceProfile, Math.max(expiredAt ?? 0, Date.now())),
    [sourceProfile, expiredAt],
  );
  const screen = storage.prompt
    ? "unlock"
    : storage.waiting
      ? "loading"
      : currentScreen(route, profile, session.isError);
  // undefined while resolving the first session, null for a visitor. Only
  // this tab's explicit sign-in can transfer a visitor's request to a member.
  useLayoutEffect(() => {
    if (!planEntry || profile === undefined) return;
    if (planOwner === undefined) bindPlan(profile?.id ?? null);
    else if (planOwner !== (profile?.id ?? null)) go("home");
  }, [planEntry, planOwner, profile]);
  const takeNewPlan = useCallback(() => {
    const account = client.getQueryData<Profile | null>(key);
    if (!canOpenNewPlan(route, location.hash, planOwner, account?.id))
      return false;
    bindPlan(undefined);
    go("plans");
    return true;
  }, [client, planOwner, route]);
  const refresh = session.refetch;
  const expiresAt = sourceProfile?.entitlements?.expiresAt;
  // Expiry can change while an editor is open. The API remains authoritative for every action.
  useEffect(() => {
    if (!expiresAt) return;
    const deadline = Date.parse(expiresAt);
    if (!Number.isFinite(deadline)) return;
    let timer: ReturnType<typeof setTimeout>;
    function schedule() {
      const remaining = deadline - Date.now();
      if (remaining > 0)
        timer = setTimeout(schedule, Math.min(remaining, 86400000));
      else {
        expire(deadline);
        if (!offline) void refresh();
      }
    }
    schedule();
    return () => clearTimeout(timer);
  }, [offline, expiresAt, refresh]);
  const editing = screen === "profile" || screen === "setup";
  const friends = friendsRoute(route);
  const programId = programRoute(route);
  const gymFor = screen === "library" ? gymRoute(route) : null;
  const engineFor = screen === "plans" ? engineRoute(route) : null;
  const deviceRoute = screen === "profile" && route === "profile/device";
  const importRoute = screen === "data" && route === "data/import";
  const destination =
    planEntry ||
    gymFor ||
    deviceRoute ||
    importRoute ||
    screen === "friends" ||
    (screen === "login" && friends?.focusId) ||
    (screen === "plans" && programId)
      ? route
      : screen;
  const prefs = (editing && preview) || profile || guest;
  const t = accountText[prefs.locale];

  useEffect(() => {
    function change(event?: HashChangeEvent) {
      if (event && redirect.current === new URL(event.newURL).hash) {
        redirect.current = null;
        return;
      }
      redirect.current = null;
      setPreview(null);
      setMessage(null);
      setSaved(false);
      setDeleteAt(null);
      setRestored(false);
      bindPlan(undefined);
      go(location.hash.slice(1));
      window.scrollTo(0, 0);
    }
    function refresh() {
      storage.clear();
      generation.current++;
      go(clearPlanEntry);
      setPreview(null);
      setMessage(null);
      setSaved(false);
      setDeleteAt(null);
      setRestored(false);
      void client.resetQueries({ queryKey: key });
    }
    function restore(e: PageTransitionEvent) {
      if (e.persisted) refresh();
    }
    function connection() {
      setOffline(!navigator.onLine);
      // An offline cold start may never have emitted an "offline" event.
      if (navigator.onLine && client.getQueryState(key)?.status === "error")
        void client.invalidateQueries({ queryKey: key });
    }
    change();
    connection();
    if ("BroadcastChannel" in window) {
      channel.current = new BroadcastChannel("enix-fit-session");
      channel.current.onmessage = refresh;
    }
    window.addEventListener("hashchange", change);
    window.addEventListener("pageshow", restore);
    window.addEventListener("offline", connection);
    window.addEventListener("online", connection);
    return () => {
      channel.current?.close();
      channel.current = null;
      window.removeEventListener("hashchange", change);
      window.removeEventListener("pageshow", restore);
      window.removeEventListener("offline", connection);
      window.removeEventListener("online", connection);
    };
  }, [client, storage.clear]);
  useEffect(() => {
    document.documentElement.lang = prefs.locale;
  }, [prefs.locale]);
  // Keep hash-only redirects synchronous. App Router patches replaceState and
  // can replay an older URL after a link on the new screen has been activated.
  useLayoutEffect(() => {
    if (screen === "loading" || screen === "error") return;
    if (screen !== "unlock" && location.hash !== "#" + destination) {
      redirect.current = "#" + destination;
      location.replace(redirect.current);
    }
    const title = document.querySelector<HTMLElement>("[data-account] h1");
    title?.focus({ preventScroll: true });
  }, [screen, destination]);

  async function run(
    task: () => Promise<Profile | null>,
    intent: "login" | "register" | "save" | "logout" | "restore",
  ) {
    if (busy || offline) return;
    const revision = generation.current;
    setRestored(false);
    setBusy(true);
    setMessage(null);
    setSaved(false);
    try {
      await client.cancelQueries({ queryKey: key });
      if (intent === "logout" && storage.available) await storage.secure();
      const result = await task();
      await client.cancelQueries({ queryKey: key });
      if (generation.current !== revision) {
        void client.resetQueries({ queryKey: key });
        return;
      }
      const continuePlan = planEntry && result && location.hash === "#" + route;
      if (continuePlan) bindPlan(result.id);
      client.setQueryData<Profile | null>(key, result);
      setDeleteAt(null);
      setPreview(intent === "register" ? guest : null);
      if (intent === "restore") {
        setRestored(true);
        go("login");
      } else if (intent === "logout") {
        setGuest({ locale: prefs.locale, theme: prefs.theme });
        go("login");
      } else if (intent === "save" && screen === "profile") setSaved(true);
      else if (!continuePlan)
        go(intent === "login" && friends?.focusId ? route : "home");
      channel.current?.postMessage("refresh");
    } catch (error) {
      if (generation.current !== revision) return;
      const code = error instanceof AccountError ? error.status : 0;
      if (
        intent === "login" &&
        error instanceof AccountError &&
        code === 409 &&
        error.code === "deletion_pending" &&
        error.deleteAt
      ) {
        setDeleteAt(error.deleteAt);
        return;
      }
      if (
        code === 409 ||
        code === 403 ||
        (code === 401 && intent !== "login" && intent !== "restore")
      ) {
        setPreview(null);
        go(clearPlanEntry);
        void client.resetQueries({ queryKey: key });
        setMessage("session");
      } else if (code === 429) setMessage("busy");
      else if (intent === "logout") setMessage("exitFailed");
      else if (code === 400 || code === 401)
        setMessage(
          intent === "register"
            ? "duplicate"
            : intent === "save"
              ? "badProfile"
              : "invalid",
        );
      else setMessage("unavailable");
    } finally {
      setBusy(false);
    }
  }
  return {
    profile,
    storage,
    screen,
    authSwitchHref: authSwitchHref(route, screen === "register"),
    takeNewPlan: planEntry && planOwner === profile?.id ? takeNewPlan : null,
    friends,
    programId,
    gymFor,
    engineFor,
    deviceRoute,
    importRoute,
    t,
    guest,
    prefs,
    busy,
    offline,
    localOnly: !session.data && !!storage.device,
    deleteAt,
    restored,
    dismissDeletion: () => {
      setDeleteAt(null);
      setMessage(null);
    },
    undoDeletion: (credentials: Credentials) =>
      run(() => cancelDeletion(credentials).then(() => null), "restore"),
    suspend: async (id: string, deadline: string) => {
      // Another tab may already have signed in as someone else.
      if (client.getQueryData<Profile | null>(key)?.id !== id) {
        recheck();
        return;
      }
      generation.current++;
      const current = generation.current;
      await client.cancelQueries({ queryKey: key });
      if (generation.current !== current) return;
      setGuest({ locale: prefs.locale, theme: prefs.theme });
      setPreview(null);
      setRestored(false);
      setMessage(null);
      storage.clear();
      client.setQueryData<Profile | null>(key, null);
      setDeleteAt(deadline);
      go("login");
      channel.current?.postMessage("refresh");
    },
    saved,
    message: message ? t[message] : null,
    setGuest,
    preview: (value: Display | null) => {
      setSaved(false);
      setPreview(value);
      setMessage(null);
    },
    refreshProfile: refresh,
    checking: session.isFetching,
    refreshFailed: session.isError,
    retry: () => void session.refetch(),
    recheck,
    signin: (credentials: Credentials) => {
      const intent = screen === "register" ? "register" : "login";
      return run(() => authenticate(intent, credentials), intent);
    },
    save: (settings: Settings) =>
      profile && run(() => putProfile(profile.id, settings), "save"),
    logout: () =>
      profile &&
      run(() => revokeSession(profile.id).then(() => null), "logout"),
  };
}
export type AccountState = ReturnType<typeof useAccount>;
