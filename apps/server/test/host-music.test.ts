import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { HostMusicStatus } from "@tracklash/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HostMusic } from "../src/host-music.ts";
import { startServer, type Client } from "./harness.ts";

const CLIENT = "0123456789abcdef0123456789abcdef";
const id = (n: number) => String(n).padStart(22, "A");
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** A pretend Spotify: one account, one player, and any search finds three songs. Nothing leaves the test. */
function pretendSpotify() {
  const state = { playing: null as string | null, device: null as string | null, position: 0, played: [] as string[], revoked: false, songs: 0 };
  const track = (n: number, name: string) => ({ uri: `spotify:track:${id(n)}`, name, duration_ms: 200_000, artists: [{ name: `Artist ${n}` }] });
  const fetcher = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    if (url.href === "https://accounts.spotify.com/api/token") {
      return state.revoked ? json({ error: "invalid_grant" }, 400) : json({ access_token: "secret-access", refresh_token: "secret-refresh", expires_in: 3600, scope: "" });
    }
    if (new Headers(init.headers).get("authorization") !== "Bearer secret-access") return json({ error: { status: 401, message: "no" } }, 401);
    if (state.revoked) return json({ error: { status: 401, message: "no" } }, 401);
    switch (`${init.method ?? "GET"} ${url.pathname}`) {
      case "GET /v1/search": return json({ tracks: { items: [0, 1, 2].map(() => track(++state.songs, `${url.searchParams.get("q")} ${state.songs}`)) } });
      case "GET /v1/me/player/devices": return json({ devices: [{ id: "tv", name: "Living Room", type: "TV", is_active: false, is_restricted: false }] });
      case "PUT /v1/me/player/play": {
        const body = JSON.parse(String(init.body)) as { uris: string[]; position_ms: number };
        Object.assign(state, { playing: body.uris[0], position: body.position_ms, device: url.searchParams.get("device_id") });
        state.played.push(body.uris[0]!);
        return new Response(null, { status: 204 });
      }
      case "PUT /v1/me/player/pause":
        state.playing = null;
        return new Response(null, { status: 204 });
      case "GET /v1/me/player": return json({ is_playing: state.playing !== null, progress_ms: state.position, item: state.playing && { uri: state.playing }, device: { id: state.device } });
    }
    if (url.pathname === `/v1/tracks/${id(7)}`) return json(track(7, "Linked"));
    if (url.pathname === `/v1/tracks/${id(8)}`) return json({ ...track(8, "Blocked here"), is_playable: false });
    if (url.pathname.startsWith("/v1/tracks/")) return json({ error: { status: 404, message: "no" } }, 404);
    throw new Error(`unexpected call to ${init.method} ${url}`);
  }) as typeof fetch;
  return { state, fetcher };
}
async function freePort() {
  const s = createServer().listen(0, "127.0.0.1");
  await new Promise((r) => s.once("listening", r));
  const { port } = s.address() as AddressInfo;
  await new Promise((r) => s.close(r));
  return port;
}

let dataDir: string;
let music: HostMusic;
let spotify: ReturnType<typeof pretendSpotify>;
let h: Awaited<ReturnType<typeof startServer>>;
let redirectUri: string;
beforeEach(async () => {
  dataDir = await mkdtemp(join(tmpdir(), "tracklash-"));
  spotify = pretendSpotify();
  redirectUri = `http://127.0.0.1:${await freePort()}/callback`;
  music = await HostMusic.open({ dataDir, fetch: spotify.fetcher, redirectUri });
  h = await startServer(music);
});
afterEach(async () => {
  vi.restoreAllMocks();
  await h.close();
  music.close();
  await rm(dataDir, { recursive: true });
});

