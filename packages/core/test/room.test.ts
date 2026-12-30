import { describe, expect, it } from "vitest";
import {
  audience, canStart, EMBLEMS, initialRoom, isCleanCode, makeRoomCode, MAX_PLAYERS, nextDeadline, players,
  reduce, LOBBY_HOLD_MS, SEAT_HOLD_MS, seededRng, type RoomEvent,
} from "../src/index.ts";

const POOL = Array.from({ length: 12 }, (_, i) => ({ id: `q${i}`, text: `Prompt ${i}`, type: `t${i % 3}`, pack: "family" as const, final: i > 8 }));
const start = (id: string): RoomEvent => ({ type: "start", id, seed: 1, pool: POOL });
const run = (events: RoomEvent[], from = initialRoom(), now = 0) =>
  events.reduce((s, e) => reduce(s, e, now).state, from);
const join = (n: number, from = 0): RoomEvent[] =>
  Array.from({ length: n }, (_, i) => ({ type: "join", id: `p${from + i}`, name: `Name${from + i}` }));

describe("lobby rules", () => {
  it("makes the first player VIP", () => expect(run(join(2)).vipId).toBe("p0"));

  it("needs three connected players and the VIP to start", () => {
    expect(reduce(run(join(2)), start("p0"), 0).error).toBe("not_enough_players");
    const three = run(join(3));
    expect(reduce(three, start("p1"), 0).error).toBe("not_vip");
    expect(reduce(three, start("p0"), 0).state.phase).toBe("prompt");
    expect(canStart(run([{ type: "disconnect", id: "p2" }], three))).toBe(false);
  });

  it("sends the ninth player and late joiners to the audience", () => {
    const nine = run(join(9));
    expect(players(nine)).toHaveLength(MAX_PLAYERS);
    expect(audience(nine).map((m) => m.id)).toEqual(["p8"]);
    const late = run([start("p0"), ...join(1, 50)], run(join(3)));
    expect(audience(late).map((m) => m.id)).toEqual(["p50"]);
  });

  it("refuses blank and duplicate names, ignoring case", () => {
    expect(reduce(initialRoom(), { type: "join", id: "x", name: "" }, 0).error).toBe("name_required");
    expect(reduce(run(join(1)), { type: "join", id: "x", name: "NAME0" }, 0).error).toBe("name_taken");
  });

  it("passes VIP on after two minutes, and frees the seat after ten", () => {
    const s = reduce(run(join(3)), { type: "disconnect", id: "p0" }, 1000).state;
    expect(nextDeadline(s)).toBe(1000 + SEAT_HOLD_MS);
    expect(reduce(s, { type: "tick" }, 1000 + SEAT_HOLD_MS - 1).state).toBe(s);
    const back = reduce(s, { type: "reconnect", id: "p0" }, 5000).state;
    expect(back.vipId).toBe("p0");
    expect(nextDeadline(back)).toBeNull();
    const gone = reduce(s, { type: "tick" }, 1000 + SEAT_HOLD_MS);
    expect(gone.state.vipId).toBe("p1");
    expect(gone.effects).toEqual([]);
    expect(nextDeadline(gone.state)).toBe(1000 + LOBBY_HOLD_MS);
    const freed = reduce(gone.state, { type: "tick" }, 1000 + LOBBY_HOLD_MS);
    expect(freed.effects).toEqual([{ type: "member_removed", id: "p0" }]);
    expect(freed.state.members.map((m) => m.id)).toEqual(["p1", "p2"]);
  });
});

describe("room codes", () => {
  it("are four clean letters and repeat with the same seed", () => {
    const a = seededRng(7), b = seededRng(7);
    for (let i = 0; i < 5000; i++) {
      const code = makeRoomCode(a);
      expect(code).toMatch(/^[BCDFGHJKLMNPQRSTVWXZ]{4}$/);
      expect(isCleanCode(code)).toBe(true);
      expect(makeRoomCode(b)).toBe(code);
    }
  });
  it("filters words that survive without vowels", () => expect(isCleanCode("XFCK")).toBe(false));
});

describe("emblems", () => {
  const emblems = (s: ReturnType<typeof run>) => players(s).map((m) => m.emblem);
  it("gives every player a different one, and the audience none", () => {
    const full = run(join(9));
    expect(new Set(emblems(full)).size).toBe(MAX_PLAYERS);
    expect(emblems(full)).not.toContain(undefined);
    expect(audience(full)[0]!.emblem).toBeUndefined();
  });
  it("lets you choose a free one in the lobby, but not somebody else's", () => {
    const three = run(join(3));
    const free = EMBLEMS.find((e) => !emblems(three).includes(e))!;
    expect(emblems(run([{ type: "emblem", id: "p1", emblem: free }], three))[1]).toBe(free);
    expect(reduce(three, { type: "emblem", id: "p1", emblem: emblems(three)[0]! }, 0).error).toBe("emblem_taken");
    expect(reduce(run([start("p0")], three), { type: "emblem", id: "p1", emblem: free }, 0).error).toBe("wrong_phase");
    expect(reduce(run(join(9)), { type: "emblem", id: "p8", emblem: free }, 0).error).toBe("players_only");
  });
  it("trades with a bot", () => {
    const room = run([...join(1), { type: "join", id: "b1", name: "Bot", bot: true }]);
    const [mine, theirs] = emblems(room);
    expect(emblems(run([{ type: "emblem", id: "p0", emblem: theirs! }], room))).toEqual([theirs, mine]);
  });
});
