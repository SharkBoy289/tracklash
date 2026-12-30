import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostMusicStatus, Session } from "@tracklash/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startServer, type Client } from "./harness.ts";
import { CLIENT, pretendAccounts } from "./pretend-spotify.ts";

const PUBLIC = "https://game.example.com";
const FLY = "172.16.0.5";
const DAY = 86_400_000;
type Server = Awaited<ReturnType<typeof startServer>>;
let dataDir: string;
let spotify: ReturnType<typeof pretendAccounts>;
let servers: Server[];
let h: Server;

const start = async (savePath?: string) => {
  const server = await startServer(undefined, savePath, { publicUrl: PUBLIC, behindFly: true, online: { dataDir, clientId: CLIENT, key: Buffer.alloc(32, 7), fetch: spotify.fetcher, findForMs: 0, testClipMs: 200 } });
  servers.push(server);
  return server;
};
beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  dataDir = await mkdtemp(join(tmpdir(), "tracklash-"));
  spotify = pretendAccounts();
  servers = [];
  h = await start();
});
afterEach(async () => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  await Promise.all(servers.map((s) => s.close()));
  await rm(dataDir, { recursive: true });
});

type Headers = Record<string, string>;
/** A request as Fly's proxy passes it on. */
const ask = (method: "GET" | "POST", url: string, headers: Headers = {}, payload: object = {}, remoteAddress = FLY) =>
  h.inject({ method, url, remoteAddress, headers: { host: "game.example.com", "fly-client-ip": "203.0.113.9", ...(method === "POST" ? { origin: PUBLIC } : {}), ...headers }, ...(method === "POST" ? { payload } : {}) });
const spot = (method: "GET" | "POST", path: string, cookie: string, payload?: object) => ask(method, `/api/host/spotify${path}`, { cookie }, payload);
const status = async (cookie: string) => (await spot("GET", "", cookie)).json() as HostMusicStatus;

/** Clicks "Connect Spotify". Returns this browser's cookie and what Spotify would send back. */
async function startLogin(headers: Headers = {}, path = "/login") {
  const reply = await ask("GET", `/api/host/spotify${path}`, headers);
  const url = new URL(String(reply.headers.location), PUBLIC);
  return { url, state: url.searchParams.get("state") ?? "", cookie: String(reply.headers["set-cookie"] ?? "").split(";")[0]!, setCookie: reply.headers["set-cookie"] };
}
const finish = async (cookie: string, state: string, account: string) =>
  String((await ask("GET", `/api/host/spotify/callback?code=${account}&state=${state}`, { cookie, "sec-fetch-site": "cross-site" })).headers.location);
async function connectAs(account: string, headers: Headers = {}): Promise<string> {
  const { cookie, state } = await startLogin(headers);
  expect(await finish(cookie, state, account)).toBe("/tv");
  return cookie;
}
const screen = (cookie: string, origin = PUBLIC) => h.connect({}, { cookie, origin });
async function openRoom(cookie: string) {
  const tv = screen(cookie);
  const reply = await tv.emitWithAck("tv:create");
  if (!reply.ok) throw new Error(reply.error);
  return { tv, session: reply.data };
}
async function party(cookie: string) {
  await spot("POST", "/output", cookie, { id: "tv", name: "Living Room" });
  const { tv, session } = await openRoom(cookie);
  const phones: Client[] = [];
  for (const name of ["Ana", "Bo", "Cy"]) phones.push((await h.joinAs(session.code, name)).phone);
  return { tv, session, phones };
}
async function reach(tv: Client, phase: string, stage?: string) {
  await vi.waitFor(() => {
    if (tv.view?.phase === phase && (!stage || tv.view.playing?.stage === stage)) return;
    h.clock.advance(500);
    throw new Error(`waiting for ${phase}, at ${tv.view?.phase} ${tv.view?.paused ?? ""}`);
  }, { timeout: 8000, interval: 5 });
}
async function pickAll(phones: Client[], words: string) {
  for (const [i, p] of phones.entries()) {
    const found = await p.emitWithAck("player:search", { query: `${words} ${i}` });
    if (!found.ok) throw new Error(found.error);
    expect(found.data[0]!.title).toContain(words);
    expect(await p.emitWithAck("player:pick", { uri: found.data[0]!.uri })).toMatchObject({ ok: true });
  }
}
const HOST_ROUTES = [["GET", ""], ["POST", "/token"], ["POST", "/devices"], ["POST", "/output"], ["POST", "/disconnect"], ["POST", "/test"], ["POST", "/test/stop"]] as const;

