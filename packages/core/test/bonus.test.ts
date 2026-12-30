import { describe, expect, it } from "vitest";
import { bonusFavorite, initialRoom, nextDeadline, owes, players, reduce, type PoolPrompt, type RoomEvent, type RoomState, type Settings, type Track } from "../src/index.ts";

const POOL: PoolPrompt[] = Array.from({ length: 80 }, (_, i) => ({ id: `q${i}`, text: `Prompt ${i}`, type: `t${i % 4}`, pack: "family", final: i % 5 === 0 }));
const track = (title: string, explicit = false): Track => ({ uri: `t:${title}`, title, artist: "Someone", durationMs: 200_000, explicit, artUrl: null, isrc: null });

function start(n: number, settings: Partial<Settings> = {}) {
  let state: RoomState = initialRoom();
  let now = 0;
  const t = {
    get s() { return state; },
    get g() { return state.game!; },
    get now() { return now; },
    send(event: RoomEvent) {
      const r = reduce(state, event, now);
      state = r.state;
      return r.error;
    },
    until(phase: RoomState["phase"]) {
      for (let i = 0; state.phase !== phase; i++) {
        if (i > 300) throw new Error(`never reached ${phase}`);
        now = Math.max(now, nextDeadline(state)!);
        t.send({ type: "tick" });
      }
    },
    pick: (id: string) => t.send({ type: "pick", id, track: track(`${id} ${state.game!.round}`) }),
    bonus: (id: string, prompt: number, explicit = false) => t.send({ type: "bonus", id, prompt, track: track(`bonus ${id} ${prompt}`, explicit) }),
    like: (id: string, answer: number, on = true) => t.send({ type: "like", id, answer, on }),
    score: (id: string) => state.game!.tally[id]!.score,
  };
  for (let i = 0; i < n; i++) t.send({ type: "join", id: `p${i}`, name: `P${i}` });
  t.send({ type: "settings", id: "p0", settings: { ...state.settings, ...settings } });
  expect(t.send({ type: "start", id: "p0", seed: 5, pool: POOL })).toBeUndefined();
  t.until("pick");
  return t;
}

describe("bonus prompts", () => {
  it("are only for players who are done, in order, once each", () => {
    const t = start(4);
    expect(t.bonus("p0", 0)).toBe("too_soon");
    t.pick("p0");
    expect(t.bonus("p0", 1)).toBe("not_found");
    expect(t.bonus("p0", 0)).toBeUndefined();
    expect(t.bonus("p0", 0)).toBe("already_picked");
    expect(t.like("p1", 0)).toBe("too_soon");
    for (let i = 1; i < t.g.bonus.prompts.length; i++) expect(t.bonus("p0", i)).toBeUndefined();
    expect(t.bonus("p0", t.g.bonus.prompts.length)).toBe("not_found");
    t.send({ type: "join", id: "late", name: "Late" });
    expect(t.bonus("late", 0)).toBe("players_only");
    expect(t.like("late", 0)).toBe("players_only");
  });

  it("pay ten points a like, fifty at most, and never for your own", () => {
    const t = start(8);
    for (let i = 0; i < 7; i++) t.pick(`p${i}`);
    t.bonus("p0", 0);
    t.bonus("p1", 0);
    expect(t.like("p0", 0)).toBe("bad_vote");
    expect(t.like("p0", 9)).toBe("not_found");
    for (let i = 1; i < 7; i++) t.like(`p${i}`, 0);
    // A second tap from the same phone counts once, and a like can be taken back.
    t.like("p0", 1);
    t.like("p0", 1);
    t.like("p2", 1);
    t.like("p2", 1, false);
    expect(t.score("p0")).toBe(0);
    expect(bonusFavorite(t.g)?.playerId).toBe("p0");
    t.pick("p7");
    t.until("listen");
    expect([t.score("p0"), t.score("p1"), t.score("p2")]).toEqual([50, 10, 0]);
    expect(t.bonus("p0", 1)).toBe("wrong_phase");
    expect(t.like("p3", 1)).toBe("wrong_phase");
    // Paid once, however the round goes on.
    t.until("scores");
    expect(Object.values(t.g.tally).reduce((a, r) => a + r.score, 0)).toBe(60);
  });

  it("never hold up the round", () => {
    const quiet = start(3), busy = start(3);
    for (const t of [quiet, busy]) t.pick("p0");
    busy.bonus("p0", 0);
    for (const t of [quiet, busy]) for (const id of ["p1", "p2"]) t.pick(id);
    expect(busy.s.deadline).toBe(quiet.s.deadline);
    expect(busy.s.deadline).toBe(busy.now + 1_000);
  });

  it("keep the scoreboard up longer only when there is a favorite to read", () => {
    const quiet = start(3), busy = start(3);
    for (const t of [quiet, busy]) for (const id of ["p0", "p1"]) t.pick(id);
    busy.bonus("p0", 0);
    busy.like("p1", 0);
    for (const t of [quiet, busy]) {
      t.pick("p2");
      t.until("scores");
    }
    expect(busy.s.deadline! - busy.now - (quiet.s.deadline! - quiet.now)).toBe(2_500);
  });

  it("follow the explicit setting", () => {
    const t = start(3, { explicit: false });
    t.pick("p0");
    expect(t.bonus("p0", 0, true)).toBe("explicit");
    expect(t.bonus("p0", 0)).toBeUndefined();
  });

  it("never spoil this game's own prompts, and don't come back once somebody answered them", () => {
    const t = start(4);
    const seen: string[] = [];
    for (let round = 0; round < t.g.rounds.length; round++) {
      t.until("pick");
      const own = t.g.rounds.map((r) => r.promptId);
      const { prompts } = t.g.bonus;
      expect(prompts).toHaveLength(6);
      expect(prompts.filter((p) => own.includes(p.id) || seen.includes(p.id))).toEqual([]);
      t.pick("p0");
      t.bonus("p0", 0);
      seen.push(prompts[0]!.id);
      t.until("scores");
      expect(t.s.usedPrompts).toContain(prompts[0]!.id);
      if (round + 1 < t.g.rounds.length) t.until("prompt");
    }
  });

  it("wait for both songs in head to head", () => {
    const t = start(4, { mode: "clash" });
    const [first, second] = owes(t.g, "p0");
    t.send({ type: "pick", id: "p0", track: track("one"), duel: first });
    expect(t.bonus("p0", 0)).toBe("too_soon");
    t.send({ type: "pick", id: "p0", track: track("two"), duel: second });
    expect(t.bonus("p0", 0)).toBeUndefined();
    expect(players(t.s)).toHaveLength(4);
  });
});
