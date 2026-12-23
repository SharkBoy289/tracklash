import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, open, readFile, rename, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { TokenStoreError } from "./errors.ts";

export interface StoredTokens {
  accessToken: string;
  refreshToken: string;
  /** Epoch ms when the access token stops working. */
  expiresAt: number;
  /** Epoch ms of the login. Refresh tokens die 180 days after it, however often they are used. */
  authorizedAt: number;
  scope: string;
}

export interface TokenStore {
  load(): Promise<StoredTokens | null>;
  save(tokens: StoredTokens): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryTokenStore implements TokenStore {
  private tokens: StoredTokens | null = null;
  async load() {
    return this.tokens;
  }
  async save(tokens: StoredTokens) {
    this.tokens = { ...tokens };
  }
  async clear() {
    this.tokens = null;
  }
}

/** Reads a 32-byte key written as base64 or hex, for example from `openssl rand -base64 32`. */
export function parseEncryptionKey(value: string | undefined): Buffer {
  const text = value?.trim() ?? "";
  const key = /^[0-9a-f]{64}$/i.test(text) ? Buffer.from(text, "hex") : /^[A-Za-z0-9+/]{43}=$/.test(text) ? Buffer.from(text, "base64") : null;
  if (key?.length !== 32) throw new TokenStoreError("The token key must be 32 bytes as base64 or hex. Make one with: openssl rand -base64 32");
  return key;
}

const AAD = Buffer.from("tracklash-spotify-tokens-v1");

/** AES-256-GCM at rest. Writes go to a private temp file first, so a crash leaves the old file or the new one. */
export class EncryptedFileTokenStore implements TokenStore {
  private readonly path: string;
  private readonly key: Buffer;
  constructor(options: { path: string; key: Buffer }) {
    if (options.key.length !== 32) throw new TokenStoreError("The token key must be 32 bytes");
    this.path = options.path;
    this.key = options.key;
  }

  async load(): Promise<StoredTokens | null> {
    let text: string;
    try {
      text = await readFile(this.path, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw new TokenStoreError("Cannot read the Spotify token file", { cause: error });
    }
    try {
      const file = JSON.parse(text) as { iv: string; tag: string; data: string };
      const decipher = createDecipheriv("aes-256-gcm", this.key, Buffer.from(file.iv, "base64"), { authTagLength: 16 });
      decipher.setAAD(AAD);
      decipher.setAuthTag(Buffer.from(file.tag, "base64"));
      const plain = Buffer.concat([decipher.update(Buffer.from(file.data, "base64")), decipher.final()]);
      return JSON.parse(plain.toString("utf8")) as StoredTokens;
    } catch {
      // The cause is dropped on purpose: JSON errors can quote the text they failed on.
      throw new TokenStoreError("Cannot decrypt the Spotify token file: wrong key or damaged file");
    }
  }

  async save(tokens: StoredTokens): Promise<void> {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", this.key, iv, { authTagLength: 16 });
    cipher.setAAD(AAD);
    const data = Buffer.concat([cipher.update(JSON.stringify(tokens), "utf8"), cipher.final()]);
    const body = JSON.stringify({ v: 1, iv: iv.toString("base64"), tag: cipher.getAuthTag().toString("base64"), data: data.toString("base64") });
    const temp = `${this.path}.${randomBytes(6).toString("hex")}.tmp`;
    try {
      await mkdir(dirname(this.path), { recursive: true, mode: 0o700 });
      const file = await open(temp, "wx", 0o600);
      try {
        await file.writeFile(body);
        await file.sync();
      } finally {
        await file.close();
      }
      await rename(temp, this.path);
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {});
      throw new TokenStoreError("Cannot save the Spotify token file", { cause: error });
    }
  }

  async clear(): Promise<void> {
    await rm(this.path, { force: true });
  }
}
