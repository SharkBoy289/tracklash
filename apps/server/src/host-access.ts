import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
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

export interface HostSession {
  id: string;
  /** Goes up when the host disconnects, so cookies from before that stay useless, also on a friend's TV. */
  epoch: number;
}
const LOGIN_COOKIE = "__Host-tracklash-login";

/** Tells hosts apart. On the internet a browser gets its cookie once Spotify has said whose account it is. */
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
  session(headers: IncomingHttpHeaders): HostSession | null {
    if (!this.origin || !this.key) return null;
    const m = /^(([0-9a-f]{32})\.(\d{1,9})\.(\d{1,15}))\.([\w-]{43})$/.exec(readCookie(headers, COOKIE));
    if (!m) return null;
    const [, sealed, id, epoch, expires, seal] = m as unknown as [string, string, string, string, string, string];
    if (!timingSafeEqual(this.seal(sealed), Buffer.from(seal, "base64url"))) return null;
    return Number(expires) > this.now() ? { id, epoch: Number(epoch) } : null;
  }

  /** Lasts a month from the last visit. */
  hostCookie({ id, epoch }: HostSession): string {
    const sealed = `${id}.${epoch}.${this.now() + SESSION_MS}`;
    return cookie(COOKIE, `${sealed}.${this.seal(sealed).toString("base64url")}`, SESSION_MS / 1000);
  }

  /** Ties a login to the browser that started it, so nobody can be logged in to somebody else's account through a link. */
  loginCookie(state: string, again: boolean): string {
    return cookie(LOGIN_COOKIE, `${again ? 1 : 0}${state}`, 600);
  }
  startedLogin(headers: IncomingHttpHeaders): { state: string; again: boolean } {
    const value = readCookie(headers, LOGIN_COOKIE);
    return { state: value.slice(1), again: value.startsWith("1") };
  }

  /** The same account is always the same host. The name itself is never stored. */
  hostId(account: string): string {
    return createHmac("sha256", this.key!).update(`account.${account}`).digest("hex").slice(0, 32);
  }
  /** Sealed instead of remembered, so a restart mid-game doesn't turn the TV into a stranger. */
  private seal(text: string): Buffer {
    return createHmac("sha256", this.key!).update(`session.${text}`).digest();
  }
}

const readCookie = (headers: IncomingHttpHeaders, name: string) => headers.cookie?.split(/;\s*/).find((c) => c.startsWith(`${name}=`))?.slice(name.length + 1) ?? "";
/** Lax, not Strict: the browser comes back from Spotify's login through a link on another site. */
const cookie = (name: string, value: string, seconds: number) => `${name}=${value}; Path=/; Max-Age=${seconds}; HttpOnly; Secure; SameSite=Lax`;