describe("a stranger on the internet", () => {
  it("can't read or change anything about a host's Spotify, from anywhere and with any header", async () => {
    const cookie = await connectAs("ana");
    const before = await status(cookie);
    const forged = `${cookie.slice(0, -4)}AAAA`;
    const older = cookie.replace(/\.(\d+)\./, (_, t: string) => `.${Number(t) + 1}.`);
    const other = cookie.replace(/=\w{4}/, "=0000");
    for (const [method, path] of HOST_ROUTES) {
      for (const [headers, peer] of [
        [{}, FLY],
        [{ cookie: forged }, FLY],
        [{ cookie: older }, FLY],
        [{ cookie: other }, FLY],
        [{ cookie: "__Host-tracklash=x" }, FLY],
        // Pretending to be the host's own computer, or a proxy on the same machine that forgot to say so.
        [{ host: "127.0.0.1:3100", origin: "http://127.0.0.1:3100" }, "127.0.0.1"],
        [{ host: "127.0.0.1:3100" }, "127.0.0.1"],
      ] as const) {
        const reply = await ask(method, `/api/host/spotify${path}`, headers, { id: "x", name: "x" }, peer);
        expect([401, 403], `${method} ${path} ${JSON.stringify(headers)}`).toContain(reply.statusCode);
        expect(Object.keys(reply.json())).toEqual(["error"]);
      }
    }
    expect(await status(cookie)).toEqual(before);
  });

  it("can't open a room, not even after starting a login, but can join one", async () => {
    expect(await h.connect().emitWithAck("tv:create")).toEqual({ ok: false, error: "host_only" });
    const { cookie } = await startLogin();
    expect(await screen(cookie).emitWithAck("tv:create")).toEqual({ ok: false, error: "host_only" });
    const ana = await connectAs("ana");
    // Another website can't use the host's browser for it either.
    expect(await screen(ana, "https://evil.example").emitWithAck("tv:create")).toEqual({ ok: false, error: "host_only" });
    await h.joinAs((await openRoom(ana)).session.code, "Bo");
  });

  it("can't swap the server's Spotify app", async () => {
    const cookie = await connectAs("ana");
    expect((await spot("POST", "/client", cookie, { clientId: "f".repeat(32) })).statusCode).toBe(404);
    expect(await status(cookie)).toMatchObject({ connected: true, ownClientId: false });
  });

  it("learns only two harmless things from the health check", async () => {
    expect((await ask("GET", "/healthz")).json()).toEqual({ ok: true, busy: false, spotify: "practice" });
    expect((await ask("GET", "/api/config")).json()).toMatchObject({ publicUrl: PUBLIC, lanAddress: null });
  });

  it("gets slowed down after many logins, per real address", async () => {
    for (let i = 0; i < 10; i++) expect((await startLogin({ "x-forwarded-for": `198.51.100.${i}` })).url.host).toBe("accounts.spotify.com");
    expect((await startLogin()).url.search).toBe("?spotify=failed");
    expect((await startLogin({ "fly-client-ip": "203.0.113.10" })).url.host).toBe("accounts.spotify.com");
  });
});

