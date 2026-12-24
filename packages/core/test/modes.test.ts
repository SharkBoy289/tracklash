import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { canHurry, cases, currentRound, duelNow, initialRoom, nextDeadline, owes, players, promptNow, reduce, type PoolPrompt, type RoomEvent, type RoomState, type Settings, type Track } from "../src/index.ts";

const POOL: PoolPrompt[] = Array.from({ length: 60 }, (_, i) => ({ id: `q${i}`, text: `Prompt ${i}`, type: ["scenario", "mood", "constraint", "personal"][i % 4]!, pack: "family", final: i % 5 === 0 }));
const track = (title: string): Track => ({ uri: `t:${title}`, title, artist: "Someone", durationMs: 200_000, explicit: false, artUrl: null, isrc: null });

function start(n: number, mode: Settings["mode"], seed = 5) {
  let state: RoomState = initialRoom();
  let now = 0;
  const t = {
    get s() { return state; },
    get g() { return state.game!; },
    send(event: RoomEvent) {
      const r = reduce(state, event, now);
      state = r.state;
      return r.error;
    },
    tick() {
      now = Math.max(now, nextDeadline(state)!);
      t.send({ type: "tick" });
    },
    until(phase: RoomState["phase"]) {
      for (let i = 0; state.phase !== phase; i++) {
        if (i > 300) throw new Error(`never reached ${phase}`);
        t.tick();
      }
    },
  };
  for (let i = 0; i < n; i++) t.send({ type: "join", id: `p${i}`, name: `P${i}` });
  t.send({ type: "settings", id: "p0", settings: { ...state.settings, mode } });
  expect(t.send({ type: "start", id: "p0", seed, pool: POOL })).toBeUndefined();
  return t;
}
type Table = ReturnType<typeof start>;
const ids = (t: Table) => players(t.s).map((p) => p.id);
const pickAll = (t: Table) => {
  t.until("pick");
  for (const id of ids(t)) {
    if (currentRound(t.g).duels) for (const duel of owes(t.g, id)) expect(t.send({ type: "pick", id, track: track(`${id} ${duel} ${t.g.round}`), duel })).toBeUndefined();
    else expect(t.send({ type: "pick", id, track: track(`${id} ${t.g.round}`) })).toBeUndefined();
  }
};

describe("Who Picked It?", () => {
  it("uses prompts about people, pays detectives and pays whoever fooled them", () => {
    const t = start(3, "who");
    expect(t.g.rounds.every((r) => POOL.find((p) => p.id === r.promptId)!.type === "personal")).toBe(true);
    pickAll(t);
    t.until("vote");
    const owner = (song: number) => t.g.picks[song]!.playerId;
    const songOf = (id: string) => t.g.picks.findIndex((p) => p.playerId === id);
    expect(t.send({ type: "vote", id: "p0", songs: [songOf("p1")] })).toBe("wrong_phase");
    expect(t.send({ type: "suspect", id: "p0", song: songOf("p0"), playerId: "p1" })).toBe("bad_guess");
    expect(t.send({ type: "suspect", id: "p0", song: songOf("p1"), playerId: "p0" })).toBe("bad_guess");
    // p0 is right about both. p1 and p2 blame each other for p0's song.
    for (const song of cases(t.g, "p0")) t.send({ type: "suspect", id: "p0", song, playerId: owner(song) });
    t.send({ type: "suspect", id: "p1", song: songOf("p0"), playerId: "p2" });
    t.send({ type: "suspect", id: "p2", song: songOf("p0"), playerId: "p1" });
    t.until("reveal");
    expect(t.g.result!.entries.at(-1)).toMatchObject({ playerId: "p0", sweep: true, points: 100, votes: [], fooled: ["p1", "p2"] });
    expect(t.g.tally).toMatchObject({ p0: { score: 300 }, p1: { score: 0 }, p2: { score: 0 } });
    // Zero points here often means "everybody knew", so those songs aren't the opening acts.
    expect(t.g.shown).toBe(1);
  });
  it("moves on as soon as everyone has named every song", () => {
    const t = start(4, "who");
    pickAll(t);
    t.until("vote");
    const before = t.s.deadline!;
    for (const id of ids(t)) for (const song of cases(t.g, id)) expect(t.send({ type: "suspect", id, song, playerId: ids(t).find((x) => x !== id)! })).toBeUndefined();
    expect(t.s.deadline).toBeLessThan(before);
  });
});

it("Who Picked It? uses the whole pack rather than repeating a prompt", () => {
  const small = POOL.filter((p) => p.type !== "personal" || p.final || Number(p.id.slice(1)) < 20);
  const personal = small.filter((p) => p.type === "personal").map((p) => p.id);
  let s = initialRoom();
  const go = (e: RoomEvent) => { s = reduce(s, e, 0).state; };
  for (let i = 0; i < 3; i++) go({ type: "join", id: `p${i}`, name: `P${i}` });
  go({ type: "settings", id: "p0", settings: { ...s.settings, mode: "who" } });
  s = { ...s, usedPrompts: personal };
  go({ type: "start", id: "p0", seed: 3, pool: small });
  expect(s.game!.rounds.filter((r) => personal.includes(r.promptId))).toEqual([]);
});

