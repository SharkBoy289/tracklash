import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  AWAY_MS, ballotSize, champions, clipMs, clipStartMs, currentRound, initialRoom, MAX_PLAYERS, nextDeadline, players, reduce, sameSong, startOf,
  type Effect, type PoolPrompt, type RoomEvent, type RoomState, type Settings, type Track,
} from "../src/index.ts";

const POOL: PoolPrompt[] = Array.from({ length: 40 }, (_, i) => ({
  id: `q${i}`, text: `Prompt ${i}`, type: ["scenario", "mood", "constraint", "personal"][i % 4]!, pack: i < 30 ? "family" : "spicy", final: i % 5 === 0,
}));
const track = (title: string, over: Partial<Track> = {}): Track => ({
  uri: `t:${title}`, title, artist: "Someone", durationMs: 200_000, explicit: false, artUrl: null, isrc: null, ...over,
});

/** Drives the pure rules the way the server does. */
class Table {
  state: RoomState = initialRoom();
  now = 1000;
  effects: Effect[] = [];
  send(event: RoomEvent) {
    const r = reduce(this.state, event, this.now);
    this.state = r.state;
    this.effects.push(...r.effects);
    return r.error;
  }
  clock() {
    const at = nextDeadline(this.state);
    if (at === null) throw new Error(`nothing pending in ${this.state.phase}`);
    this.now = Math.max(this.now, at);
    this.send({ type: "tick" });
  }
  until(phase: RoomState["phase"]) {
    for (let i = 0; this.state.phase !== phase; i++) {
      if (i > 500) throw new Error(`never reached ${phase}`);
      this.clock();
    }
  }
  get game() {
    return this.state.game!;
  }
  songOf(id: string) {
    return this.game.picks.findIndex((p) => p.playerId === id);
  }
  score(id: string) {
    return this.game.tally[id]!.score;
  }
}
function table(n: number, settings: Partial<Settings> = {}) {
  const t = new Table();
  for (let i = 0; i < n; i++) t.send({ type: "join", id: `p${i}`, name: `P${i}` });
  t.send({ type: "settings", id: "p0", settings: { ...t.state.settings, ...settings } });
  t.send({ type: "start", id: "p0", seed: 5, pool: POOL });
  return t;
}
const pickAll = (t: Table, ids: string[]) => {
  t.until("pick");
  ids.forEach((id) => expect(t.send({ type: "pick", id, track: track(`song-${id}-${t.game.round}`) })).toBeUndefined());
};

describe("round structure", () => {
  it.each([[3, 4], [5, 4], [6, 3], [8, 3]])("%i players play %i rounds, ending in a final", (n, rounds) => {
    const { rounds: r } = table(n).game;
    expect(r).toHaveLength(rounds);
    expect(r.map((x) => x.final)).toEqual([...Array(rounds - 1).fill(false), true]);
    expect(new Set(r.map((x) => x.promptId)).size).toBe(rounds);
  });

  it("doesn't repeat prompts when the same room plays again", () => {
    const t = table(3);
    const first = t.game.rounds.map((r) => r.promptId);
    t.until("winner");
    t.send({ type: "again", id: "p0" });
    t.send({ type: "start", id: "p0", seed: 5, pool: POOL });
    expect(t.game.rounds.map((r) => r.promptId).filter((id) => first.includes(id))).toEqual([]);
  });

  it("gives people the time the VIP chose, and more in the final", () => {
    const wait = (settings: Partial<Settings>, phase: "pick" | "vote") => {
      const t = table(3, settings);
      if (phase === "vote") pickAll(t, ["p0", "p1", "p2"]);
      t.until(phase);
      return t.state.deadline! - t.now;
    };
    expect([wait({}, "pick"), wait({}, "vote")]).toEqual([75_000, 20_000]);
    expect([wait({ pickSeconds: 120 }, "pick"), wait({ voteSeconds: 45 }, "vote")]).toEqual([120_000, 45_000]);
    const last = table(3, { pickSeconds: 100, rounds: 2 });
    while (!currentRound(last.game).final || last.state.phase !== "pick") last.clock();
    expect(last.state.deadline! - last.now).toBe(120_000);
  });

  it("plays as many rounds as the VIP chose, and the last one is the final", () => {
    const rounds = (n: number | null) => table(3, { rounds: n }).game.rounds.map((r) => (r.final ? "final" : r.multiplier));
    expect(rounds(null)).toEqual([1, 2, 2, "final"]);
    expect(rounds(2)).toEqual([1, "final"]);
    expect(rounds(6)).toEqual([1, 1, 2, 2, 2, "final"]);
  });
});

