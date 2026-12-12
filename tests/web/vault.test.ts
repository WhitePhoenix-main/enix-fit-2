import { expect, test } from "vitest";
import {
  deriveVaultKey,
  seal,
  unseal,
  VaultError,
} from "../../apps/web/app/offline/crypto";
import { canOpenOffline, type Grant } from "../../apps/web/app/offline/vault";

const start = Date.parse("2026-03-08T01:15:00-08:00");
const hour = 3_600_000;
const after = (hours: number) => new Date(start + hours * hour).toISOString();
const grant: Grant = {
  userId: "owner",
  signedInAt: after(0),
  validUntil: after(24),
  serverTime: after(2),
};

test("the 24-hour limit starts at sign-in, independent of DST or a later server response", () => {
  const end = start + 24 * hour;
  expect(canOpenOffline(grant, end - 1)).toBe(true);
  expect(canOpenOffline(grant, end)).toBe(false);
  expect(
    canOpenOffline(
      { ...grant, validUntil: after(48), serverTime: after(23) },
      end,
    ),
  ).toBe(false);
  expect(
    canOpenOffline({ ...grant, validUntil: after(5) }, start + 5 * hour),
  ).toBe(false);
  expect(canOpenOffline({ ...grant, serverTime: after(24) }, end - 1)).toBe(
    false,
  );
});

test("malformed grants and a clock behind the server by more than a minute fail closed", () => {
  const now = start + 2 * hour;
  expect(canOpenOffline(grant, now - 60_000)).toBe(true);
  expect(canOpenOffline(grant, now - 60_001)).toBe(false);
  for (const change of [
    { userId: " " },
    { signedInAt: "invalid" },
    { serverTime: after(-1) },
    { validUntil: after(0) },
    { validUntil: "invalid" },
    { serverTime: "invalid" },
  ]) {
    expect(canOpenOffline({ ...grant, ...change }, now)).toBe(false);
  }
});

const phrase = "Личный журнал 4";
const salt = () => crypto.getRandomValues(new Uint8Array(16));

test("rejects short, long, invisible and ill-formed passphrases before key derivation", async () => {
  for (const invalid of [
    "",
    phrase.slice(1),
    "x".repeat(129),
    "\r \t\u00a0\u200b\u2060".repeat(4),
    phrase + "\ud800",
  ]) {
    await expect(deriveVaultKey(invalid, salt())).rejects.toMatchObject({
      code: "phrase",
    });
  }
});

test("fresh IVs, a non-extractable key and a phrase specific to each salt", async () => {
  const first = salt();
  const key = await deriveVaultKey(phrase, first);
  expect(key.extractable).toBe(false);
  expect(key.algorithm).toMatchObject({ name: "AES-GCM", length: 256 });
  const data = { notes: "личная запись", queue: [{ id: 2, done: true }] };
  const a = await seal(key, ["journal", "owner", 1], data);
  const b = await seal(key, ["journal", "owner", 1], data);
  expect(a.iv.byteLength).toBe(12);
  expect(a.iv).not.toEqual(b.iv);
  expect(new Uint8Array(a.ciphertext)).not.toEqual(
    new Uint8Array(b.ciphertext),
  );
  const unlocked = await deriveVaultKey(phrase, first);
  await expect(unseal(unlocked, ["journal", "owner", 1], a)).resolves.toEqual(
    data,
  );
  for (const wrong of [
    await deriveVaultKey(phrase, salt()),
    await deriveVaultKey(phrase.padEnd(128, " "), first),
  ]) {
    await expect(
      unseal(wrong, ["journal", "owner", 1], a),
    ).rejects.toMatchObject({ code: "phrase" });
  }
});

test("the owner, journal revision, access epoch and grant times are authenticated", async () => {
  const key = await deriveVaultKey(phrase, salt());
  const data = await seal(key, ["journal", grant.userId, 1], { queue: [] });
  await expect(
    unseal(key, ["journal", "someoneElse", 1], data),
  ).rejects.toThrow(VaultError);
  await expect(unseal(key, ["journal", grant.userId, 2], data)).rejects.toThrow(
    VaultError,
  );
  new Uint8Array(data.ciphertext)[0] = new Uint8Array(data.ciphertext)[0]! ^ 1;
  await expect(unseal(key, ["journal", grant.userId, 1], data)).rejects.toThrow(
    VaultError,
  );
  const proof = await seal(
    key,
    ["access", grant.userId, "A", after(0), after(24), after(1)],
    null,
  );
  await expect(
    unseal(
      key,
      ["access", grant.userId, "B", after(0), after(24), after(1)],
      proof,
    ),
  ).rejects.toThrow(VaultError);
  await expect(
    unseal(
      key,
      ["access", grant.userId, "A", after(0), after(48), after(1)],
      proof,
    ),
  ).rejects.toThrow(VaultError);
  await expect(
    unseal(key, ["journal", grant.userId, 1], proof),
  ).rejects.toThrow(VaultError);
});
