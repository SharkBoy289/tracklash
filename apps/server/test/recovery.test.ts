import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACK_MS } from "@tracklash/core";
import type { HostMusicStatus, RoomView, Session } from "@tracklash/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HostMusic } from "../src/host-music.ts";
import { startServer, type Client } from "./harness.ts";
import { CLIENT, pretendSpotify } from "./pretend-spotify.ts";

const LIVING_ROOM = { id: "tv", name: "Living Room" };
const THIS_SCREEN = { id: "tab-1", name: "Tracklash TV", thisScreen: true };

let dataDir: string;
let music: HostMusic;
let spotify: ReturnType<typeof pretendSpotify>;
let h: Awaited<ReturnType<typeof startServer>>;
let redirectUri: string;
let tv: Client;
let tvSeat: Session;
let phones: Client[];
let vipSeat: Session;

beforeEach(async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  dataDir = await mkdtemp(join(tmpdir(), "tracklash-"));
  spotify = pretendSpotify();
  const probe = createServer().listen(0, "127.0.0.1");
  await new Promise((r) => probe.once("listening", r));
  redirectUri = `http://127.0.0.1:${(probe.address() as AddressInfo).port}/callback`;
  await new Promise((r) => probe.close(r));
  music = await HostMusic.open({ dataDir, fetch: spotify.fetcher, redirectUri, findForMs: 0, testClipMs: 300 });
  h = await startServer(music);
  await post("/client", { clientId: CLIENT });
  await login();
});
afterEach(async () => {
  await h.close();
  music.close();
  await rm(dataDir, { recursive: true });
  vi.restoreAllMocks();
});

