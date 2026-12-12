import Dexie, { type Table } from "dexie";
import {
  deriveVaultKey,
  seal,
  unseal,
  VaultError,
  type Scope,
  type Sealed,
} from "./crypto";

export { VaultError };

export type Grant = {
  userId: string;
  signedInAt: string;
  validUntil: string;
  serverTime: string;
};

// Only this in-memory handle contains the key and plaintext.
export type Vault<T> = Readonly<{
  key: CryptoKey;
  value: T;
  version: number;
  grant: Grant;
  epoch: string;
}>;

type Entry = Sealed & {
  userId: string;
  salt: Uint8Array<ArrayBuffer>;
  version: number;
};
type Permit = { epoch: string; grant: Grant; proof: Sealed };
type Access = Permit | { epoch: string; grant: null };

class VaultDatabase extends Dexie {
  declare entries: Table<Entry, string>;
  declare access: Table<Access, string>;

  constructor() {
    super("enix-offline");
    this.version(1).stores({ entries: "userId", access: "" });
  }
}

let database: VaultDatabase | undefined;

async function useDatabase<R>(
  run: (db: VaultDatabase) => Promise<R>,
): Promise<R> {
  try {
    if (!globalThis.crypto?.subtle || !globalThis.indexedDB)
      throw new VaultError("unavailable");
    database ??= new VaultDatabase();
    return await run(database);
  } catch (error) {
    if (error instanceof VaultError) throw error;
    throw new VaultError("unavailable");
  }
}

const DAY = 24 * 60 * 60 * 1000;

function validGrant(grant: Grant): boolean {
  const start = Date.parse(grant.signedInAt);
  return (
    !!grant.userId?.trim() &&
    start <= Date.parse(grant.serverTime) &&
    start < Date.parse(grant.validUntil)
  );
}

export function canOpenOffline(grant: Grant, now = Date.now()): boolean {
  const server = Date.parse(grant.serverTime);
  const deadline = Math.min(
    Date.parse(grant.validUntil),
    Date.parse(grant.signedInAt) + DAY,
  );
  return (
    validGrant(grant) &&
    now >= server - 60_000 &&
    Math.max(now, server) < deadline
  );
}

function requireOffline(access?: Access): asserts access is Permit {
  if (!access?.grant) throw new VaultError("locked");
  if (!canOpenOffline(access.grant)) throw new VaultError("expired");
}

function proofScope(epoch: string, grant: Grant): Scope {
  return [
    "access",
    grant.userId,
    epoch,
    grant.signedInAt,
    grant.validUntil,
    grant.serverTime,
  ];
}

// A grant must come from the authenticated endpoint, never from a cached response.
// Refreshing it does not rewrite the journal or invalidate another tab in the same session.
async function authorize(
  key: CryptoKey,
  online: Grant,
  previous?: Access,
): Promise<Permit> {
  const { userId, signedInAt, validUntil, serverTime } = online;
  const grant = { userId, signedInAt, validUntil, serverTime };
  const sameSession =
    previous?.grant?.userId === userId &&
    previous.grant.signedInAt === signedInAt;
  const epoch = sameSession ? previous.epoch : crypto.randomUUID();
  const proof = await seal(key, proofScope(epoch, grant), null);
  return { epoch, grant, proof };
}

function assertEpoch(current: Access | undefined, previous?: Access) {
  if (current?.epoch !== previous?.epoch) throw new VaultError("locked");
}

export function hasVault(userId?: string): Promise<boolean> {
  return useDatabase((db) =>
    db.transaction("r", db.entries, db.access, async () => {
      let owner = userId;
      if (owner === undefined) {
        const current = await db.access.get("last");
        if (!current?.grant || !canOpenOffline(current.grant)) return false;
        owner = current.grant.userId;
      }
      // Checking availability on initial render does not need the encrypted journal.
      return (await db.entries.where("userId").equals(owner).count()) > 0;
    }),
  );
}

export function createVault<T>(
  grant: Grant,
  phrase: string,
  value: T,
): Promise<Vault<T>> {
  return useDatabase(async (db) => {
    if (!validGrant(grant)) throw new VaultError("locked");
    if (!canOpenOffline(grant)) throw new VaultError("expired");
    const { userId } = grant;
    const previous = await db.access.get("last");
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveVaultKey(phrase, salt);
    const version = 1;
    const sealed = await seal(key, ["journal", userId, version], value);
    const access = await authorize(key, grant);
    await db.transaction("rw", db.entries, db.access, async () => {
      assertEpoch(await db.access.get("last"), previous);
      requireOffline(access);
      if (await db.entries.get(userId)) throw new VaultError("exists");
      await db.entries.add({ userId, salt, version, ...sealed });
      await db.access.put(access, "last");
    });
    return { key, value, version, grant: access.grant, epoch: access.epoch };
  });
}

