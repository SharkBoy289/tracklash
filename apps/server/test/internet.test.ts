import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { HostMusic } from "../src/host-music.ts";
import { hashPassword, parsePasswordHash, type PasswordHash } from "../src/password.ts";
import { startServer } from "./harness.ts";

const PUBLIC = "https://game.example.com";
const PASSWORD = "correct horse battery";
const CLIENT = "0123456789abcdef0123456789abcdef";
const FLY = "172.16.0.5";
let passwordHash: PasswordHash;
let dataDir: string;
let music: HostMusic;
let h: Awaited<ReturnType<typeof startServer>>;
let revoked: boolean;
let tokenSeconds: number;

const spotify = (async (input: string) => {
  if (new URL(input).href !== "https://accounts.spotify.com/api/token") throw new Error(`unexpected call to ${input}`);
  return revoked ? Response.json({ error: "invalid_grant" }, { status: 400 }) : Response.json({ access_token: "secret-access", refresh_token: "secret-refresh", expires_in: tokenSeconds, scope: "" });
}) as typeof fetch;

beforeAll(async () => void (passwordHash = parsePasswordHash(await hashPassword(PASSWORD))));
beforeEach(async () => {
  revoked = false;
  tokenSeconds = 3600;
  dataDir = await mkdtemp(join(tmpdir(), "tracklash-"));
  music = await HostMusic.open({ dataDir, fetch: spotify, publicUrl: PUBLIC });
  h = await startServer(music, undefined, { publicUrl: PUBLIC, passwordHash, behindFly: true });
});
afterEach(async () => {
  vi.restoreAllMocks();
  await h.close();
  music.close();
  await rm(dataDir, { recursive: true });
});

type Headers = Record<string, string>;
/** A request as Fly's proxy passes it on. */
const ask = (method: "GET" | "POST", url: string, headers: Headers = {}, payload: object = {}, remoteAddress = FLY) =>
  h.inject({ method, url, remoteAddress, headers: { host: "game.example.com", "fly-client-ip": "203.0.113.9", ...(method === "POST" ? { origin: PUBLIC } : {}), ...headers }, ...(method === "POST" ? { payload } : {}) });
const signIn = async (headers: Headers = {}, password = PASSWORD) => ask("POST", "/api/host/session", headers, { password });
async function hostCookie(): Promise<string> {
  const reply = await signIn();
  expect(reply.statusCode).toBe(200);
  return String(reply.headers["set-cookie"]).split(";")[0]!;
}
const HOST_ROUTES = [["GET", ""], ["GET", "/login"], ["GET", "/callback?code=a&state=b"], ["POST", "/client"], ["POST", "/token"], ["POST", "/devices"], ["POST", "/output"], ["POST", "/disconnect"], ["POST", "/test"], ["POST", "/test/stop"]] as const;

describe("a stranger on the internet", () => {
  it("can't read or change anything about Spotify, from anywhere and with any header", async () => {
    const cookie = await hostCookie();
    await ask("POST", "/api/host/spotify/client", { cookie }, { clientId: CLIENT });
    const before = await music.status();
    const forged = `${cookie.slice(0, -4)}AAAA`;
    const older = cookie.replace(/\.(\d+)\./, (_, t: string) => `.${Number(t) + 1}.`);
    for (const [method, path] of HOST_ROUTES) {
      for (const [headers, peer] of [
        [{}, FLY],
        [{ cookie: forged }, FLY],
        [{ cookie: older }, FLY],
        [{ cookie: "__Host-tracklash=x" }, FLY],
        // Pretending to be the host's own computer, or a proxy on the same machine that forgot to say so.
        [{ host: "127.0.0.1:3100", origin: "http://127.0.0.1:3100" }, "127.0.0.1"],
        [{ host: "127.0.0.1:3100" }, "127.0.0.1"],
      ] as const) {
        const reply = await ask(method, `/api/host/spotify${path}`, headers, { clientId: "f".repeat(32), id: "x", name: "x" }, peer);
        expect([401, 403], `${method} ${path} ${JSON.stringify(headers)}`).toContain(reply.statusCode);
        expect(Object.keys(reply.json())).toEqual(["error"]);
      }
    }
    expect(await music.status()).toEqual(before);
  });

  it("can't open a room, but can join one the host opened", async () => {
    expect(await h.connect().emitWithAck("tv:create")).toEqual({ ok: false, error: "host_only" });
    const cookie = await hostCookie();
    // Another website can't use the host's browser for it either.
    expect(await h.connect({}, { cookie, origin: "https://evil.example" }).emitWithAck("tv:create")).toEqual({ ok: false, error: "host_only" });
    const room = await h.connect({}, { cookie, origin: PUBLIC }).emitWithAck("tv:create");
    if (!room.ok) throw new Error(room.error);
    await h.joinAs(room.data.code, "Ana");
  });

  it("learns only two harmless things from the health check", async () => {
    expect((await ask("GET", "/healthz")).json()).toEqual({ ok: true, busy: false, spotify: "practice" });
    expect((await ask("GET", "/api/config")).json()).toMatchObject({ publicUrl: PUBLIC, lanAddress: null });
  });
});