describe("prompt packs", () => {
  const pool: PoolPrompt[] = (["family", "movies", "chaos", "spicy"] as const).flatMap((pack) => Array.from({ length: 12 }, (_, i) => ({ id: `${pack}-${i}`, text: `${pack} ${i}`, type: "mood", pack, final: i % 4 === 0 })));
  const played = (pack: Settings["pack"]) => {
    const t = new Table();
    for (const id of ["p0", "p1", "p2"]) t.send({ type: "join", id, name: id });
    t.state = { ...t.state, settings: { ...t.state.settings, pack, rounds: 10 } };
    t.send({ type: "start", id: "p0", seed: 3, pool });
    return new Set(t.game.rounds.map((r) => r.promptId.split("-")[0]));
  };
  it("a pack plays only its own prompts", () => expect([...played("movies")]).toEqual(["movies"]));
  it("a bit of everything never gets spicy", () => {
    expect(played("mix").size).toBe(3);
    expect(played("mix").has("spicy")).toBe(false);
  });
});

describe("picking", () => {
  it("counts only the first lock-in", () => {
    const t = table(3);
    pickAll(t, ["p0"]);
    expect(t.send({ type: "pick", id: "p0", track: track("other") })).toBe("already_picked");
    expect(t.game.picks).toHaveLength(1);
  });

  it("calls JINX on the same song without using up the pick", () => {
    const t = table(3);
    t.until("pick");
    t.send({ type: "pick", id: "p0", track: track("Toxic", { isrc: "A" }) });
    expect(t.send({ type: "pick", id: "p1", track: track("Toxic - 2009 Remaster", { uri: "x" }) })).toBe("jinx");
    expect(t.send({ type: "pick", id: "p1", track: track("Something else", { isrc: "A" }) })).toBe("jinx");
    expect(t.send({ type: "pick", id: "p1", track: track("Fresh") })).toBeUndefined();
  });

  it("allows explicit songs with any prompts, unless the host turned them off", () => {
    const rude = track("Rude", { explicit: true });
    for (const [settings, error] of [[{}, undefined], [{ pack: "spicy" }, undefined], [{ explicit: false }, "explicit"], [{ pack: "spicy", explicit: false }, "explicit"]] as const) {
      const t = table(3, settings);
      t.until("pick");
      expect(t.send({ type: "pick", id: "p0", track: rude }), JSON.stringify(settings)).toBe(error);
    }
  });

  it("moves on one second after the last player locks in", () => {
    const t = table(3);
    pickAll(t, ["p0", "p1"]);
    expect(t.state.deadline).toBeGreaterThan(t.now + 1_000);
    pickAll(t, ["p2"]);
    expect(t.state.deadline).toBe(t.now + 1_000);
  });
  it("lets the VIP skip a song once three seconds of it have played", () => {
    const t = table(3);
    pickAll(t, ["p0", "p1", "p2"]);
    while (t.state.phase !== "listen" || t.game.listen.stage !== "clip") t.clock();
    t.now += 2_900;
    expect(t.send({ type: "next", id: "p0" })).toBe("too_soon");
    t.now += 100;
    expect(t.send({ type: "next", id: "p0" })).toBeUndefined();
    expect(t.game.listen).toEqual({ song: 1, stage: "card" });
  });

  it("waits a minute for a player who left to find a song in the Spotify app", () => {
    const t = table(3, { pickSeconds: 120 });
    t.until("pick");
    const full = t.state.deadline;
    t.send({ type: "disconnect", id: "p2" });
    t.now += 5_000;
    pickAll(t, ["p0", "p1"]);
    expect(t.state.deadline).toBe(t.now - 5_000 + AWAY_MS + 1_000);
    // Back again: all the time is there, and the pick counts.
    t.now += 30_000;
    t.send({ type: "reconnect", id: "p2" });
    expect(t.state.deadline).toBe(full);
    pickAll(t, ["p2"]);
    expect(t.state.deadline).toBe(t.now + 1_000);
  });

  it("doesn't keep waiting for somebody who has been gone for longer", () => {
    const t = table(3);
    t.send({ type: "disconnect", id: "p2" });
    t.until("pick");
    t.now += AWAY_MS;
    pickAll(t, ["p0", "p1"]);
    expect(t.state.deadline).toBe(t.now + 1_000);
  });

  it("doesn't rush a player who came back during a pause", () => {
    const t = table(3);
    t.until("pick");
    const full = t.state.deadline! - t.now;
    t.send({ type: "disconnect", id: "p2" });
    pickAll(t, ["p0", "p1"]);
    t.send({ type: "pause", id: "p0" });
    t.now += 500_000;
    t.send({ type: "reconnect", id: "p2" });
    t.send({ type: "resume", id: "p0" });
    expect(t.state.deadline! - t.now).toBe(full);
  });
});