export function openVault<T>(phrase: string, grant?: Grant): Promise<Vault<T>> {
  return useDatabase(async (db) => {
    if (grant && !validGrant(grant)) throw new VaultError("locked");
    const { previous, entry } = await db.transaction(
      "r",
      db.entries,
      db.access,
      async () => {
        const previous = await db.access.get("last");
        const owner = grant ?? previous?.grant;
        if (!owner) throw new VaultError("locked");
        if (!grant) requireOffline(previous);
        const entry = await db.entries.get(owner.userId);
        if (!entry) throw new VaultError("missing");
        return { previous, entry };
      },
    );

    // Keep Web Crypto outside IndexedDB transactions. Check again after PBKDF2
    // in case a write, logout or account switch finished while we were deriving the key.
    const { userId, version, salt } = entry;
    const key = await deriveVaultKey(phrase, salt);
    let access: Permit;
    if (grant) {
      access = await authorize(key, grant, previous);
    } else {
      requireOffline(previous);
      await unseal(
        key,
        proofScope(previous.epoch, previous.grant),
        previous.proof,
      );
      access = previous;
    }
    const value = await unseal<T>(key, ["journal", userId, version], entry);
    await db.transaction("rw", db.entries, db.access, async () => {
      const current = await db.access.get("last");
      assertEpoch(current, previous);
      if ((await db.entries.get(userId))?.version !== version)
        throw new VaultError("conflict");
      if (grant) {
        await db.access.put(access, "last");
      } else {
        requireOffline(current);
        requireOffline(access);
      }
    });
    return { key, value, version, grant: access.grant, epoch: access.epoch };
  });
}

// Call inside the same transaction as the write/delete. An old key cannot save
// after logout, even if the same owner has since unlocked the same journal.
async function currentEntry<T>(
  db: VaultDatabase,
  vault: Vault<T>,
  online?: Grant,
) {
  const current = await db.access.get("last");
  const { userId, signedInAt } = vault.grant;
  if (current?.epoch !== vault.epoch || current.grant?.userId !== userId)
    throw new VaultError("locked");
  if (online) {
    if (
      !validGrant(online) ||
      online.userId !== userId ||
      online.signedInAt !== signedInAt
    ) {
      throw new VaultError("locked");
    }
  } else {
    requireOffline(current);
    if (!canOpenOffline(vault.grant)) throw new VaultError("expired");
  }
  const entry = await db.entries.get(userId);
  if (!entry) throw new VaultError("missing");
  return entry;
}

export function readVault<T>(
  vault: Vault<T>,
  grant?: Grant,
): Promise<Vault<T>> {
  return useDatabase(async (db) => {
    const latest = () =>
      db.transaction("r", db.access, db.entries, () =>
        currentEntry(db, vault, grant),
      );
    const entry = await latest();
    const value = await unseal<T>(
      vault.key,
      ["journal", entry.userId, entry.version],
      entry,
    );
    if ((await latest()).version !== entry.version)
      throw new VaultError("conflict");
    return { ...vault, value, version: entry.version };
  });
}

export function writeVault<T>(
  vault: Vault<T>,
  value: T,
  grant?: Grant,
): Promise<Vault<T>> {
  return useDatabase(async (db) => {
    const { userId } = vault.grant;
    const version = vault.version + 1;
    const sealed = await seal(vault.key, ["journal", userId, version], value);
    await db.transaction("rw", db.entries, db.access, async () => {
      const current = await currentEntry(db, vault, grant);
      if (current.version !== vault.version) throw new VaultError("conflict");
      await db.entries.put({ userId, salt: current.salt, version, ...sealed });
    });
    return { ...vault, value, version };
  });
}

function revoke(db: VaultDatabase) {
  return db.access.put({ epoch: crypto.randomUUID(), grant: null }, "last");
}

export function lockVault(exceptUserId?: string): Promise<void> {
  return useDatabase((db) =>
    db.transaction("rw", db.access, async () => {
      const current = await db.access.get("last");
      if (exceptUserId && current?.grant?.userId === exceptUserId) return;
      await revoke(db);
    }),
  );
}

export function removeVault<T>(vault: Vault<T>, grant?: Grant): Promise<void> {
  return useDatabase((db) =>
    db.transaction("rw", db.entries, db.access, async () => {
      const current = await currentEntry(db, vault, grant);
      if (current.version !== vault.version) throw new VaultError("conflict");
      await db.entries.delete(current.userId);
      await revoke(db);
    }),
  );
}