describe("Head to head", () => {
  it("gives everyone two prompts and two different rivals, at every table size", () => {
    fc.assert(fc.property(fc.integer({ min: 3, max: 8 }), fc.nat(), (n, seed) => {
      const t = start(n, "clash", seed);
      const rounds = t.g.rounds.filter((r) => r.duels);
      expect(rounds).toHaveLength(n <= 4 ? 2 : 1);
      expect(t.g.rounds.at(-1)).toMatchObject({ final: true, multiplier: 3 });
      expect(t.g.rounds.at(-1)!.duels).toBeUndefined();
      const prompts = rounds.flatMap((r) => r.duels!.map((d) => d.promptId));
      expect(new Set(prompts).size).toBe(prompts.length);
      for (const { duels } of rounds) {
        for (const id of ids(t)) {
          const mine = duels!.filter((d) => d.players.includes(id));
          expect(mine).toHaveLength(2);
          expect(new Set(mine.flatMap((d) => d.players)).size).toBe(3);
        }
      }
    }), { numRuns: 60 });
  });
  it("plays one duel after another, and the rivals never vote", () => {
    const t = start(4, "clash");
    pickAll(t);
    const seen: string[] = [];
    for (let duel = 0; duel < 4; duel++) {
      t.until("vote");
      expect(t.g.duel).toBe(duel);
      expect(t.g.picks.map((p) => p.playerId).sort()).toEqual([...duelNow(t.g)!.players].sort());
      seen.push(promptNow(t.g));
      const [rival] = duelNow(t.g)!.players;
      expect(t.send({ type: "vote", id: rival, songs: [0] })).toBe("bad_vote");
      const judges = ids(t).filter((id) => !duelNow(t.g)!.players.includes(id));
      for (const id of judges) expect(t.send({ type: "vote", id, songs: [0] })).toBeUndefined();
      t.until("reveal");
      expect(t.g.result!.entries.at(-1)).toMatchObject({ sweep: true, points: 450 });
      t.tick();
      t.tick();
    }
    expect(new Set(seen).size).toBe(4);
    expect(t.s.phase).toBe("scores");
  });
  it("lets the VIP hurry the judges only once half of them have voted", () => {
    const t = start(6, "clash");
    pickAll(t);
    t.until("vote");
    const judges = ids(t).filter((id) => !duelNow(t.g)!.players.includes(id));
    expect(canHurry(t.s)).toBe(false);
    t.send({ type: "vote", id: judges[0]!, songs: [0] });
    expect(canHurry(t.s)).toBe(false);
    t.send({ type: "vote", id: judges[1]!, songs: [0] });
    expect(canHurry(t.s)).toBe(true);
  });
  it("skips a vote that nobody is left to cast", () => {
    const judgeOf = (t: Table) => ids(t).find((id) => !duelNow(t.g)!.players.includes(id))!;
    for (let seed = 0, tried = 0; tried < 3; seed++) {
      const t = start(3, "clash", seed);
      pickAll(t);
      t.until("listen");
      // The VIP can't be removed.
      if (judgeOf(t) === "p0") continue;
      tried++;
      expect(t.send({ type: "kick", id: "p0", targetId: judgeOf(t) })).toBeUndefined();
      while (t.s.phase === "listen") t.tick();
      expect(t.s.phase).toBe("reveal");
    }
  });
  it("only mentions the spare time once", () => {
    const t = start(4, "clash");
    pickAll(t);
    t.until("listen");
    expect(t.g.spareMs).toBeGreaterThan(40_000);
    t.until("reveal");
    t.until("listen");
    expect(t.g.spareMs).toBeNull();
  });
  it("only calls JINX inside one duel, and refuses a second song for the same prompt", () => {
    const t = start(3, "clash");
    t.until("pick");
    const [a, b] = currentRound(t.g).duels!;
    const [first, rival] = a!.players;
    expect(t.send({ type: "pick", id: first, track: track("x"), duel: 0 })).toBeUndefined();
    expect(t.send({ type: "pick", id: first, track: track("y"), duel: 0 })).toBe("already_picked");
    expect(t.send({ type: "pick", id: rival, track: track("x"), duel: 0 })).toBe("jinx");
    expect(t.send({ type: "pick", id: rival, track: track("x"), duel: 1 })).toBeUndefined();
    expect(b!.players).toContain(rival);
    expect(t.send({ type: "pick", id: first, track: track("z"), duel: 1 })).toBe("already_picked");
  });
  it("gives a lone song the win, skips empty duels, and survives a round without songs", () => {
    const t = start(3, "clash");
    t.until("pick");
    const { duels } = currentRound(t.g);
    t.send({ type: "pick", id: duels![1]!.players[0], track: track("only one"), duel: 1 });
    t.until("reveal");
    expect(t.g).toMatchObject({ duel: 1, result: { kind: "walkover" } });
    t.until("scores");
    t.tick();
    t.until("scores");
    t.tick();
    t.until("winner");
    expect(t.g.played).toHaveLength(1);
  });
});

it("every mode finishes, whatever people do", () => {
  fc.assert(fc.property(fc.constantFrom("who" as const, "clash" as const), fc.integer({ min: 3, max: 8 }), fc.nat(), fc.array(fc.nat({ max: 9 }), { minLength: 30, maxLength: 30 }), (mode, n, seed, moves) => {
    const t = start(n, mode, seed);
    let k = 0;
    const move = () => moves[k++ % moves.length]!;
    for (let i = 0; i < 400 && t.s.phase !== "winner"; i++) {
      const id = `p${move() % n}`;
      if (move() < 6) t.send({ type: "pick", id, track: track(`${move()}`), duel: move() });
      if (move() < 6) t.send({ type: "vote", id, songs: [move() % 3] });
      if (move() < 6) t.send({ type: "suspect", id, song: move(), playerId: `p${move() % n}` });
      if (move() < 1) t.send({ type: "kick", id: t.s.vipId!, targetId: id });
      t.tick();
    }
    expect(t.s.phase).toBe("winner");
    const total = Object.values(t.g.tally).reduce((sum, x) => sum + x.score, 0);
    expect(total % 50).toBe(0);
  }), { numRuns: 100 });
});
