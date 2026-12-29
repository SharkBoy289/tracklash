import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { IncomingHttpHeaders, IncomingMessage } from "node:http";
import type { FastifyInstance } from "fastify";
import type { HostAccessStatus } from "@tracklash/protocol";
import { z } from "zod";
import { clientAddress, limitKey } from "./address.ts";
import { complain, note } from "./log.ts";
import { isPassword, type PasswordHash } from "./password.ts";
import { BoundedRateLimiter } from "./vendor/matah.ts";

const LOOPBACK_PEERS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
/** Any of these means a proxy passed the request on, so it came from elsewhere. */
const PROXY_HEADERS = ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", "x-real-ip", "forwarded", "via", "cf-connecting-ip", "fly-client-ip"];
const COOKIE = "__Host-tracklash";
const SESSION_MS = 7 * 86_400_000;
const MAX_WAITING = 4;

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
  /** Set: the game is on the internet, and only the password makes somebody the host. Unset: only this computer is the host. */
  publicUrl?: string | null;
  passwordHash?: PasswordHash | null;
  behindFly?: boolean;
  /** Everybody may open rooms. There is no Spotify account to protect. */
  demo?: boolean;
  now?: () => number;
}

/** Decides who is the host. */
export class HostAccess {
  /** Not `now`, which tests move: these limits run on their own steady clock. */
  private perAddress = new BoundedRateLimiter(5, 1 / 60, 10_000, 3_600_000);
  private signedOut = new Map<string, number>();
  private checking: Promise<unknown> = Promise.resolve();
  private waiting = 0;
  private now: () => number;
  readonly origin: string | null;

  constructor(private options: HostAccessOptions = {}) {
    this.origin = options.publicUrl ?? null;
    this.now = options.now ?? Date.now;
  }

  address(req: Asker): string {
    return clientAddress(req.socket.remoteAddress, req.headers, this.options.behindFly ?? false);
  }

  /** Null when the request may go ahead, otherwise what to answer. */
  refusal(req: Asker): { code: number; error: string } | null {
    if (!this.origin) return fromHostComputer(req) ? null : { code: 403, error: "Only the computer running the game can do this." };
    const foreign = this.foreign(req);
    if (foreign) return foreign;
    return this.session(req.headers) ? null : { code: 401, error: "Sign in as the host first." };
  }

  /** Other websites can make a browser send requests here. Browsers always say where a POST comes from. */
  foreign(req: Asker): { code: number; error: string } | null {
    const { origin } = req.headers;
    const ours = origin === this.origin || (origin === undefined && req.method === "GET");
    return ours ? null : { code: 403, error: "That request came from another website." };
  }

  /** At home anybody in the room may open one. On the internet that would let strangers use the server. */
  mayOpenRoom(req: Asker): boolean {
    return !this.origin || (req.headers.origin === this.origin && (this.options.demo === true || this.session(req.headers) !== null));
  }

  /** The id of the signed-in host's session, or null. */
  session(headers: IncomingHttpHeaders): string | null {
    const { passwordHash } = this.options;
    if (!this.origin || !passwordHash) return null;
    const value = headers.cookie?.split(/;\s*/).find((c) => c.startsWith(`${COOKIE}=`))?.slice(COOKIE.length + 1);
    const m = /^([\w-]{22})\.(\d{1,15})\.([\w-]{43})$/.exec(value ?? "");
    if (!m) return null;
    const [, id, expires, seal] = m as unknown as [string, string, string, string];
    if (!timingSafeEqual(this.seal(id, expires, passwordHash), Buffer.from(seal, "base64url"))) return null;
    return Number(expires) > this.now() && !this.signedOut.has(id) ? id : null;
  }

  status(req: Asker): HostAccessStatus {
    return { needed: this.origin !== null && !this.options.demo, ready: this.options.passwordHash != null, signedIn: this.session(req.headers) !== null, yourAddress: this.address(req) };
  }

  /** The cookie to set, or why not. */
  async signIn(password: string, address: string): Promise<{ cookie: string } | { code: number; error: string }> {
    const { passwordHash } = this.options;
    if (!this.origin || !passwordHash) return { code: 403, error: "Signing in is switched off. The server has no host password." };
    // Checking a password is slow on purpose, so a crowd of guesses must not be able to line up either.
    if (this.waiting >= MAX_WAITING || !this.perAddress.take(limitKey(address))) {
      note("sign-in slowed down");
      return { code: 429, error: "Too many tries. Wait a minute." };
    }
    this.waiting++;
    const check = this.checking.then(() => isPassword(password, passwordHash));
    this.checking = check.catch(() => {});
    const right = await check.finally(() => this.waiting--);
    note(right ? "host signed in" : "wrong host password");
    if (!right) return { code: 401, error: "That's not the password." };
    const id = randomBytes(16).toString("base64url");
    const expires = String(this.now() + SESSION_MS);
    return { cookie: this.cookie(`${id}.${expires}.${this.seal(id, expires, passwordHash).toString("base64url")}`, SESSION_MS / 1000) };
  }

  signOut(headers: IncomingHttpHeaders): string {
    const id = this.session(headers);
    for (const [old, until] of this.signedOut) if (until <= this.now()) this.signedOut.delete(old);
    if (id) this.signedOut.set(id, this.now() + SESSION_MS);
    return this.cookie("", 0);
  }

  /** Lax, not Strict: the browser comes back from Spotify's login through a link on another site. */
  private cookie(value: string, maxAge: number): string {
    return `${COOKIE}=${value}; Path=/; Max-Age=${maxAge}; HttpOnly; Secure; SameSite=Lax`;
  }
  /** Sealed instead of remembered, so a restart mid-game doesn't sign the TV out. A new password ends every session. */
  private seal(id: string, expires: string, hash: PasswordHash): Buffer {
    return createHmac("sha256", hash.key).update(`tracklash-host-session.${id}.${expires}`).digest();
  }
}

const signInBody = z.object({ password: z.string().min(1).max(200) });

export function sessionRoutes(app: FastifyInstance, access: HostAccess) {
  app.register(async (api) => {
    api.addHook("onRequest", async (_req, reply) => void reply.header("cache-control", "no-store"));
    api.get("/", async (req) => access.status(req.raw));
    api.post("/", async (req, reply) => {
      const foreign = access.foreign(req.raw);
      if (foreign) return reply.code(foreign.code).send({ error: foreign.error });
      const body = signInBody.safeParse(req.body);
      if (!body.success) return reply.code(400).send({ error: "Type the password." });
      const result = await access.signIn(body.data.password, access.address(req.raw)).catch((e: unknown) => {
        complain("sign-in failed", e);
        return { code: 500, error: "Signing in didn't work. Try again." };
      });
      if ("error" in result) return reply.code(result.code).send({ error: result.error });
      return reply.header("set-cookie", result.cookie).send({ ok: true });
    });
    api.post("/end", async (req, reply) => {
      const foreign = access.foreign(req.raw);
      if (foreign) return reply.code(foreign.code).send({ error: foreign.error });
      return reply.header("set-cookie", access.signOut(req.headers)).send({ ok: true });
    });
  }, { prefix: "/api/host/session" });
}
