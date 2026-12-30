import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import { clientAddress, limitKey } from "./address.ts";
import { BoundedRateLimiter } from "./vendor/matah.ts";

const LOOPBACK_PEERS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
/** Any of these means a proxy passed the request on, so it came from elsewhere. */
const PROXY_HEADERS = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip", "forwarded", "via", "cf-connecting-ip", "fly-client-ip"];
const COOKIE = "__Host-tracklash";
export const SESSION_MS = 30 * 86_400_000;

type Asker = Pick<IncomingMessage, "headers" | "method"> & { socket: { remoteAddress?: string } };

/**
 * True only for a browser on the host's own computer.
 * The Host check stops DNS rebinding, the Origin check stops other websites, and a forwarded request came from elsewhere.
 */
export function fromHostComputer(req: Asker): boolean {
  if (!LOOPBACK_PEERS.has(req.socket.remoteAddress ?? "")) return false;
  if (PROXY_HEADERS.some((name) => req.headers[name] !== undefined)) return false;
  const host = req.headers.host ?? "";
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) return false;
  return req.headers.origin === undefined || req.headers.origin === `http://${host}`;
}

export interface HostAccessOptions {
  /** Set: the game is on the internet, and everybody hosts with their own Spotify. Unset: only this computer is the host. */
  publicUrl?: string | null;
  /** Seals the cookies that tell hosts apart. */
  key?: Buffer | null;
  behindFly?: boolean;
  now?: () => number;
}

/** Tells hosts apart. On the internet every browser that starts a Spotify login gets a cookie of its own. */
export class HostAccess {
  /** Not `now`, which tests move: this limit runs on its own steady clock. */
  private logins = new BoundedRateLimiter(10, 1 / 30, 10_000, 3_600_000);
  private now: () => number;
  private key: Buffer | null;
  readonly origin: string | null;

  constructor(private options: HostAccessOptions = {}) {
    this.origin = options.publicUrl ?? null;
    this.now = options.now ?? Date.now;
    this.key = options.key ? Buffer.from(hkdfSync("sha256", options.key, "", "tracklash host cookie", 32)) : null;
  }

  address(req: Asker): string {
    return clientAddress(req.socket.remoteAddress, req.headers, this.options.behindFly ?? false);
  }
  mayStartLogin(req: Asker): boolean {
    return !this.origin || this.logins.take(limitKey(this.address(req)));
  }

  /** Null when the request may go ahead, otherwise what to answer. */
  refusal(req: Asker): { code: number; error: string } | null {
    if (!this.origin) return fromHostComputer(req) ? null : { code: 403, error: "Only the computer running the game can do this." };
    const foreign = this.foreign(req);
    if (foreign) return foreign;
    return this.session(req.headers) ? null : { code: 401, error: "Connect your Spotify first." };
  }

  /** Other websites can make a browser send requests here. Browsers always say where a POST comes from. */
  foreign(req: Asker): { code: number; error: string } | null {
    const { origin } = req.headers;
    const ours = origin === this.origin || (origin === undefined && req.method === "GET");
    return ours ? null : { code: 403, error: "That request came from another website." };
  }

  /** Which host's browser this is, or null. */
  session(headers: IncomingHttpHeaders): string | null {
    if (!this.origin || !this.key) return null;
    const value = headers.cookie?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    const m = /^([0-9a-f]{32})\.(\d{1,15})\.([\w-]{43})$/.exec(value ?? "");
    if (!m) return null;
    const [, id, expires, seal] = m as unknown as [string, string, string, string];
    if (!timingSafeEqual(this.seal(id, expires, this.key), Buffer.from(seal, "base64url"))) return null;
    return Number(expires) > this.now() ? id : null;
  }

  /** The same browser stays the same host, so connecting again brings the music back to the room it has open. */
  newSession(headers: IncomingHttpHeaders): { id: string; cookie: string } {
    if (!this.key) throw new Error("The server has no key for host cookies.");
    const id = this.session(headers) ?? randomBytes(16).toString("hex");
    const expires = String(this.now() + SESSION_MS);
    // Lax, not Strict: the browser comes back from Spotify's login through a link on another site.
    return { id, cookie: `${COOKIE}=${id}.${expires}.${this.seal(id, expires, this.key).toString("base64url")}; Path=/; Max-Age=${SESSION_MS / 1000}; HttpOnly; Secure; SameSite=Lax` };
  }

  /** Sealed instead of remembered, so a restart mid-game doesn't turn the TV into a stranger. */
  private seal(id: string, expires: string, key: Buffer): Buffer {
    return createHmac("sha256", key).update(`tracklash-host-session.${id}.${expires}`).digest();
  }
}