const post = (path: string, body: unknown = {}) =>
  fetch(`${h.url}/api/host/spotify${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
const status = async () => (await (await fetch(`${h.url}/api/host/spotify`)).json()) as HostMusicStatus;
async function login(query = "") {
  const start = await fetch(`${h.url}/api/host/spotify/login${query}`, { redirect: "manual" });
  const state = new URL(start.headers.get("location")!).searchParams.get("state");
  return fetch(`${redirectUri}?code=abc&state=${state}`, { redirect: "manual" });
}
/** Three friends start a game. With this screen as the speaker, the TV page reports that it is ready. */
async function party(speaker: typeof LIVING_ROOM | typeof THIS_SCREEN) {
  const opened = await h.openTv();
  tv = opened.tv;
  tvSeat = opened.session;
  phones = [];
  for (const name of ["Ana", "Bo", "Cy"]) {
    const { phone, session } = await h.joinAs(tvSeat.code, name);
    if (!phones.length) vipSeat = session;
    phones.push(phone);
  }
  if ("thisScreen" in speaker) {
    spotify.state.devices = [speaker];
    tv.emit("tv:speaker", { id: speaker.id });
  }
  await post("/output", speaker);
  expect(await phones[0]!.emitWithAck("player:start")).toMatchObject({ ok: true });
}
const settle = () => new Promise((r) => setTimeout(r, 5));
/** Waits for a view, letting game time run in small steps meanwhile. */
async function until(what: string, done: (v: RoomView) => boolean, stepMs = 500) {
  await vi.waitFor(async () => {
    if (tv.view && done(tv.view)) return;
    h.clock.advance(stepMs);
    await settle();
    throw new Error(`waiting for ${what}, at ${tv.view?.phase} ${tv.view?.playing?.stage} paused ${tv.view?.paused}`);
  }, { timeout: 8000, interval: 1 });
}
async function firstSong() {
  await until("pick", (v) => v.phase === "pick");
  for (const [i, p] of phones.entries()) {
    const found = await p.emitWithAck("player:search", { query: `tune ${i}` });
    if (!found.ok) throw new Error(found.error);
    expect(await p.emitWithAck("player:pick", { uri: found.data[0]!.uri })).toMatchObject({ ok: true });
  }
  await until("a song", (v) => v.playing?.stage === "clip");
  await vi.waitFor(() => expect(spotify.state.playing).not.toBeNull());
  await settle();
}
const calmly = async () => {
  await until("the winner", (v) => v.phase === "winner", 1000);
  expect(spotify.state.overlaps).toBe(0);
  await vi.waitFor(() => expect(spotify.state.playing).toBeNull());
};

describe("a Spotify device that goes away", () => {
  it("pauses mid-song, then plays the same song again by itself once it's back", async () => {
    await party(LIVING_ROOM);
    await firstSong();
    const song = spotify.state.playing;
    spotify.unplug();
    await until("the pause", (v) => v.paused === "speaker");
    expect(tv.view!.playing).toMatchObject({ number: 1, stage: "clip" });
    h.clock.advance(60_000);
    await settle();
    expect(tv.view!.paused).toBe("speaker");

    spotify.state.devices = [LIVING_ROOM];
    await until("the beat", (v) => v.soundBack);
    expect(spotify.state.playing).toBeNull();
    h.clock.advance(BACK_MS);
    await vi.waitFor(() => expect(spotify.state.playing).toBe(song));
    expect(tv.view!.paused).toBeNull();
    await until("the vote", (v) => v.phase === "vote", 1000);
    expect(new Set(spotify.state.played).size).toBe(3);
    await calmly();
  });

  it("asleep before the song starts: waits instead of failing song after song, and accepts another speaker", async () => {
    await party(LIVING_ROOM);
    await until("pick", (v) => v.phase === "pick");
    spotify.unplug();
    for (const [i, p] of phones.entries()) {
      const found = await p.emitWithAck("player:search", { query: `tune ${i}` });
      if (found.ok) await p.emitWithAck("player:pick", { uri: found.data[0]!.uri });
    }
    await until("the pause", (v) => v.paused === "speaker");
    expect(tv.view!.playing!.number).toBe(1);
    // A device nobody chose is no reason to go on.
    spotify.state.devices = [{ id: "bedroom", name: "Bedroom" }];
    h.clock.advance(120_000);
    await settle();
    expect(tv.view!.paused).toBe("speaker");
    expect(spotify.state.played).toEqual([]);
    await post("/output", { id: "bedroom", name: "Bedroom" });
    await until("the song", (v) => v.paused === null && v.playing?.stage === "clip");
    await vi.waitFor(() => expect(spotify.state.device).toBe("bedroom"));
  });

  it("lets the VIP continue or skip by hand, and never undoes the VIP's own pause", async () => {
    await party(LIVING_ROOM);
    await firstSong();
    await phones[0]!.emitWithAck("player:pause");
    spotify.unplug();
    h.clock.advance(60_000);
    await settle();
    spotify.state.devices = [LIVING_ROOM];
    h.clock.advance(60_000);
    await settle();
    expect(tv.view!.paused).toBe("vip");
    expect(spotify.state.playing).toBeNull();

    spotify.unplug();
    expect(await phones[0]!.emitWithAck("player:resume_show")).toMatchObject({ ok: true });
    await until("the pause", (v) => v.paused === "speaker");
    expect(await phones[0]!.emitWithAck("player:next")).toMatchObject({ ok: true });
    await until("the next song", (v) => v.playing?.number === 2);
    spotify.state.devices = [LIVING_ROOM];
    await calmly();
  });

  it("asks Spotify nothing while people pick and vote, and slows down when the wait is long", async () => {
    await party(LIVING_ROOM);
    await until("pick", (v) => v.phase === "pick");
    await settle();
    spotify.state.calls = [];
    for (let i = 0; i < 10; i++) {
      h.clock.advance(5_000);
      await settle();
    }
    expect(spotify.state.calls).toEqual([]);
    await firstSong();
    spotify.unplug();
    await until("the pause", (v) => v.paused === "speaker");
    spotify.state.calls = [];
    for (let i = 0; i < 720; i++) {
      h.clock.advance(5_000);
      await new Promise((r) => setImmediate(r));
    }
    // One hour.
    expect(spotify.state.calls.length).toBeGreaterThan(40);
    expect(spotify.state.calls.length).toBeLessThan(90);
  }, 20_000);
});

describe("the TV page as the speaker", () => {
  it("pauses the moment the tab closes, without asking Spotify, and goes on when the new page has sound", async () => {
    await party(THIS_SCREEN);
    await firstSong();
    const song = spotify.state.playing;
    spotify.state.calls = [];
    spotify.unplug();
    tv.disconnect();
    await vi.waitFor(() => expect(phones[1]!.view!.paused).toBe("speaker"));
    expect(spotify.state.calls.filter((c) => c.includes("devices"))).toEqual([]);

    // The page is back, but silent until somebody clicks.
    tv = h.connect();
    await tv.emitWithAck("tv:resume", tvSeat);
    h.clock.advance(60_000);
    await settle();
    expect(tv.view!.paused).toBe("speaker");
    const fresh = { ...THIS_SCREEN, id: "tab-2" };
    spotify.state.devices = [fresh];
    tv.emit("tv:speaker", { id: fresh.id });
    await post("/output", fresh);
    await vi.waitFor(() => expect(tv.view!.soundBack).toBe(true));
    h.clock.advance(BACK_MS);
    await vi.waitFor(() => expect(spotify.state).toMatchObject({ playing: song, device: "tab-2" }));
    await calmly();
  });

  it("keeps the speaker when the same tab reconnects before its old connection is gone", async () => {
    await party(THIS_SCREEN);
    await firstSong();
    const old = tv;
    tv = h.connect();
    await tv.emitWithAck("tv:resume", tvSeat);
    tv.emit("tv:speaker", { id: THIS_SCREEN.id });
    await settle();
    old.disconnect();
    await settle();
    await settle();
    expect(tv.view!.paused).toBeNull();
  });

  it("says so right at the start when no speaker was chosen, and never picks one itself", async () => {
    const opened = await h.openTv();
    tv = opened.tv;
    phones = [];
    for (const name of ["Ana", "Bo", "Cy"]) phones.push((await h.joinAs(opened.session.code, name)).phone);
    await phones[0]!.emitWithAck("player:start");
    await vi.waitFor(() => expect(tv.view!.paused).toBe("speaker"));
    await phones[0]!.emitWithAck("player:resume_show");
    await until("pick", (v) => v.phase === "pick");
    const found = await phones[0]!.emitWithAck("player:search", { query: "tune" });
    if (found.ok) await phones[0]!.emitWithAck("player:pick", { uri: found.data[0]!.uri });
    await until("the pause", (v) => v.paused === "speaker");
    expect(spotify.state.played).toEqual([]);
  });
});

describe("around the edges of a game", () => {
  it("still watches the speaker after a crash, when the VIP skips the song instead of continuing", async () => {
    const file = join(dataDir, "rooms.json");
    await h.close();
    h = await startServer(music, file);
    await party(LIVING_ROOM);
    await firstSong();
    const vip = vipSeat;
    await h.close();
    h = await startServer(music, file);
    tv = h.connect();
    expect(await tv.emitWithAck("tv:resume", tvSeat)).toMatchObject({ ok: true });
    phones = [h.connect()];
    expect(await phones[0]!.emitWithAck("player:resume", vip)).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(tv.view?.paused).toBe("restart"));
    expect(await phones[0]!.emitWithAck("player:next")).toMatchObject({ ok: true });
    await until("the next song", (v) => v.playing?.number === 2 && v.playing.stage === "clip");
    await vi.waitFor(() => expect(spotify.state.playing).not.toBeNull());
    await settle();
    spotify.unplug();
    await until("the pause", (v) => v.paused === "speaker");
  });

  it("stops the test song on request, and a new test then plays its full time", async () => {
    await post("/output", LIVING_ROOM);
    expect((await post("/test")).status).toBe(200);
    expect((await post("/test/stop")).status).toBe(200);
    expect(spotify.state.playing).toBeNull();
    await new Promise((r) => setTimeout(r, 200));
    await post("/test");
    // The first test would have ended by now.
    await new Promise((r) => setTimeout(r, 200));
    expect(spotify.state.playing).not.toBeNull();
    await vi.waitFor(() => expect(spotify.state.playing).toBeNull(), { timeout: 2_000 });
  });

  it("leaves music alone that isn't a test", async () => {
    await post("/output", LIVING_ROOM);
    spotify.state.playing = "spotify:track:somebodys";
    await post("/test/stop");
    expect(spotify.state.playing).toBe("spotify:track:somebodys");
  });

  it("stops the test song even when a game started meanwhile", async () => {
    await post("/output", LIVING_ROOM);
    expect((await post("/test")).status).toBe(200);
    expect(spotify.state.playing).not.toBeNull();
    await party(LIVING_ROOM);
    await vi.waitFor(() => expect(spotify.state.playing).toBeNull(), { timeout: 2_000 });
  });
});

describe("a login that dies mid-game", () => {
  it("pauses, says so to the host, and goes on after the login returns", async () => {
    await party(LIVING_ROOM);
    await firstSong();
    const song = spotify.state.playing;
    spotify.state.revoked = true;
    await until("the pause", (v) => v.paused === "login");
    expect(await status()).toMatchObject({ mode: "spotify", connected: false });
    spotify.state.calls = [];
    h.clock.advance(5 * 60_000);
    await settle();
    expect(spotify.state.calls).toEqual([]);

    const back = await login("?tab=1");
    expect(back.headers.get("location")).toBe(`${h.url}/api/host/spotify/done`);
    expect(await (await fetch(back.headers.get("location")!)).text()).toContain("Close this tab");
    expect(await status()).toMatchObject({ connected: true, output: LIVING_ROOM });
    await vi.waitFor(() => expect(tv.view!.soundBack).toBe(true));
    // The old song was still running. It has to stop before the new one starts.
    expect(spotify.state.playing).toBeNull();
    h.clock.advance(BACK_MS);
    await vi.waitFor(() => expect(spotify.state.playing).toBe(song));
    await calmly();
  });

  it("needs no click when the TV page kept its speaker during the login", async () => {
    await party(THIS_SCREEN);
    await firstSong();
    spotify.state.revoked = true;
    await until("the pause", (v) => v.paused === "login");
    expect(spotify.state.played).toHaveLength(1);
    await login("?tab=1");
    await vi.waitFor(() => expect(tv.view!.soundBack).toBe(true));
    await calmly();
    expect(new Set(spotify.state.played).size).toBe(3);
  });

  it("is noticed as soon as a phone searches", async () => {
    await party(LIVING_ROOM);
    await until("pick", (v) => v.phase === "pick");
    spotify.state.revoked = true;
    expect(await phones[1]!.emitWithAck("player:search", { query: "x" })).toEqual({ ok: false, error: "music_down" });
    await vi.waitFor(() => expect(tv.view!.paused).toBe("login"));
  });
});

describe("a bad connection", () => {
  it("never votes over a song that wouldn't stop, and goes on once it did", async () => {
    await party(LIVING_ROOM);
    await firstSong();
    spotify.state.offline = true;
    await until("the pause", (v) => v.paused === "network", 1000);
    expect(tv.view!.playing).toMatchObject({ number: 2 });
    expect(spotify.state.playing).not.toBeNull();
    spotify.state.offline = false;
    await until("the beat", (v) => v.soundBack);
    expect(spotify.state.playing).toBeNull();
    await calmly();
    // Everybody's song got its turn.
    expect(new Set(spotify.state.played).size).toBe(3);
  }, 20_000);

  it("holds the vote until the last song has really stopped", async () => {
    await party(LIVING_ROOM);
    await firstSong();
    await until("the last song", (v) => v.playing?.number === 3 && v.playing.stage === "clip");
    await vi.waitFor(() => expect(new Set(spotify.state.played).size).toBe(3));
    await settle();
    spotify.state.offline = true;
    await until("the vote", (v) => v.phase === "vote");
    h.clock.advance(3_000);
    await settle();
    expect(tv.view).toMatchObject({ phase: "vote", paused: "network" });
    spotify.state.offline = false;
    await until("the vote to go on", (v) => v.phase === "vote" && v.paused === null);
    expect(spotify.state.playing).toBeNull();
  }, 20_000);

  it("leaves Spotify alone for as long as it asks", async () => {
    await party(LIVING_ROOM);
    await firstSong();
    spotify.state.retryAfter = 600;
    await until("the pause", (v) => v.paused === "network", 1000);
    spotify.state.calls = [];
    for (let i = 0; i < 100; i++) {
      h.clock.advance(5_000);
      await settle();
    }
    expect(spotify.state.calls).toEqual([]);
    expect(tv.view!.paused).toBe("network");
  }, 20_000);
});
