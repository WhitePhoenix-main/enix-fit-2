import {
  createContext,
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import {
  AccountError,
  getLibrary,
  getPrograms,
  getTraining,
  offlineAccess,
  type Profile,
} from "@enix/api-client";
import { Device, preparedTargets } from "./device";
import { snapshot, type LocalData } from "./queue";
import { prepareShell } from "./shell";
import {
  canOpenOffline,
  createVault,
  openVault,
  lockVault,
  removeVault,
  hasVault,
  VaultError,
} from "./vault";

export const LocalContext = createContext<Device | null>(null);
const noop = () => () => {};
const empty = () => null;
export function useDeviceState(device: Device | null) {
  return useSyncExternalStore(
    device?.subscribe ?? noop,
    device?.peek ?? empty,
    empty,
  );
}
export function useDevice(
  remote: Profile | null | undefined,
  error: Error | null,
  offline: boolean,
  recheck: () => void,
) {
  const [opened, setOpen] = useState<Device | null>(null);
  const [checked, mark] = useState<{
    account: string;
    available: boolean;
  } | null>(null);
  const [skip, bypass] = useState<string | null>(null);
  const [busy, working] = useState(false);
  const [problem, fail] = useState<
    "unavailable" | "expired" | "incorrect" | "locked" | null
  >(null);
  const generation = useRef(0);
  const denied =
    remote === null ||
    (error instanceof AccountError && [401, 403].includes(error.status));
  const account = denied ? "" : (remote?.id ?? (error ? "offline" : null));
  const device =
    opened && !denied && (!remote || opened.id === remote.id) ? opened : null;
  const local = useDeviceState(device);
  const clear = useCallback(() => {
    generation.current++;
    setOpen((prev) => {
      prev?.close();
      return null;
    });
    bypass(null);
    fail(null);
  }, []);
  const secure = useCallback(async () => {
    clear();
    await lockVault();
  }, [clear]);
  const reject = useCallback(
    (obsolete = false) => {
      if (obsolete) clear();
      else void secure().catch(() => fail("locked"));
      recheck();
    },
    [recheck, secure, clear],
  );

  useEffect(() => {
    let active = true;
    if (account === null) return;
    if (denied || (opened && account !== "offline" && account !== opened.id))
      clear();
    async function load() {
      if (account !== "offline") await lockVault(account || undefined);
      const available =
        !!account &&
        (await hasVault(account === "offline" ? undefined : account!));
      if (active) mark({ account: account!, available });
    }
    void load().catch(() => {
      if (active) mark({ account: account!, available: false });
    });
    return () => {
      active = false;
      generation.current++;
    };
  }, [account, denied, opened, clear]);

  useEffect(() => {
    if (!device) return;
    const until = Math.min(
      Date.parse(device.grant.validUntil),
      Date.parse(device.grant.signedInAt) + 86400000,
    );
    const beganOnlineOnly = !canOpenOffline(device.grant);
    function check() {
      if (
        device &&
        !canOpenOffline(device.grant) &&
        (!beganOnlineOnly || offline || !navigator.onLine || !remote || !!error)
      ) {
        clear();
        if (!remote) mark(null);
        fail("expired");
      }
    }
    check();
    const timer = setTimeout(
      () => {
        clear();
        fail("expired");
        if (!remote) mark(null);
      },
      Math.max(1, until - Date.now()),
    );
    // After 24h only an authenticated, connected recovery is allowed.
    if (!canOpenOffline(device.grant)) clearTimeout(timer);
    const monitor = setInterval(check, 15000);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("offline", check);
    return () => {
      clearTimeout(timer);
      clearInterval(monitor);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("offline", check);
    };
  }, [device, clear, remote, offline, error]);
  useEffect(() => device?.start(reject), [device, reject]);
  useEffect(() => {
    if (remote) device?.setProfile(remote);
  }, [device, remote]);

  async function run(task: () => Promise<Device | null>) {
    if (busy) return;
    const before = generation.current;
    working(true);
    fail(null);
    try {
      const next = await task();
      if (before !== generation.current) {
        next?.close();
        return;
      }
      mark({ account: account!, available: !!next });
      bypass(null);
      setOpen(next);
    } catch (e) {
      if (before !== generation.current) return;
      if (e instanceof AccountError && [401, 403, 409].includes(e.status)) {
        reject();
        return;
      }
      fail(
        e instanceof VaultError && e.code === "phrase"
          ? "incorrect"
          : e instanceof VaultError && e.code === "expired"
            ? "expired"
            : "unavailable",
      );
    } finally {
      working(false);
    }
  }
  async function enable(phrase: string) {
    if (!remote?.onboarded || offline) return;
    const { id } = remote;
    const before = generation.current;
    await run(async () => {
      const signal = new AbortController().signal;
      const [library, log, book, targets] = await Promise.all([
        getLibrary(id, signal),
        getTraining(id, signal),
        getPrograms(id, signal),
        preparedTargets(id, signal),
        prepareShell(),
      ]);
      const grant = await offlineAccess(id);
      if (before !== generation.current) throw new VaultError("locked");
      if (!canOpenOffline(grant)) throw new VaultError("expired");
      return new Device(
        await createVault(
          grant,
          phrase,
          snapshot(remote, library, log, book, targets),
        ),
      );
    });
  }
  function unlock(phrase: string) {
    const before = generation.current;
    return run(async () => {
      const grant =
        remote && !offline ? await offlineAccess(remote.id) : undefined;
      if (before !== generation.current) throw new VaultError("locked");
      const vault = await openVault<LocalData>(phrase, grant);
      if (
        (remote && vault.grant.userId !== remote.id) ||
        vault.value.profile.id !== vault.grant.userId
      )
        throw new VaultError("locked");
      return new Device(vault);
    });
  }
  function remove() {
    if (!device || !remote || offline) return;
    return run(async () => {
      const grant = await offlineAccess(device.id);
      await removeVault(device.current, grant);
      device.close();
      return null;
    });
  }
  const ready = !!account && checked?.account === account;
  const available = ready && checked.available;
  return {
    device,
    local,
    secure,
    clear,
    enable,
    unlock,
    remove,
    problem,
    busy,
    available,
    waiting: !!remote?.onboarded && !ready && !device,
    prompt: available && !device && skip !== account,
    skip: () => {
      if (remote && !offline) bypass(remote.id);
    },
    lock: () => {
      if (account) mark({ account, available: true });
      clear();
    },
  };
}