describe("connecting Spotify on the internet", () => {
  it("comes back to the public address, and only for the browser that started it", async () => {
    const { url, state, cookie, setCookie } = await startLogin();
    expect(url.searchParams.get("redirect_uri")).toBe(`${PUBLIC}/api/host/spotify/callback`);
    expect(url.searchParams.get("client_id")).toBe(CLIENT);
    expect(setCookie).toMatch(/^__Host-tracklash=[\w.-]+; Path=\/; Max-Age=2592000; HttpOnly; Secure; SameSite=Lax$/);

    // A stranger who got hold of the link gets nowhere, and doesn't use it up.
    expect(await finish("", state, "eve")).toBe("/tv?spotify=failed");
    const eve = (await startLogin()).cookie;
    expect(await finish(eve, state, "eve")).toContain("accounts.spotify.com");
    expect(await finish(eve, state, "eve")).toBe("/tv?spotify=failed");
    expect((await ask("GET", "/api/host/session", { cookie: eve })).json()).toEqual({ needed: true, connected: false, yourAddress: "203.0.113.9" });

    expect(await finish(cookie, state, "ana")).toBe("/tv");
    expect((await ask("GET", "/api/host/session", { cookie })).json()).toMatchObject({ connected: true });
    for (const file of await readdir(join(dataDir, "hosts"))) expect(await readFile(join(dataDir, "hosts", file), "utf8")).not.toMatch(/secret-|ana/);
    // Mid-game the login runs in its own tab, and must not land on a second TV page.
    const tab = await startLogin({ cookie }, "/login?tab=1");
    expect(await finish(tab.cookie, tab.state, "ana")).toBe("/api/host/spotify/done");
    expect((await startLogin({ cookie, "sec-fetch-site": "cross-site" })).url.pathname).toBe("/tv");
  });

  it("starts over by itself when the server went to sleep during the login", async () => {
    const { cookie, state } = await startLogin();
    h = await start();
    const again = new URL(await finish(cookie, state, "ana"));
    expect(again.host).toBe("accounts.spotify.com");
    expect(await finish(cookie, again.searchParams.get("state")!, "ana")).toBe("/tv");
  });

  it("tells somebody whose account isn't on the app's list, and keeps nothing of theirs", async () => {
    const { cookie, state } = await startLogin();
    expect(await finish(cookie, state, "guest")).toBe("/tv?spotify=not_invited");
    expect(await readdir(join(dataDir, "hosts"))).toEqual([]);
    expect(await screen(cookie).emitWithAck("tv:create")).toEqual({ ok: false, error: "host_only" });
  });

  it("refuses POSTs from other websites, even with the host's cookie", async () => {
    const cookie = await connectAs("ana");
    for (const origin of ["https://evil.example", "null", `${PUBLIC}.evil.example`, "http://game.example.com"])
      expect((await ask("POST", "/api/host/spotify/disconnect", { cookie, origin })).statusCode, origin).toBe(403);
    const silent = await h.inject({ method: "POST", url: "/api/host/spotify/disconnect", remoteAddress: FLY, headers: { cookie } });
    expect(silent.statusCode).toBe(403);
    expect(await status(cookie)).toMatchObject({ connected: true });
  });

  it("is over when the host disconnects, and after a month", async () => {
    const [ana, bo] = [await connectAs("ana"), await connectAs("bo")];
    await spot("POST", "/disconnect", ana);
    expect(await readdir(join(dataDir, "hosts"))).toHaveLength(1);
    expect(await screen(ana).emitWithAck("tv:create")).toEqual({ ok: false, error: "host_only" });
    expect(await status(bo)).toMatchObject({ connected: true });
    h.clock.advance(30 * DAY - 1);
    expect((await spot("GET", "", bo)).statusCode).toBe(200);
    h.clock.advance(1);
    expect((await spot("GET", "", bo)).statusCode).toBe(401);
    // No browser can use that login any more, so it doesn't stay on the server.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31 * DAY });
    await h.checkLogins();
    expect(await readdir(join(dataDir, "hosts"))).toEqual([]);
  });

  it("reports the login's health: a colour for everybody, the days for the host", async () => {
    spotify.login.seconds = 1;
    const cookie = await connectAs("ana");
    expect((await ask("GET", "/healthz")).json()).toEqual({ ok: true, busy: false, spotify: "ok" });
    expect((await ask("GET", "/healthz", { cookie })).json()).toMatchObject({ spotify: "ok", daysLeft: 179 });
    await openRoom(cookie);
    spotify.account("ana").state.revoked = true;
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + DAY });
    await h.checkLogins();
    const sick = await ask("GET", "/healthz");
    expect(sick.statusCode).toBe(200);
    expect(sick.json()).toMatchObject({ spotify: "reconnect" });
  });
});

