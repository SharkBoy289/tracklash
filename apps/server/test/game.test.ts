import { DEFAULT_SETTINGS } from "@tracklash/core";
import type { RoomView } from "@tracklash/protocol";
import { afterEach, describe, expect, it, vi } from "vitest";
import { FakeSpotify } from "../src/fake-spotify.ts";
import { startServer, type Client } from "./harness.ts";

let h: Awaited<ReturnType<typeof startServer>>;
afterEach(() => h.close());

async function party(names: string[], music = new FakeSpotify()) {
  h = await startServer(music);
  const { tv, session } = await h.openTv();
  const phones: Client[] = [];
  for (const n of names) phones.push((await h.joinAs(session.code, n)).phone);
  return { tv, phones, code: session.code, music };
}
/** Fast-forwards the server until every screen shows the phase. */
async function reach(phase: RoomView["phase"], screens: Client[]) {
  await vi.waitFor(() => {
    if (!screens.every((s) => s.view?.phase === phase)) {
      if (screens[0]!.view?.phase !== phase) h.clock.advance(1000);
      throw new Error(`waiting for ${phase}, at ${screens[0]!.view?.phase}`);
    }
  }, { timeout: 5000, interval: 2 });
}
const done = { ok: true, data: null };
async function lockIn(phone: Client, query: string) {
  const found = await phone.emitWithAck("player:search", { query });
  if (!found.ok) throw new Error(found.error);
  return phone.emitWithAck("player:pick", { uri: found.data[0]!.uri });
}