describe("listening", () => {
  it("plays every song once from inside the track, pausing between them", () => {
    const t = table(3);
    pickAll(t, ["p0", "p1", "p2"]);
    t.until("vote");
    expect(t.effects.map((e) => e.type)).toEqual(["play", "pause", "play", "pause", "play", "pause"]);
    const plays = t.effects.filter((e) => e.type === "play");
    expect(new Set(plays.map((p) => p.uri)).size).toBe(3);
    expect(plays.every((p) => p.positionMs === 60_000)).toBe(true);
  });
  it("keeps a song that won't play in the vote", () => {
    const t = table(3);
    pickAll(t, ["p0", "p1", "p2"]);
    t.until("listen");
    t.clock();
    const uri = t.game.picks[0]!.track.uri;
    t.send({ type: "play_failed", uri });
    expect(t.game.picks[0]!.failed).toBe(true);
    expect(t.game.listen).toEqual({ song: 1, stage: "card" });
    t.send({ type: "play_failed", uri });
    expect(t.game.listen.song).toBe(1);
  });
  it("plays each song for as long as the VIP chose, and two thirds of that in the final", () => {
    const lengths = (clipSeconds: number | null) => {
      const t = table(3, { clipSeconds });
      const seen = new Set<string>();
      while (t.state.phase !== "winner") {
        if (t.state.phase === "pick" && !t.game.picks.length) pickAll(t, ["p0", "p1", "p2"]);
        if (t.state.phase === "listen" && t.game.listen.stage === "clip") seen.add(`${currentRound(t.game).final ? "final" : "normal"} ${(t.state.deadline! - t.state.phaseStartedAt) / 1000}`);
        t.clock();
      }
      return [...seen];
    };
    expect(lengths(15)).toEqual(["normal 15", "final 10"]);
    expect(lengths(30)).toEqual(["normal 30", "final 20"]);
    expect(lengths(null)).toEqual(["normal 20", "final 12"]);
  });
  it("plays shorter songs when more than four people play", () => {
    expect([3, 4, 5, 8].map((n) => clipMs(n, false))).toEqual([20_000, 20_000, 15_000, 15_000]);
  });
  it("plays the whole clip even when Spotify starts it late", () => {
    const t = table(3);
    pickAll(t, ["p0", "p1", "p2"]);
    while (t.state.phase !== "listen" || t.game.listen.stage !== "clip") t.clock();
    const { uri } = t.game.picks[0]!.track;
    const end = t.state.deadline!;
    t.now += 3_000;
    t.send({ type: "play_started", uri: "t:another", lateMs: 3_000 });
    expect(t.state.deadline).toBe(end);
    t.send({ type: "play_started", uri, lateMs: 3_000 });
    expect(t.state.deadline).toBe(end + 3_000);
    t.send({ type: "pause", id: "p0" });
    t.send({ type: "play_started", uri, lateMs: 3_000 });
    expect(t.state.paused).toMatchObject({ leftMs: end - t.now + 3_000 });
  });
  it("chooses a sensible start", () => {
    expect(clipStartMs(200_000, 25_000)).toBe(60_000);
    expect(clipStartMs(600_000, 25_000)).toBe(75_000);
    expect(clipStartMs(80_000, 25_000)).toBe(30_000);
    expect(clipStartMs(40_000, 25_000)).toBe(0);
    const song = { durationMs: 200_000 } as Parameters<typeof startOf>[0];
    expect(startOf(song, 25_000)).toBe(60_000);
    expect(startOf(song, 25_000, 0)).toBe(0);
    expect(startOf(song, 25_000, 90_000)).toBe(90_000);
    expect(startOf(song, 25_000, 199_000)).toBe(174_000);
    expect(startOf({ ...song, durationMs: 10_000 }, 10_000, 5_000)).toBe(0);
  });
  it("matches releases, not different songs", () => {
    expect(sameSong(track("Hello (feat. X)"), track("Hello", { uri: "z" }))).toBe(true);
    expect(sameSong(track("Hello"), track("Hello Again"))).toBe(false);
    expect(sameSong(track("Hello"), track("Hello", { uri: "z", artist: "Else" }))).toBe(false);
  });
});