const post = (path: string, body: unknown = {}, headers: Record<string, string> = {}) =>
  fetch(`${h.url}/api/host/spotify${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: JSON.stringify(body) });
const status = async () => (await (await fetch(`${h.url}/api/host/spotify`)).json()) as HostMusicStatus;

/** The clicks a host makes, with the visit to spotify.com replaced by its redirect. */
async function connect() {
  expect((await post("/client", { clientId: CLIENT })).status).toBe(200);
  const login = await fetch(`${h.url}/api/host/spotify/login`, { redirect: "manual" });
  const authorize = new URL(login.headers.get("location")!);
  expect(authorize.origin + authorize.pathname).toBe("https://accounts.spotify.com/authorize");
  expect(authorize.searchParams.get("client_id")).toBe(CLIENT);
  return fetch(`${redirectUri}?code=abc&state=${authorize.searchParams.get("state")}`, { redirect: "manual" });
}
async function party(names: string[]) {
  const { tv, session } = await h.openTv();
  const phones: Client[] = [];
  for (const n of names) phones.push((await h.joinAs(session.code, n)).phone);
  return { tv, phones };
}
async function reach(phase: string, screen: Client) {
  await vi.waitFor(() => {
    if (screen.view?.phase === phase) return;
    h.clock.advance(1000);
    throw new Error(`waiting for ${phase}, at ${screen.view?.phase}`);
  }, { timeout: 5000, interval: 2 });
}

describe("connecting the host's Spotify", () => {
  it("starts in practice mode, logs in, and remembers the login after a restart", async () => {
    expect(await status()).toMatchObject({ mode: "fake", hasClientId: false, connected: false });
    const back = await connect();
    expect(back.headers.get("location")).toBe(`${h.url}/tv`);
    expect(await status()).toMatchObject({ mode: "spotify", connected: true, output: null });
    // The one-time login listener is gone.
    await expect(fetch(redirectUri)).rejects.toThrow();

    const again = await HostMusic.open({ dataDir, fetch: spotify.fetcher, redirectUri });
    expect(await again.status()).toMatchObject({ mode: "spotify", connected: true });
    for (const file of ["login.json", "key", "spotify.json"]) {
      expect((await stat(join(dataDir, file))).mode & 0o077, `${file} is private`).toBe(0);
      expect(await readFile(join(dataDir, file), "utf8")).not.toContain("secret-");
    }
  });

  it("after a crash mid-song, silences the speaker and still knows which one it was", async () => {
    const savePath = join(dataDir, "rooms.json");
    await connect();
    await h.close();
    h = await startServer(music, savePath);
    expect((await post("/output", { id: "tv", name: "Living Room" })).status).toBe(200);
    const { tv, phones } = await party(["Ana", "Bo", "Cy"]);
    await phones[0]!.emitWithAck("player:start");
    await reach("pick", tv);
    for (const [i, p] of phones.entries()) {
      const found = await p.emitWithAck("player:search", { query: `tune ${i}` });
      if (found.ok) await p.emitWithAck("player:pick", { uri: found.data[0]!.uri });
    }
    await reach("listen", tv);
    await vi.waitFor(() => {
      if (!spotify.state.playing) h.clock.advance(500);
      expect(spotify.state.playing).not.toBeNull();
    });
    const left = await vi.waitFor(async () => {
      const text = await readFile(savePath, "utf8");
      expect(JSON.parse(text).rooms[0].state.game.listen.stage).toBe("clip");
      return text;
    });
    await writeFile(`${savePath}.crash`, left);

    const again = await HostMusic.open({ dataDir, fetch: spotify.fetcher, redirectUri });
    const second = await startServer(again, `${savePath}.crash`);
    await vi.waitFor(() => expect(spotify.state.playing).toBeNull());
    expect(await again.status()).toMatchObject({ connected: true, output: { id: "tv", name: "Living Room" } });
    await second.close();
  });

  it("goes back to the TV page with an error when the login fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await post("/client", { clientId: CLIENT });
    await fetch(`${h.url}/api/host/spotify/login`, { redirect: "manual" });
    const back = await fetch(`${redirectUri}?code=abc&state=forged`, { redirect: "manual" });
    expect(back.headers.get("location")).toBe(`${h.url}/tv?spotify=failed`);
    expect(await status()).toMatchObject({ mode: "fake", connected: false });
  });

  it("answers only the host's own computer", async () => {
    await connect();
    // fetch() can't set Host, so ask the server directly.
    const ask = (headers: Record<string, string>, remoteAddress = "127.0.0.1") =>
      h.inject({ method: "POST", url: "/api/host/spotify/token", headers: { host: "127.0.0.1:3100", ...headers }, payload: {}, remoteAddress });
    expect((await ask({})).json()).toEqual({ token: "secret-access" });
    expect((await ask({}, "192.168.1.20")).statusCode).toBe(403);
    expect((await ask({ host: "192.168.1.5:3100" })).statusCode).toBe(403);
    expect((await ask({ host: "evil.example" })).statusCode).toBe(403);
    expect((await ask({ origin: "https://evil.example" })).statusCode).toBe(403);
    expect((await ask({ "x-forwarded-for": "203.0.113.9" })).statusCode).toBe(403);
  });
});

describe("a game on Spotify", () => {
  it("searches, plays each pick on the chosen device, and lets only one room play", async () => {
    await connect();
    await post("/output", { id: "tv", name: "Living Room" });
    const one = await party(["Ana", "Bo", "Cy"]);
    const two = await party(["Dee", "Eli", "Fay"]);
    expect(await one.phones[0]!.emitWithAck("player:start")).toMatchObject({ ok: true });
    expect(await two.phones[0]!.emitWithAck("player:start")).toEqual({ ok: false, error: "music_busy" });
    await reach("pick", one.tv);
    const picked: string[] = [];
    for (const [i, p] of one.phones.entries()) {
      const found = await p.emitWithAck("player:search", { query: `tune ${i}` });
      if (!found.ok) throw new Error(found.error);
      expect(found.data[0]!.uri).toMatch(/^spotify:track:/);
      picked.push(found.data[0]!.uri);
      expect(await p.emitWithAck("player:pick", { uri: found.data[0]!.uri })).toMatchObject({ ok: true });
    }
    await reach("vote", one.tv);
    await vi.waitFor(() => expect(spotify.state.played.toSorted()).toEqual(picked.toSorted()));
    expect(spotify.state.device).toBe("tv");
    await vi.waitFor(() => expect(spotify.state.playing).toBeNull());
  });

  it("picks from a pasted link, and says what's wrong with the ones it can't use", async () => {
    await connect();
    const { tv, phones } = await party(["Ana", "Bo", "Cy"]);
    await phones[0]!.emitWithAck("player:start");
    await reach("pick", tv);
    const search = (query: string) => phones[0]!.emitWithAck("player:search", { query });
    const share = `Here's a song for you… Linked by Artist 7\nhttps://open.spotify.com/track/${id(7)}?si=abc123&context=spotify%3Aplaylist%3A${id(1)}`;
    const found = await search(share);
    expect(found).toMatchObject({ ok: true, data: [{ title: "Linked", uri: `spotify:track:${id(7)}` }] });
    for (const [link, error] of [
      [`https://open.spotify.com/episode/${id(7)}`, "not_a_song"],
      [`https://open.spotify.com/playlist/${id(7)}`, "not_a_song"],
      ["https://music.apple.com/us/song/1", "not_spotify_link"],
      [`https://open.spotify.com/track/${id(8)}`, "song_not_found"],
      [`https://open.spotify.com/track/${id(9)}`, "song_not_found"],
    ] as const) {
      expect(await search(link), link).toEqual({ ok: false, error });
    }
    expect(await phones[0]!.emitWithAck("player:pick", { uri: `spotify:track:${id(7)}` })).toMatchObject({ ok: true });
  });

  it("says the music is down when the login dies, instead of faking it", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    await connect();
    const { tv, phones } = await party(["Ana", "Bo", "Cy"]);
    await phones[0]!.emitWithAck("player:start");
    await reach("pick", tv);
    spotify.state.revoked = true;
    expect(await phones[1]!.emitWithAck("player:search", { query: "anything" })).toEqual({ ok: false, error: "music_down" });
    expect(await status()).toMatchObject({ mode: "spotify", connected: false });
  });
});