describe("a whole game over real sockets", () => {
  it("plays from start to winner and back to the lobby", async () => {
    const { tv, phones, music } = await party(["Ana", "Bo", "Cy"]);
    const all = [tv, ...phones];
    expect(await phones[0]!.emitWithAck("player:start")).toEqual(done);
    const total = await vi.waitFor(() => tv.view!.round!.total);
    for (let round = 1; round <= total; round++) {
      await reach("pick", all);
      expect(tv.view!.round!.number).toBe(round);
      for (const [i, p] of phones.entries()) expect(await lockIn(p, `song ${round} ${i}`)).toEqual(done);
      expect(await lockIn(phones[0]!, "second try")).toEqual({ ok: false, error: "already_picked" });
      await reach("vote", all);
      for (const p of phones) {
        const mine = p.view!.you!.mySong!;
        expect(await p.emitWithAck("player:vote", { songs: [mine] })).toEqual({ ok: false, error: "bad_vote" });
        const options = p.view!.songs!.map((_, i) => i).filter((i) => i !== mine);
        expect(await p.emitWithAck("player:vote", { songs: options.slice(0, p.view!.you!.ballotSize) })).toEqual(done);
      }
      await reach("scores", all);
      expect(tv.view!.players.every((p) => p.score !== null)).toBe(true);
    }
    await reach("winner", all);
    expect(tv.view!.champions!.length).toBeGreaterThan(0);
    expect(music.calls.filter((c) => c.startsWith("play"))).toHaveLength(3 * total);
    expect(music.calls.filter((c) => c === "pause")).toHaveLength(3 * total);
    expect(await phones[0]!.emitWithAck("player:again")).toEqual(done);
    await vi.waitFor(() => expect(tv.view).toMatchObject({ phase: "lobby", canStart: true }));
  });

  it("keeps pickers, authors and running scores secret until the reveal", async () => {
    const { tv, phones } = await party(["Ana", "Bo", "Cy"]);
    const all = [tv, ...phones];
    await phones[0]!.emitWithAck("player:settings", { ...DEFAULT_SETTINGS, mode: "player_prompts" });
    await phones[0]!.emitWithAck("player:start");
    await vi.waitFor(() => expect(phones[2]!.view?.phase).toBe("write"));
    for (const [i, p] of phones.entries()) expect(await p.emitWithAck("player:write", { text: `Secret prompt ${i}` })).toEqual(done);
    await reach("pick", all);
    for (const [i, p] of phones.entries()) await lockIn(p, `tune ${i}`);
    await reach("vote", all);
    const authors = phones.filter((p) => !p.view!.you!.canGuess);
    expect(authors).toHaveLength(1);
    const ids = phones.map((p) => p.view!.you!.id);
    // Nothing on the TV or a rival's phone may link a person to a song or a prompt.
    for (const screen of all) {
      const { you, players, ...rest } = screen.view!;
      expect(players.every((p) => p.score === null)).toBe(true);
      for (const id of ids) expect(JSON.stringify(rest)).not.toContain(id);
      if (you) expect(you.locked?.title).toMatch(/^Tune \d$/);
    }
    const guesser = phones.find((p) => p.view!.you!.canGuess)!;
    expect(await guesser.emitWithAck("player:guess", { authorId: authors[0]!.view!.you!.id })).toEqual(done);
    for (const p of phones) await p.emitWithAck("player:vote", { songs: [p.view!.you!.mySong === 0 ? 1 : 0] });
    await reach("reveal", all);
    expect(tv.view!.reveal!.author).toBeNull();
    await vi.waitFor(() => {
      if (tv.view!.reveal!.hidden) h.clock.advance(1000);
      expect(tv.view!.reveal!.author).toEqual({ name: authors[0]!.view!.you!.name, guessedBy: [guesser.view!.you!.name] });
    });
  });

  it("passes taps on to the TV only: pokes in the lobby, faces during a song, never too many", async () => {
    const { tv, phones } = await party(["Ana", "Bo", "Cy"]);
    const seen: { kind: string; seat: number | null }[] = [];
    let leaked = 0;
    tv.on("reaction", (r) => void seen.push(r));
    for (const p of phones) p.on("reaction", () => void leaked++);
    phones[1]!.emit("player:react", { kind: "fire" });
    phones[1]!.emit("player:react", { kind: "poke" });
    await vi.waitFor(() => expect(seen).toEqual([{ kind: "poke", seat: 1 }]));
    await phones[0]!.emitWithAck("player:start");
    await reach("pick", [tv]);
    for (const [i, p] of phones.entries()) await lockIn(p, `tune ${i}`);
    await vi.waitFor(() => {
      if (tv.view!.playing?.stage !== "clip") h.clock.advance(1000);
      expect(tv.view!.playing?.stage).toBe("clip");
    });
    for (let i = 0; i < 30; i++) phones[2]!.emit("player:react", { kind: "laugh" });
    phones[2]!.emit("player:react", { kind: "poke" });
    phones[2]!.emit("player:react", "nonsense" as never);
    await expect(phones[2]!.emitWithAck("player:pause")).resolves.toMatchObject({ ok: false });
    await vi.waitFor(() => expect(seen.length).toBeGreaterThan(1));
    expect(seen.length).toBeLessThanOrEqual(6);
    expect(seen.slice(1).every((r) => r.kind === "laugh" && r.seat === null)).toBe(true);
    expect(leaked).toBe(0);
  });

  it.each([[null, 20_000], [15, 15_000], [30, 30_000]])("plays exactly the part the phone promised, with songs of %s seconds", async (clipSeconds, clipMs) => {
    const { tv, phones, music } = await party(["Ana", "Bo", "Cy"]);
    await phones[0]!.emitWithAck("player:settings", { ...DEFAULT_SETTINGS, clipSeconds });
    await phones[0]!.emitWithAck("player:start");
    await reach("pick", [tv]);
    const promised = new Map<string, number>();
    for (const [i, p] of phones.entries()) {
      const found = await p.emitWithAck("player:search", { query: `tune ${i}` });
      const hit = found.ok ? found.data[0]! : null!;
      expect(hit.clipMs).toBe(clipMs);
      expect(hit.latestMs + clipMs).toBeLessThan(hit.durationMs);
      // The game's own choice, the very end, and something in between.
      const startMs = [undefined, hit.latestMs, 30_000][i];
      promised.set(hit.uri, startMs ?? hit.startMs);
      expect((await p.emitWithAck("player:pick", { uri: hit.uri, startMs })).ok).toBe(true);
    }
    await reach("vote", [tv]);
    const plays = music.calls.filter((c) => c.startsWith("play ")).slice(-3).map((c) => /^play (.*) @(\d+)$/.exec(c)!);
    expect(new Map(plays.map((m) => [m[1]!, Number(m[2])]))).toEqual(promised);
  });

  it("gives people who are done bonus prompts, without names until the scoreboard", async () => {
    const { tv, phones } = await party(["Ana", "Bo", "Cy"]);
    const [ana, bo, cy] = phones as [Client, Client, Client];
    await ana.emitWithAck("player:start");
    await reach("pick", [tv]);
    const song = async (p: Client, query: string) => {
      const found = await p.emitWithAck("player:search", { query });
      return found.ok ? found.data[0]!.uri : "";
    };
    expect(await ana.emitWithAck("player:bonus", { uri: await song(ana, "early"), prompt: 0 })).toEqual({ ok: false, error: "too_soon" });
    await lockIn(ana, "tune a");
    await lockIn(bo, "tune b");
    await vi.waitFor(() => expect(ana.view!.you!.bonus).toMatchObject({ prompt: 0, feed: [] }));
    expect(await ana.emitWithAck("player:bonus", { uri: "nonsense", prompt: 0 })).toEqual({ ok: false, error: "song_not_found" });
    expect((await ana.emitWithAck("player:bonus", { uri: await song(ana, "sock ballad"), prompt: 0 })).ok).toBe(true);
    await vi.waitFor(() => expect(bo.view!.you!.bonus!.feed).toMatchObject([{ answer: 0, mine: false, liked: false, likes: null }]));
    expect((await bo.emitWithAck("player:like", { answer: 0, on: true })).ok).toBe(true);
    await vi.waitFor(() => expect(ana.view!.you!.bonus!.feed).toMatchObject([{ mine: true, likes: 1 }]));
    expect(JSON.stringify(bo.view!.you!.bonus)).not.toMatch(/Ana|playerId/);
    // Whoever is still picking, and the TV, hear nothing about it.
    for (const c of [cy, tv]) expect(JSON.stringify(c.view)).not.toMatch(/sock ballad/i);
    expect(cy.view!.you!.bonus).toBeNull();
    await lockIn(cy, "tune c");
    await reach("scores", [tv, ana]);
    expect(tv.view!.favorite).toMatchObject({ pickedBy: "Ana", likes: 1 });
    expect(ana.view!.you!.bonusPoints).toBe(10);
  });

  it("waits for the host when the speakers are broken, then carries on once they're fixed", async () => {
    class Broken extends FakeSpotify {
      broken = true;
      override async play(uri: string, positionMs: number) {
        if (this.broken) throw new Error("no active device");
        return super.play(uri, positionMs);
      }
    }
    vi.spyOn(console, "error").mockImplementation(() => {});
    const speakers = new Broken();
    const { tv, phones } = await party(["Ana", "Bo", "Cy"], speakers);
    await phones[0]!.emitWithAck("player:start");
    await reach("pick", [tv]);
    for (const [i, p] of phones.entries()) await lockIn(p, `tune ${i}`);
    await vi.waitFor(() => {
      if (tv.view!.paused) return;
      h.clock.advance(1000);
      throw new Error("not paused yet");
    }, { timeout: 3000, interval: 2 });
    expect(tv.view).toMatchObject({ paused: "music", endsInMs: null, playing: { number: 2 } });
    speakers.broken = false;
    expect(await phones[0]!.emitWithAck("player:resume_show")).toEqual(done);
    await reach("vote", [tv]);
    expect(speakers.calls.filter((c) => c.startsWith("play"))).toHaveLength(2);
    vi.restoreAllMocks();
  });

  it("removes a player: their phone is told, and the old seat can't be reclaimed", async () => {
    h = await startServer(new FakeSpotify());
    const { tv, session } = await h.openTv();
    const ana = await h.joinAs(session.code, "Ana");
    const bo = await h.joinAs(session.code, "Bo");
    await vi.waitFor(() => expect(tv.view!.players).toHaveLength(2));
    const told = new Promise<void>((r) => bo.phone.once("removed", r));
    const target = bo.phone.view!.you!.id;
    expect(await bo.phone.emitWithAck("player:kick", { id: ana.phone.view!.you!.id })).toEqual({ ok: false, error: "not_vip" });
    expect(await ana.phone.emitWithAck("player:kick", { id: target })).toEqual(done);
    await told;
    await vi.waitFor(() => expect(tv.view!.players.map((p) => p.name)).toEqual(["Ana"]));
    expect(await bo.phone.emitWithAck("player:resume", bo.session)).toEqual({ ok: false, error: "session_expired" });
    expect(await bo.phone.emitWithAck("player:start")).toEqual({ ok: false, error: "session_expired" });
  });

  it("refuses made-up songs, searching outside the pick phase, and audience picks", async () => {
    const { tv, phones, code } = await party(["Ana", "Bo", "Cy"]);
    expect(await phones[1]!.emitWithAck("player:search", { query: "x" })).toEqual({ ok: false, error: "wrong_phase" });
    expect(await phones[1]!.emitWithAck("player:settings", { ...DEFAULT_SETTINGS, pack: "spicy" })).toEqual({ ok: false, error: "not_vip" });
    expect(await phones[0]!.emitWithAck("player:settings", { ...DEFAULT_SETTINGS, clipSeconds: 31 })).toEqual({ ok: false, error: "bad_request" });
    await phones[0]!.emitWithAck("player:settings", { ...DEFAULT_SETTINGS, explicit: false });
    await phones[0]!.emitWithAck("player:start");
    await reach("pick", [tv]);
    expect(await phones[1]!.emitWithAck("player:pick", { uri: "spotify:episode:1" })).toEqual({ ok: false, error: "song_not_found" });
    expect(await lockIn(phones[1]!, "explicit thing")).toEqual({ ok: false, error: "explicit" });
    expect(await lockIn(phones[2]!, "a clean thing")).toMatchObject({ ok: true });
    const late = await h.joinAs(code, "Dee");
    expect(await late.phone.emitWithAck("player:search", { query: "x" })).toEqual({ ok: false, error: "wrong_phase" });
  });
});