describe("voting and scores", () => {
  const voting = (n = 4, settings: Partial<Settings> = {}) => {
    const t = table(n, settings);
    pickAll(t, players(t.state).map((p) => p.id));
    t.until("vote");
    return t;
  };
  it("refuses a vote for your own song", () => {
    const t = voting();
    expect(t.send({ type: "vote", id: "p1", songs: [t.songOf("p1")] })).toBe("bad_vote");
    expect(t.send({ type: "vote", id: "p1", songs: [99] })).toBe("bad_vote");
    expect(t.send({ type: "vote", id: "p1", songs: [t.songOf("p0")] })).toBeUndefined();
  });

  it("pays 100 a vote and a sweep bonus, and lets people change their mind", () => {
    const t = voting();
    t.send({ type: "vote", id: "p1", songs: [t.songOf("p2")] });
    for (const id of ["p1", "p2", "p3"]) t.send({ type: "vote", id, songs: [t.songOf("p0")] });
    t.send({ type: "vote", id: "p0", songs: [t.songOf("p1")] });
    t.until("scores");
    expect(t.score("p0")).toBe(300 + 250);
    expect(t.score("p1")).toBe(100);
    expect(t.game.result!.entries.at(-1)).toMatchObject({ playerId: "p0", sweep: true });
  });

  it("lets a player without a pick vote, and counts the audience as one voter", () => {
    const t = table(3);
    for (const id of ["a1", "a2", "a3"]) t.send({ type: "join", id, name: id });
    pickAll(t, ["p0", "p1"]);
    t.until("vote");
    t.send({ type: "vote", id: "p2", songs: [t.songOf("p0")] });
    for (const id of ["a1", "a2"]) t.send({ type: "vote", id, songs: [t.songOf("p1")] });
    t.send({ type: "vote", id: "a3", songs: [t.songOf("p0")] });
    t.until("scores");
    expect([t.score("p0"), t.score("p1")]).toEqual([100, 100]);
  });

  it("ranks three songs in the final at triple value", () => {
    const t = table(4);
    while (!currentRound(t.game).final) {
      t.until("scores");
      t.clock();
    }
    const before = t.score("p1");
    pickAll(t, ["p0", "p1", "p2", "p3"]);
    t.until("vote");
    expect(ballotSize(t.game, "p0")).toBe(3);
    t.send({ type: "vote", id: "p0", songs: [t.songOf("p1"), t.songOf("p2"), t.songOf("p3")] });
    t.until("scores");
    expect([t.score("p1") - before, t.score("p2"), t.score("p3")]).toEqual([900, 600, 300]);
  });

  it("handles a lone song and a round nobody picks in", () => {
    const t = table(3);
    pickAll(t, ["p1"]);
    t.until("reveal");
    expect(t.game.result!.kind).toBe("walkover");
    expect(t.score("p1")).toBe(100);
    t.until("scores");
    t.clock();
    t.until("reveal");
    expect(t.game.result).toMatchObject({ kind: "no_picks", entries: [] });
    t.until("winner");
    expect(champions(t.game)).toEqual(["p1"]);
  });

  it("shares the win on a dead heat and names nobody when nobody scored", () => {
    const row = { score: 5, finalPoints: 1, votes: 1, sweeps: 0 };
    const game = table(3).game;
    expect(champions({ ...game, tally: { a: row, b: row, c: { ...row, finalPoints: 0 } } })).toEqual(["a", "b"]);
    expect(champions(game)).toEqual([]);
  });
});

