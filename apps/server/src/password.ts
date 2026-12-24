import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

export const MIN_PASSWORD_LENGTH = 12;
/** 32 MB and about a tenth of a second per try. More memory would not fit on a small server. */
const COST = { log2N: 15, r: 8, p: 3 };
const KEY_BYTES = 32;

export interface PasswordHash {
  log2N: number;
  r: number;
  p: number;
  salt: Buffer;
  key: Buffer;
}

const derive = (password: string, { log2N, r, p, salt }: Omit<PasswordHash, "key">) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(password.normalize("NFC"), salt, KEY_BYTES, { N: 2 ** log2N, r, p, maxmem: 64 * 1024 * 1024 }, (e, key) => (e ? reject(e) : resolve(key))));

/** Dots instead of the usual dollar signs, which a shell would try to fill in. */
export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, { ...COST, salt });
  return ["scrypt", COST.log2N, COST.r, COST.p, salt.toString("base64url"), key.toString("base64url")].join(".");
}

export function parsePasswordHash(text: string): PasswordHash {
  const m = /^scrypt\.(1[4-5])\.(8)\.([1-9])\.([\w-]{22})\.([\w-]{43})$/.exec(text.trim());
  // Never quotes the value: somebody may have pasted the password itself.
  if (!m) throw new Error("HOST_PASSWORD_HASH isn't a hash. Make one with: pnpm host-password");
  return { log2N: Number(m[1]), r: Number(m[2]), p: Number(m[3]), salt: Buffer.from(m[4]!, "base64url"), key: Buffer.from(m[5]!, "base64url") };
}

export async function isPassword(password: string, hash: PasswordHash): Promise<boolean> {
  return timingSafeEqual(await derive(password, hash), hash.key);
}
