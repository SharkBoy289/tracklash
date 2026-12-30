import { currentRound, duelNow, initialRoom, nextDeadline, owes, players, reduce, type PoolPrompt, type RoomEvent, type RoomState, type Settings } from "@tracklash/core";
import { describe, expect, it } from "vitest";
import { viewFor } from "../src/view.ts";

const POOL: PoolPrompt[] = Array.from({ length: 60 }, (_, i) => ({ id: `q${i}`, text: `Prompt ${i}`, type: ["scenario", "mood", "constraint", "personal"][i % 4]!, pack: "family", final: i % 5 === 0 }));
const song = (title: string) => ({ uri: `t:${title}`, title, artist: "Someone", durationMs: 200_000, explicit: false, artUrl: null, isrc: null });

function table(n: number, mode: Settings["mode"]) {
  let s: RoomState = initialRoom();
  let now = 0;
  const send = (e: RoomEvent) => { s = reduce(s, e, now).state; };
  const until = (done: (s: RoomState) => boolean) => {
    for (let i = 0; !done(s); i++) {
      if (i > 200) throw new Error(`stuck in ${s.phase}`);
      now = Math.max(now, nextDeadline(s)!);
      send({ type: "tick" });
    }
  };
  for (let i = 0; i < n; i++) send({ type: "join", id: `p${i}`, name: `P${i}` });
  send({ type: "settings", id: "p0", settings: { ...s.settings, mode } });
  send({ type: "start", id: "p0", seed: 5, pool: POOL });
  return { get s() { return s; }, get now() { return now; }, send, until, tv: () => viewFor(s, "tv", "ABCD", now) };
}

describe("what the TV gives away", () => {
  it("never tells who the rivals are while the others vote, not even by who is ready", () => {
    const t = table(6, "clash");
    t.until((s) => s.phase === "pick");
    for (const p of players(t.s)) for (const duel of owes(t.s.game!, p.id)) t.send({ type: "pick", id: p.id, track: song(`${p.id} ${duel}`), duel });
    t.until((s) => s.phase === "vote");
    const judges = players(t.s).map((p) => p.id).filter((id) => !duelNow(t.s.game!)!.players.includes(id));
    for (const id of judges) {
      expect(t.tv().players.filter((p) => p.done)).toEqual([]);
      t.send({ type: "vote", id, songs: [0] });
    }
    expect(t.tv().players.every((p) => p.done)).toBe(true);
  });

  it.each(["classic", "player_prompts", "who", "clash"] as const)("names a song so phones can save it, but never who picked it before the reveal (%s)", (mode) => {
    const t = table(4, mode);
    if (mode === "player_prompts") for (const p of players(t.s)) t.send({ type: "write", id: p.id, text: `by ${p.id}` });
    t.until((s) => s.phase === "pick");
    let n = 0;
    const pick = (id: string, duel?: number) => t.send({ type: "pick", id, track: song(`song ${n++}`), ...(duel !== undefined && { duel }) });
    for (const p of players(t.s)) {
      if (mode === "clash") for (const duel of owes(t.s.game!, p.id)) pick(p.id, duel);
      else pick(p.id);
    }
    t.until((s) => s.phase === "listen");
    const views = () => ["tv", ...players(t.s).map((p) => p.id)].map((id) => viewFor(t.s, id, "ABCD", t.now));
    const { playing } = t.tv();
    expect(playing!.uri).toBe(`t:${playing!.title}`);
    // Every screen gets the same thing, so not even your own pick looks different.
    for (const v of views()) expect(v.playing).toEqual(playing);
    expect(Object.keys(playing!).sort()).toEqual(["artUrl", "artist", "number", "skip", "stage", "title", "total", "uri"]);
    expect(views().every((v) => v.reveal === null && v.tonight === null)).toBe(true);
    t.until((s) => s.phase === "vote");
    for (const p of players(t.s)) t.send({ type: "vote", id: p.id, songs: [0] });
    t.until((s) => s.phase === "reveal");
    const { cards } = t.tv().reveal!;
    expect(cards.length).toBeGreaterThan(0);
    for (const c of cards) expect(c.uri).toBe(`t:${c.title}`);
  });

  it("doesn't mark the author's double vote before the author is revealed", () => {
    const t = table(5, "player_prompts");
    for (const p of players(t.s)) t.send({ type: "write", id: p.id, text: `by ${p.id}` });
    t.until((s) => s.phase === "pick");
    const { authorId } = currentRound(t.s.game!);
    for (const p of players(t.s)) t.send({ type: "pick", id: p.id, track: song(p.id) });
    t.until((s) => s.phase === "vote");
    // The author's favorite gets their double vote, and another song gets three. So the author's vote shows before the last card.
    const at = (id: string) => t.s.game!.picks.findIndex((p) => p.playerId === id);
    const [a, b, c, d] = players(t.s).map((p) => p.id).filter((id) => id !== authorId) as [string, string, string, string];
    for (const [voter, picker] of [[authorId!, a], [a, b], [c, b], [d, b], [b, c]] as const) t.send({ type: "vote", id: voter, songs: [at(picker)] });
    t.until((s) => s.phase === "reveal");
    for (let i = 0; i < 10 && t.s.phase === "reveal"; i++) {
      const { cards, author } = t.tv().reveal as unknown as { cards: { votes: { double: boolean }[] }[]; author: unknown };
      if (!author) expect(cards.flatMap((c) => c.votes).some((v) => v.double)).toBe(false);
      const shown = t.s.game!.shown;
      t.until((s) => s.phase !== "reveal" || s.game!.shown !== shown);
    }
  });
});
