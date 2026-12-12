export class VaultError extends Error {
  constructor(
    readonly code:
      | "phrase"
      | "exists"
      | "missing"
      | "locked"
      | "expired"
      | "conflict"
      | "unavailable",
  ) {
    super(code);
    this.name = "VaultError";
  }
}

export type Sealed = { iv: Uint8Array<ArrayBuffer>; ciphertext: ArrayBuffer };

const encoder = new TextEncoder();

export async function deriveVaultKey(
  phrase: string,
  salt: Uint8Array<ArrayBuffer>,
) {
  if (
    phrase.length < 15 ||
    phrase.length > 128 ||
    !/[^\p{White_Space}\p{Cc}\p{Default_Ignorable_Code_Point}]/u.test(phrase) ||
    /[\uD800-\uDFFF]/u.test(phrase)
  ) {
    throw new VaultError("phrase");
  }

  const secret = encoder.encode(phrase);
  try {
    const material = await crypto.subtle.importKey(
      "raw",
      secret,
      "PBKDF2",
      false,
      ["deriveKey"],
    );
    return await crypto.subtle.deriveKey(
      { name: "PBKDF2", hash: "SHA-256", iterations: 600_000, salt },
      material,
      { name: "AES-GCM", length: 256 },
      false,
      ["encrypt", "decrypt"],
    );
  } finally {
    secret.fill(0);
  }
}

// Different domains prevent a grant proof from being interpreted as a journal.
export type Scope =
  | ["journal", userId: string, version: number]
  | [
      "access",
      userId: string,
      epoch: string,
      signedInAt: string,
      validUntil: string,
      serverTime: string,
    ];

function parameters(scope: Scope, iv: Uint8Array<ArrayBuffer>): AesGcmParams {
  return {
    name: "AES-GCM",
    iv,
    tagLength: 128,
    additionalData: encoder.encode(
      JSON.stringify(["enix-fit/vault/1", ...scope]),
    ),
  };
}

export async function seal(
  key: CryptoKey,
  scope: Scope,
  value: unknown,
): Promise<Sealed> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const json = JSON.stringify(value);
  if (json === undefined) throw new VaultError("unavailable");
  const ciphertext = await crypto.subtle.encrypt(
    parameters(scope, iv),
    key,
    encoder.encode(json),
  );
  return { iv, ciphertext };
}

export async function unseal<T>(
  key: CryptoKey,
  scope: Scope,
  data: Sealed,
): Promise<T> {
  try {
    const plaintext = await crypto.subtle.decrypt(
      parameters(scope, data.iv),
      key,
      data.ciphertext,
    );
    return JSON.parse(new TextDecoder().decode(plaintext)) as T;
  } catch {
    // Neither a wrong phrase nor unauthenticated storage can be used to replace the journal.
    throw new VaultError("phrase");
  }
}