describe("signing in as the host", () => {
  it("sets a cookie scripts can't read, which works until signing out", async () => {
    const reply = await signIn();
    expect(reply.headers["set-cookie"]).toMatch(/^__Host-tracklash=[\w.-]+; Path=\/; Max-Age=604800; HttpOnly; Secure; SameSite=Lax$/);
    const cookie = String(reply.headers["set-cookie"]).split(";")[0]!;
    expect((await ask("GET", "/api/host/session", { cookie })).json()).toEqual({ needed: true, ready: true, signedIn: true, yourAddress: "203.0.113.9" });
    expect((await ask("GET", "/api/host/spotify", { cookie })).statusCode).toBe(200);
    expect((await ask("POST", "/api/host/session/end", { cookie })).statusCode).toBe(200);
    expect((await ask("GET", "/api/host/spotify", { cookie })).statusCode).toBe(401);
  });

  it("runs out after a week, and ends everywhere with a new password", async () => {
    const cookie = await hostCookie();
    h.clock.advance(7 * 86_400_000 - 1);
    expect((await ask("GET", "/api/host/spotify", { cookie })).statusCode).toBe(200);
    const other = await startServer(music, undefined, { publicUrl: PUBLIC, passwordHash: parsePasswordHash(await hashPassword(PASSWORD)) });
    expect((await other.inject({ url: "/api/host/spotify", headers: { cookie } })).statusCode).toBe(401);
    await other.close();
    h.clock.advance(1);
    expect((await ask("GET", "/api/host/spotify", { cookie })).statusCode).toBe(401);
  });

  it("refuses POSTs from other websites, even with the host's cookie", async () => {
    const cookie = await hostCookie();
    for (const origin of ["https://evil.example", "null", `${PUBLIC}.evil.example`, "http://game.example.com"]) {
      expect((await ask("POST", "/api/host/spotify/disconnect", { cookie, origin })).statusCode, origin).toBe(403);
      expect((await signIn({ origin })).statusCode, origin).toBe(403);
    }
    const silent = await h.inject({ method: "POST", url: "/api/host/spotify/disconnect", remoteAddress: FLY, headers: { cookie } });
    expect(silent.statusCode).toBe(403);
  });

  it("slows down guessing per real address, whatever else the guesser claims", async () => {
    const guess = (headers: Headers) => signIn(headers, "wrong password");
    for (let i = 0; i < 5; i++) expect((await guess({ "x-forwarded-for": `198.51.100.${i}` })).statusCode).toBe(401);
    expect((await guess({ "x-forwarded-for": "198.51.100.99" })).statusCode).toBe(429);
    // Even the right password has to wait, or guessing would still pay off.
    expect((await signIn()).statusCode).toBe(429);
    expect((await signIn({ "fly-client-ip": "203.0.113.10" })).statusCode).toBe(200);
  });

  it("is impossible without a password on the server", async () => {
    const other = await startServer(music, undefined, { publicUrl: PUBLIC });
    const headers = { origin: PUBLIC };
    expect((await other.inject({ method: "POST", url: "/api/host/session", headers, payload: { password: PASSWORD } })).statusCode).toBe(403);
    expect((await other.inject({ url: "/api/host/spotify", headers: { host: "127.0.0.1" } })).statusCode).toBe(401);
    expect(await other.connect({}, headers).emitWithAck("tv:create")).toEqual({ ok: false, error: "host_only" });
    await other.close();
  });
});

