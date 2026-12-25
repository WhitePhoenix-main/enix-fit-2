import {
  AccountError,
  isFeatureRequired,
  applyWorkout,
  getEngine,
  type EngineBook,
  getLibrary,
  getPrograms,
  getSession,
  getTraining,
  offlineAccess,
  type Library,
  type Profile,
  type ProgramView,
  type ProgramBook,
  type WorkoutCommand,
} from "@enix/api-client";
import { acceptedOnly } from "../engine/adjustments";
import {
  acknowledge,
  Changed,
  enqueue,
  keepFree,
  lookup,
  resolve,
  snapshot,
  type Collision,
  type LocalData,
} from "./queue";
import {
  canOpenOffline,
  readVault,
  writeVault,
  VaultError,
  type Grant,
  type Vault,
} from "./vault";

export async function preparedTargets(id: string, signal: AbortSignal) {
  try {
    return acceptedOnly(await getEngine(id, signal));
  } catch (error) {
    if (authFailure(error)) throw error;
    // A recommendation outage must not prevent manual logging.
    return undefined;
  }
}
type State = {
  data: LocalData;
  phase: "ready" | "syncing" | "waiting" | "storage";
  issue: Collision | null;
};
function authFailure(e: unknown) {
  return (
    e instanceof AccountError &&
    !isFeatureRequired(e) &&
    ([401, 403].includes(e.status) ||
      e.code === "actor_changed" ||
      (e.status === 409 && !e.code))
  );
}