describe("two hosts at the same time", () => {
  it("play different songs, each from their own account, and can't disturb each other", async () => {
    const [ana, bo] = [await connectAs("ana"), await connectAs("bo")];
    const one = await party(ana);
    const two = await party(bo);
    const [A, B] = [spotify.account("ana").state, spotify.account("bo").state];
    expect(await one.phones[0]!.emitWithAck("player:start")).toMatchObject({ ok: true });
    expect(await two.phones[0]!.emitWithAck("player:start")).toMatchObject({ ok: true });
    await reach(one.tv, "pick");
    await reach(two.tv, "pick");
    await pickAll(one.phones, "disco");
    // The same search in the other room is that host's own request.
    await pickAll(two.phones, "disco");
    expect(A.calls.filter((c) => c === "GET /search")).toHaveLength(3);
    expect(B.calls.filter((c) => c === "GET /search")).toHaveLength(3);
    await reach(one.tv, "listen", "clip");
    await reach(two.tv, "listen", "clip");
    await vi.waitFor(() => expect(A.playing && B.playing).toBeTruthy());

    // Each host reaches only their own token, even now.
    expect((await spot("POST", "/token", ana)).json()).toEqual({ token: "secret-access-ana" });
    expect((await spot("POST", "/token", bo)).json()).toEqual({ token: "secret-access-bo" });
    for (const c of [one.tv, two.tv, ...one.phones, ...two.phones]) expect(c.raw.join()).not.toMatch(/secret-|"host"/);

    // One pauses and disconnects. The other plays on.
    const playing = B.playing;
    await spot("POST", "/disconnect", ana);
    expect(A.playing).toBeNull();
    await vi.waitFor(() => expect(one.tv.view?.paused).toBe("login"));
    expect(B.playing).toBe(playing);
    expect(two.tv.view?.paused).toBeNull();

    // Connecting again in the same browser brings the music back to the same room.
    await connectAs("ana", { cookie: ana });
    await spot("POST", "/output", ana, { id: "tv", name: "Living Room" });
    await reach(two.tv, "winner");
    await vi.waitFor(() => expect(one.tv.view?.paused).not.toBe("login"));
    expect(A.overlaps + B.overlaps).toBe(0);
  }, 20_000);

  it("with one account between them have to take turns", async () => {
    const [laptop, tv] = [await connectAs("ana"), await connectAs("ana")];
    const one = await party(laptop);
    const two = await party(tv);
    await one.phones[0]!.emitWithAck("player:start");
    expect(await two.phones[0]!.emitWithAck("player:start")).toEqual({ ok: false, error: "music_busy" });
    expect((await spot("POST", "/test", tv)).statusCode).toBe(502);
    for (const c of [one.tv, ...one.phones]) c.disconnect();
    await vi.waitFor(async () => expect(await two.phones[0]!.emitWithAck("player:start")).toMatchObject({ ok: true }));
  });

  it("both get their own room, login and speaker back after a restart", async () => {
    const path = join(dataDir, "rooms.json");
    h = await start(path);
    const [ana, bo] = [await connectAs("ana"), await connectAs("bo")];
    const rooms: Session[] = [];
    for (const cookie of [ana, bo]) {
      const { session, phones, tv } = await party(cookie);
      await phones[0]!.emitWithAck("player:start");
      await reach(tv, "pick");
      rooms.push(session);
    }
    await h.stop();
    h = await start(path);
    for (const [i, cookie] of [ana, bo].entries()) {
      expect(await status(cookie)).toMatchObject({ connected: true, output: { id: "tv" } });
      const tv = screen(cookie);
      expect(await tv.emitWithAck("tv:resume", rooms[i]!)).toMatchObject({ ok: true });
      expect((await spot("POST", "/token", cookie)).json()).toEqual({ token: `secret-access-${["ana", "bo"][i]}` });
    }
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

it("says it is busy only while a game is on", async () => {
  const { phones } = await party(await connectAs("ana"));
  const busy = async () => (await ask("GET", "/healthz")).json().busy as boolean;
  expect(await busy()).toBe(false);
  await phones[0]!.emitWithAck("player:start");
  expect(await busy()).toBe(true);
});