describe("the limits on room codes", () => {
  const tries = async (server: typeof h, headers: (i: number) => Headers) => {
    const errors = new Set<string>();
    for (let i = 0; i < 45; i++) {
      const c = server.connect({}, headers(i));
      const reply = await c.emitWithAck("player:join", { code: "ZZZZ", name: "x" });
      if (!reply.ok) errors.add(reply.error);
      c.disconnect();
    }
    return errors;
  };
  it("can't be dodged by claiming other addresses, at home or on Fly", async () => {
    // These tests connect from 127.0.0.1, which is not Fly's proxy, so nothing they claim counts.
    const claim = (i: number) => ({ "fly-client-ip": `203.0.113.${i}`, "x-forwarded-for": `203.0.113.${i}`, "x-real-ip": `203.0.113.${i}` });
    expect(await tries(h, claim)).toContain("slow_down");
    const home = await startServer();
    expect(await tries(home, claim)).toContain("slow_down");
    await home.close();
  });
});

describe("connecting Spotify on the internet", () => {
  const start = async (cookie: string, headers: Headers = {}) => {
    const reply = await ask("GET", "/api/host/spotify/login", { cookie, ...headers });
    return new URL(String(reply.headers.location), PUBLIC);
  };
  const finish = (cookie: string, state: string) => ask("GET", `/api/host/spotify/callback?code=secret-code&state=${state}`, { cookie, "sec-fetch-site": "cross-site" });

  it("comes back to the public address, and only for the host who started it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const cookie = await hostCookie();
    await ask("POST", "/api/host/spotify/client", { cookie }, { clientId: CLIENT });
    const url = await start(cookie);
    expect(url.searchParams.get("redirect_uri")).toBe(`${PUBLIC}/api/host/spotify/callback`);
    const state = url.searchParams.get("state")!;

    const otherSession = await hostCookie();
    expect((await finish(otherSession, state)).headers.location).toBe("/tv?spotify=failed");
    expect((await finish(cookie, "forged")).headers.location).toBe("/tv?spotify=failed");
    expect(await music.status()).toMatchObject({ connected: false });

    expect((await finish(cookie, state)).headers.location).toBe("/tv");
    expect(await music.status()).toMatchObject({ mode: "spotify", connected: true });
    expect(await readFile(join(dataDir, "login.json"), "utf8")).not.toContain("secret-");
    expect((await finish(cookie, state)).headers.location).toBe("/tv?spotify=failed");
    // Mid-game the login runs in its own tab, and must not land on a second TV page.
    const tab = await ask("GET", "/api/host/spotify/login?tab=1", { cookie });
    const tabState = new URL(String(tab.headers.location)).searchParams.get("state")!;
    expect((await finish(cookie, tabState)).headers.location).toBe("/api/host/spotify/done");
    expect((await start(cookie, { "sec-fetch-site": "cross-site" })).pathname).toBe("/tv");
  });

  it("reports the login's health: a colour for everybody, the days for the host", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    tokenSeconds = 1;
    const cookie = await hostCookie();
    await ask("POST", "/api/host/spotify/client", { cookie }, { clientId: CLIENT });
    await finish(cookie, (await start(cookie)).searchParams.get("state")!);
    expect((await ask("GET", "/healthz")).json()).toEqual({ ok: true, busy: false, spotify: "ok" });
    expect((await ask("GET", "/healthz", { cookie })).json()).toMatchObject({ spotify: "ok", daysLeft: 179 });

    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 167 * 86_400_000 });
    expect((await ask("GET", "/healthz")).json()).toMatchObject({ spotify: "renew_soon" });
    revoked = true;
    await music.checkLogin();
    vi.useRealTimers();
    const sick = await ask("GET", "/healthz");
    expect(sick.statusCode).toBe(200);
    expect(sick.json()).toMatchObject({ spotify: "reconnect" });
  });
});

it("says it is busy only while a game is on", async () => {
  const cookie = await hostCookie();
  const room = await h.connect({}, { cookie, origin: PUBLIC }).emitWithAck("tv:create");
  if (!room.ok) throw new Error(room.error);
  const phones = [];
  for (const name of ["Ana", "Bo", "Cy"]) phones.push((await h.joinAs(room.data.code, name)).phone);
  const busy = async () => (await ask("GET", "/healthz")).json().busy as boolean;
  expect(await busy()).toBe(false);
  await phones[0]!.emitWithAck("player:start");
  expect(await busy()).toBe(true);
});