export class Device {
  private state: State;
  private listeners = new Set<() => void>();
  private serial = Promise.resolve();
  private timer?: ReturnType<typeof setTimeout>;
  private backoff = 0;
  private channel?: BroadcastChannel;
  private running = false;
  private closed = false;
  private onlineGrant?: Grant;
  private profile: Profile;
  private retryAt = 0;
  private revoke: (obsolete?: boolean) => void = () => {};
  private vault: Vault<LocalData>;
  constructor(vault: Vault<LocalData>) {
    this.vault = vault;
    this.profile = vault.value.profile;
    this.state = { data: vault.value, phase: "ready", issue: null };
  }
  get grant() {
    return this.vault.grant;
  }
  get id() {
    return this.profile.id;
  }
  get current() {
    return this.vault;
  }
  subscribe = (callback: () => void) => {
    this.listeners.add(callback);
    return () => {
      this.listeners.delete(callback);
    };
  };
  peek = () => this.state;
  private update(changes: Partial<State>) {
    if (this.closed) return;
    this.state = { ...this.state, ...changes };
    this.listeners.forEach((cb) => cb());
  }
  private inOrder<T>(job: () => Promise<T>): Promise<T> {
    const result = this.serial.then(async () => {
      if (this.closed) throw new Changed();
      return job();
    });
    this.serial = result.then(
      () => {},
      () => {},
    );
    return result;
  }
  private async refresh() {
    const fresh = await readVault(this.vault, this.approval());
    if (fresh.version !== this.vault.version) {
      this.vault = fresh;
      this.update({ data: fresh.value, issue: null });
    }
  }
  private approval() {
    if (canOpenOffline(this.grant)) return;
    if (!navigator.onLine || !this.onlineGrant) throw new VaultError("expired");
    return this.onlineGrant;
  }
  private async persist(data: LocalData) {
    if (this.closed) throw new Changed();
    this.vault = await writeVault(this.vault, data, this.approval());
    this.update({ data, issue: null });
    this.channel?.postMessage("changed");
  }
  private blocked(e: unknown) {
    if (
      authFailure(e) ||
      (e instanceof VaultError &&
        ["expired", "missing", "locked", "phrase"].includes(e.code))
    ) {
      if (!this.closed) this.revoke(e instanceof VaultError);
      return true;
    }
    return false;
  }
  async record(cmd: WorkoutCommand) {
    try {
      const saved = await this.inOrder(async () => {
        await this.refresh();
        if (this.state.issue || !canOpenOffline(this.grant))
          throw new Changed();
        const { next, session } = enqueue(
          this.state.data,
          cmd,
          cmd.occurredAt ?? undefined,
        );
        await this.persist(next);
        return session;
      });
      this.sync();
      return saved;
    } catch (e) {
      this.blocked(e);
      throw e;
    }
  }
  async choose(issue: Collision, choice: "local" | "server" | "free") {
    try {
      await this.inOrder(async () => {
        await this.refresh();
        if (this.state.issue !== issue) throw new Changed();
        await this.persist(
          choice === "free"
            ? keepFree(this.state.data, issue)
            : resolve(this.state.data, issue, choice === "local"),
        );
      });
      this.sync();
    } catch (e) {
      if (!this.blocked(e)) this.update({ phase: "storage" });
    }
  }
  setProfile(profile: Profile) {
    if (this.id !== profile.id) return;
    const changed =
      JSON.stringify(this.profile) !==
      JSON.stringify({ ...profile, email: "" });
    this.profile = { ...profile, email: "" };
    if (changed) this.sync();
  }
  async setTargets(book: EngineBook) {
    if (book.userId !== this.id || !canOpenOffline(this.grant)) return false;
    try {
      return await this.inOrder(async () => {
        await this.refresh();
        const { data, issue } = this.state;
        if (
          issue ||
          data.queue.length ||
          (data.targets?.revision ?? 0) > book.revision
        )
          return false;
        const targets = acceptedOnly(book);
        if (JSON.stringify(targets) !== JSON.stringify(data.targets))
          await this.persist({ ...data, targets });
        return true;
      });
    } catch (error) {
      if (!this.blocked(error)) this.update({ phase: "storage" });
      return false;
    }
  }
  async setPrimary(book: ProgramBook) {
    if (book.userId !== this.id || !canOpenOffline(this.grant)) return false;
    try {
      return await this.inOrder(async () => {
        await this.refresh();
        const { data, issue } = this.state;
        const prior = data.book;
        // The reply may race a queue write or another tab. This operation
        // changes only the selection. Never overwrite local slots or goals.
        if (
          issue ||
          !prior ||
          (prior.primaryRevision ?? 0) > (book.primaryRevision ?? 0) ||
          (book.primaryProgramId &&
            !prior.programs.some((p) => p.id === book.primaryProgramId))
        )
          return false;
        await this.persist({
          ...data,
          book: {
            ...prior,
            primaryRevision: book.primaryRevision ?? 0,
            primaryProgramId: book.primaryProgramId ?? null,
          },
        });
        return true;
      });
    } catch (error) {
      if (!this.blocked(error)) this.update({ phase: "storage" });
      return false;
    }
  }
  async setProgram(program: ProgramView) {
    try {
      await this.inOrder(async () => {
        await this.refresh();
        const { data, issue } = this.state;
        if (issue) throw new Changed();
        const programs = data.book?.programs ?? [];
        const current = programs.find((p) => p.id === program.id);
        if (current && current.revision > program.revision) throw new Changed();
        await this.persist({
          ...data,
          book: {
            ...data.book,
            userId: this.id,
            programs: [program, ...programs.filter((p) => p.id !== program.id)],
          },
        });
      });
    } catch (error) {
      if (!this.blocked(error)) this.update({ phase: "storage" });
      this.sync();
    }
  }
  setLibrary(library: Library) {
    if (library.userId !== this.id || !canOpenOffline(this.grant)) return;
    const next = { ...library, notes: [] };
    void this.inOrder(async () => {
      await this.refresh();
      if (
        !this.state.issue &&
        JSON.stringify(this.state.data.library) !== JSON.stringify(next)
      )
        await this.persist({ ...this.state.data, library: next });
    }).catch((e) => {
      if (!this.blocked(e)) this.update({ phase: "storage" });
    });
  }
  start(revoke: (obsolete?: boolean) => void) {
    this.closed = false;
    this.revoke = revoke;
    const incoming = () => {
      void this.inOrder(() => this.refresh()).catch((e) => {
        if (!this.blocked(e)) this.update({ phase: "storage" });
      });
    };
    if ("BroadcastChannel" in window) {
      this.channel = new BroadcastChannel("enix-fit-device");
      this.channel.onmessage = incoming;
    }
    window.addEventListener("online", this.sync);
    window.addEventListener("focus", this.sync);
    const check = () => {
      if (document.visibilityState === "visible") {
        incoming();
        this.sync();
      }
    };
    document.addEventListener("visibilitychange", check);
    this.sync();
    return () => {
      this.close();
      window.removeEventListener("online", this.sync);
      window.removeEventListener("focus", this.sync);
      document.removeEventListener("visibilitychange", check);
    };
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.channel?.close();
  }
  private later(ms: number) {
    clearTimeout(this.timer);
    if (!this.closed) this.timer = setTimeout(this.sync, ms);
  }
  sync = () => {
    if (this.running || this.closed || !navigator.onLine || this.state.issue)
      return;
    if (Date.now() < this.retryAt) {
      this.later(this.retryAt - Date.now());
      return;
    }
    clearTimeout(this.timer);
    this.running = true;
    this.update({ phase: "syncing" });
    // The lock coordinates uploaders only. IndexedDB edits stay available during fetch.
    const run = navigator.locks
      ? navigator.locks.request("enix-fit-upload", () => this.drain())
      : this.drain();
    void run
      .then(() => {
        this.backoff = 0;
        this.update({ phase: "ready" });
        if (this.state.data.queue.length && !this.state.issue) this.later(100);
      })
      .catch((e: unknown) => {
        if (this.closed || this.blocked(e)) return;
        this.update({
          phase:
            e instanceof VaultError && e.code !== "conflict"
              ? "storage"
              : "waiting",
        });
        const delay =
          Math.min(60000, 2000 * 2 ** Math.min(5, this.backoff++)) +
          Math.random() * 800;
        this.retryAt =
          Date.now() + (e instanceof AccountError ? e.retryAfter : 0);
        this.later(Math.max(delay, this.retryAt - Date.now()));
      })
      .finally(() => {
        this.running = false;
      });
  };
  private async conflict(cmd: WorkoutCommand, code: string) {
    const remote =
      code === "already_active"
        ? (await getTraining(this.id, new AbortController().signal)).active
        : await getSession(this.id, cmd.sessionId);
    await this.inOrder(async () => {
      await this.refresh();
      const { data } = this.state;
      if (data.queue[0]?.operationId === cmd.operationId)
        this.update({
          issue: {
            operationId: cmd.operationId,
            local: lookup(data.log, cmd.sessionId),
            remote,
            code,
          },
        });
    });
  }
  private async drain() {
    if (this.closed) return;
    this.onlineGrant = await offlineAccess(this.id);
    await this.inOrder(() => this.refresh());
    while (!this.closed && navigator.onLine) {
      const cmd = this.state.data.queue[0];
      if (!cmd) break;
      try {
        const receipt = await applyWorkout(this.id, cmd);
        const collision = await this.inOrder(async () => {
          await this.refresh();
          if (this.state.data.queue[0]?.operationId !== cmd.operationId)
            return false;
          const next = acknowledge(this.state.data, receipt);
          if (!next) return true;
          await this.persist(next);
          return false;
        });
        if (collision) return this.conflict(cmd, "replayed");
      } catch (e) {
        if (
          e instanceof AccountError &&
          !authFailure(e) &&
          [400, 404, 409, 413, 422].includes(e.status)
        )
          return this.conflict(cmd, e.code ?? "invalid");
        throw e;
      }
    }
    if (this.closed || !navigator.onLine) return;
    // Never replace edits accepted while the network reads were in flight.
    const version = this.vault.version;
    const signal = new AbortController().signal;
    const [log, library, book, targets] = await Promise.all([
      getTraining(this.id, signal),
      getLibrary(this.id, signal),
      getPrograms(this.id, signal),
      preparedTargets(this.id, signal),
    ]);
    await this.inOrder(async () => {
      await this.refresh();
      if (this.vault.version !== version || this.state.data.queue.length)
        return;
      const data = snapshot(this.profile, library, log, book, targets);
      if (JSON.stringify(data) !== JSON.stringify(this.state.data))
        await this.persist(data);
    });
  }
}