describe("player prompts", () => {
  const written = () => {
    const t = table(4, { mode: "player_prompts" });
    expect(t.state.phase).toBe("write");
    for (let i = 0; i < 4; i++) t.send({ type: "write", id: `p${i}`, text: `Mine ${i}` });
    return t;
  };
  it("gives every written prompt a round", () => {
    const t = written();
    t.until("prompt");
    expect(t.game.rounds.map((r) => r.text).sort()).toEqual(["Mine 0", "Mine 1", "Mine 2", "Mine 3"]);
  });
  it("fills in with house prompts when few are written", () => {
    const t = table(3, { mode: "player_prompts" });
    t.send({ type: "write", id: "p1", text: "Only one" });
    t.until("prompt");
    expect(t.game.rounds).toHaveLength(3);
    expect(t.game.rounds.filter((r) => r.authorId)).toHaveLength(1);
  });
  it("doubles the author's vote, pays correct guesses, and stops the author voting for themselves", () => {
    const t = written();
    pickAll(t, ["p0", "p1", "p2", "p3"]);
    t.until("vote");
    const author = currentRound(t.game).authorId!;
    const [a, b, c] = players(t.state).map((p) => p.id).filter((id) => id !== author) as [string, string, string];
    expect(t.send({ type: "vote", id: author, songs: [t.songOf(author)] })).toBe("bad_vote");
    expect(t.send({ type: "guess", id: author, authorId: a })).toBe("bad_guess");
    t.send({ type: "vote", id: author, songs: [t.songOf(a)] });
    t.send({ type: "vote", id: a, songs: [t.songOf(b)] });
    t.send({ type: "guess", id: c, authorId: author });
    t.send({ type: "guess", id: b, authorId: a });
    t.until("scores");
    expect([t.score(a), t.score(b), t.score(c)]).toEqual([200, 100, 50]);
  });
});

describe("people coming and going", () => {
  it("keeps a seat all game, but hands on VIP after two minutes", () => {
    const t = table(3);
    t.send({ type: "disconnect", id: "p0" });
    t.until("winner");
    expect(players(t.state)).toHaveLength(3);
    expect(t.state.vipId).toBe("p1");
    t.send({ type: "again", id: "p1" });
    t.clock();
    expect(t.state.members.map((m) => m.id)).toEqual(["p1", "p2"]);
  });
  it("seats the audience for the next game", () => {
    const t = table(3);
    t.send({ type: "join", id: "late", name: "Late" });
    t.until("winner");
    t.send({ type: "again", id: "p0" });
    expect(players(t.state).map((p) => p.id)).toContain("late");
  });
  it("seats a locked phone for the next game too, after the people who are looking", () => {
    const t = table(7);
    for (const id of ["locked", "here"]) t.send({ type: "join", id, name: id });
    t.send({ type: "disconnect", id: "locked" });
    t.send({ type: "again", id: "p0" });
    expect(players(t.state).map((p) => p.id)).toContain("here");
    t.send({ type: "kick", id: "p0", targetId: "p6" });
    t.send({ type: "start", id: "p0", seed: 5, pool: POOL });
    t.send({ type: "again", id: "p0" });
    expect(players(t.state).map((p) => p.id)).toContain("locked");
  });
});

