import { mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { RoomView, Session } from "@tracklash/protocol";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FakeSpotify } from "../src/fake-spotify.ts";
import { startServer, type Client } from "./harness.ts";

type Server = Awaited<ReturnType<typeof startServer>>;
let dir: string;
let path: string;
let servers: Server[];
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "tracklash-"));
  path = join(dir, "rooms.json");
  servers = [];
});
afterEach(async () => {
  await Promise.all(servers.map((s) => s.close()));
  await rm(dir, { recursive: true });
});

async function start(savePath = path, music = new FakeSpotify()) {
  const server = await startServer(music, savePath);
  servers.push(server);
  return server;
}
async function party(h: Server) {
  const { tv, session } = await h.openTv();
  const phones: Client[] = [];
  const seats: Session[] = [];
  for (const name of ["Ana", "Bo", "Cy"]) {
    const one = await h.joinAs(session.code, name);
    phones.push(one.phone);
    seats.push(one.session);
  }
  return { tv, session, phones, seats };
}
async function reach(h: Server, tv: Client, phase: RoomView["phase"], stage?: string) {
  await vi.waitFor(() => {
    if (tv.view?.phase === phase && (!stage || tv.view.playing?.stage === stage)) return;
    h.clock.advance(1000);
    throw new Error(`waiting for ${phase}, at ${tv.view?.phase}`);
  }, { timeout: 5000, interval: 2 });
}
const pick = async (phone: Client, query: string) => {
  const found = await phone.emitWithAck("player:search", { query });
  if (!found.ok) throw new Error(found.error);
  return phone.emitWithAck("player:pick", { uri: found.data[0]!.uri });
};
const file = async () => JSON.parse(await readFile(path, "utf8"));
/** What a crash leaves behind: the file as it was, while the old server never got to say goodbye. */
async function crashed() {
  await new Promise((r) => setTimeout(r, 250));
  const copy = join(dir, "after-crash.json");
  await writeFile(copy, await readFile(path));
  return copy;
}
async function back(h: Server, session: Session, seats: Session[]) {
  const tv = h.connect();
  expect(await tv.emitWithAck("tv:resume", session)).toMatchObject({ ok: true });
  const phones = seats.map(() => h.connect());
  for (const [i, p] of phones.entries()) expect(await p.emitWithAck("player:resume", seats[i]!)).toMatchObject({ ok: true });
  await vi.waitFor(() => expect(tv.view?.players.every((p) => p.connected)).toBe(true));
  return { tv, phones };
}

describe("a server that crashes or restarts", () => {
  it("carries on in the middle of picking, with the picks already made", async () => {
    const one = await start();
    const { tv, session, phones, seats } = await party(one);
    await phones[0]!.emitWithAck("player:start");
    await reach(one, tv, "pick");
    expect(await pick(phones[1]!, "toxic")).toMatchObject({ ok: true });
    const prompt = tv.view!.round!.text;

    const two = await start(await crashed());
    const now = await back(two, session, seats);
    expect(now.tv.view).toMatchObject({ code: session.code, phase: "pick", paused: "restart", round: { text: prompt } });
    expect(now.tv.view!.players.map((p) => p.done)).toEqual([false, true, false]);
    // Nothing runs out while people find their phones.
    two.clock.advance(300_000);
    expect(now.tv.view!.phase).toBe("pick");
    expect(await now.phones[1]!.emitWithAck("player:resume_show")).toEqual({ ok: false, error: "not_vip" });
    expect(await now.phones[0]!.emitWithAck("player:resume_show")).toMatchObject({ ok: true });
    await pick(now.phones[0]!, "one");
    await pick(now.phones[2]!, "two");
    await reach(two, now.tv, "winner");
  });

  it("has already saved a pick by the time the phone hears it is locked in", async () => {
    const h = await start();
    const { tv, phones } = await party(h);
    await phones[0]!.emitWithAck("player:start");
    await reach(h, tv, "pick");
    for (const [i, p] of phones.entries()) {
      expect(await pick(p, `tune ${i}`)).toMatchObject({ ok: true });
      expect((await file()).rooms[0].state.game.picks).toHaveLength(i + 1);
    }
  });

  it("stops the song that was playing, then plays it again when the VIP continues", async () => {
    const one = await start();
    const { tv, session, phones, seats } = await party(one);
    await phones[0]!.emitWithAck("player:start");
    await reach(one, tv, "pick");
    for (const [i, p] of phones.entries()) await pick(p, `tune ${i}`);
    await reach(one, tv, "listen", "clip");

    const music = new FakeSpotify();
    const pause = vi.spyOn(music, "pause");
    const play = vi.spyOn(music, "play");
    const two = await start(await crashed(), music);
    await vi.waitFor(() => expect(pause).toHaveBeenCalledTimes(1));
    const now = await back(two, session, seats);
    expect(now.tv.view).toMatchObject({ phase: "listen", paused: "restart" });
    expect(play).not.toHaveBeenCalled();
    await now.phones[0]!.emitWithAck("player:resume_show");
    await vi.waitFor(() => expect(play).toHaveBeenCalledTimes(1));
    await reach(two, now.tv, "winner");
  });

  it("on a normal stop, silences the song and lets every screen keep its seat", async () => {
    const music = new FakeSpotify();
    const one = await start(path, music);
    const { tv, session, phones, seats } = await party(one);
    await phones[0]!.emitWithAck("player:start");
    await reach(one, tv, "pick");
    for (const [i, p] of phones.entries()) await pick(p, `tune ${i}`);
    await reach(one, tv, "listen", "clip");
    const pause = vi.spyOn(music, "pause");
    await Promise.all([one.stop(), one.stop()]);
    expect(pause).toHaveBeenCalledTimes(1);
    expect([tv, ...phones].flatMap((c) => c.notices)).toEqual([]);
    expect((await file()).rooms).toHaveLength(1);
    await back(await start(), session, seats);
  });

  it("keeps the file private and free of seat keys", async () => {
    const h = await start();
    const { session, seats } = await party(h);
    await crashed();
    const text = await readFile(path, "utf8");
    for (const { token } of [session, ...seats]) expect(text).not.toContain(token);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
  });

  it.each([
    ["damaged", async () => "{ nope"],
    ["from another version", async () => JSON.stringify({ ...(await file()), version: 0 })],
    ["too old", async () => JSON.stringify({ ...(await file()), savedAt: -11 * 60_000 })],
    ["missing parts", async () => JSON.stringify({ ...(await file()), rooms: [{ code: "ABCD", state: {}, seats: [] }] })],
  ])("starts fresh when the save is %s", async (_, content) => {
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    const one = await start();
    const { session } = await party(one);
    await crashed();
    await one.stop();
    await writeFile(path, await content());
    const two = await start();
    expect(await two.connect().emitWithAck("tv:resume", session)).toEqual({ ok: false, error: "session_expired" });
    expect((await two.openTv()).session.code).toMatch(/^[A-Z]{4}$/);
    errors.mockRestore();
  });
});