it("never breaks under random play, and always reaches a winner", () => {
  const step = fc.tuple(fc.integer({ min: 0, max: 11 }), fc.integer({ min: 0, max: 11 }), fc.integer({ min: 0, max: 30_000 }), fc.integer({ min: 0, max: 9 }));
  fc.assert(
    fc.property(fc.constantFrom<Settings["mode"]>("classic", "player_prompts"), fc.integer({ min: 3, max: 8 }), fc.array(step, { maxLength: 150 }), (mode, n, steps) => {
      const t = table(n, { mode });
      let last = 0;
      const check = () => {
        const s = t.state;
        expect(players(s).length).toBeLessThanOrEqual(MAX_PLAYERS);
        expect(players(s).some((p) => p.id === s.vipId)).toBe(true);
        if (!s.game) return;
        expect(new Set(s.game.picks.map((p) => p.playerId)).size).toBe(s.game.picks.length);
        for (const [id, songs] of Object.entries(s.game.ballots)) for (const i of songs) expect(s.game.picks[i]!.playerId).not.toBe(id);
        for (const a of s.game.bonus.answers) expect(a.likes).not.toContain(a.playerId);
        const total = Object.values(s.game.tally).reduce((a, r) => a + r.score, 0);
        expect(total).toBeGreaterThanOrEqual(last);
        last = total;
      };
      for (const [who, what, dt, x] of steps) {
        if (t.state.phase === "winner") break;
        t.now += dt;
        const id = `p${who}`;
        const events: RoomEvent[] = [
          { type: "join", id, name: id }, { type: "disconnect", id }, { type: "reconnect", id }, { type: "write", id, text: `w${x}` },
          { type: "pick", id, track: track(`s${x}`) }, { type: "vote", id, songs: [x] }, { type: "vote", id, songs: [x, (x + 1) % 4, (x + 2) % 4] },
          { type: "guess", id, authorId: `p${x}` }, { type: "next", id }, { type: "tick" },
          { type: "bonus", id, prompt: x % 3, track: track(`b${x}`) }, { type: "like", id, answer: x, on: x !== 3 },
        ];
        if (!(what === 0 && t.state.members.some((m) => m.id === id))) t.send(events[what]!);
        check();
      }
      t.until("winner");
      check();
      const kinds = t.effects.filter((e) => e.type !== "member_removed").map((e) => e.type);
      kinds.forEach((k, i) => expect(k).toBe(i % 2 ? "pause" : "play"));
      expect(kinds.length % 2).toBe(0);
    }),
    { numRuns: 400 },
  );
});

describe("songs without points and the end of the game", () => {
  const voted = (n: number, votes: Record<string, string>) => {
    const t = table(n);
    pickAll(t, players(t.state).map((p) => p.id));
    t.until("vote");
    for (const [voter, of] of Object.entries(votes)) expect(t.send({ type: "vote", id: voter, songs: [t.songOf(of)] })).toBeUndefined();
    t.until("reveal");
    return t;
  };
  it("shows all songs without points together, then the rest one by one", () => {
    const t = voted(4, { p1: "p0", p2: "p0", p3: "p1" });
    expect(t.game.shown).toBe(2);
    t.clock();
    expect(t.game.shown).toBe(3);
  });
  it("shows everything at once when nobody votes, and a single zero alone", () => {
    expect(voted(3, {}).game.shown).toBe(3);
    expect(voted(3, { p0: "p1", p1: "p0", p2: "p0" }).game.shown).toBe(1);
  });
  it("remembers every song of the game, and how early the last pick came", () => {
    const t = table(3);
    for (let round = 0; round < 4; round++) {
      pickAll(t, ["p0", "p1", "p2"]);
      expect(t.game.spareMs).toBeGreaterThan(70_000);
      t.until("scores");
      t.clock();
    }
    expect(t.state.phase).toBe("winner");
    expect(t.game.played.map((p) => p.round)).toEqual([1, 1, 1, 2, 2, 2, 3, 3, 3, 4, 4, 4]);
  });
});
