import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  audience, canStart, initialRoom, isCleanCode, makeRoomCode, MAX_AUDIENCE, MAX_PLAYERS, nextDeadline, players,
  reduce, SEAT_HOLD_MS, seededRng, type RoomEvent, type RoomState,
} from "../src/index.ts";

const run = (events: RoomEvent[], from = initialRoom(), now = 0) =>
  events.reduce((s, e) => reduce(s, e, now).state, from);
const join = (n: number, from = 0): RoomEvent[] =>
  Array.from({ length: n }, (_, i) => ({ type: "join", id: `p${from + i}`, name: `Name${from + i}` }));

describe("lobby rules", () => {
  it("makes the first player VIP", () => expect(run(join(2)).vipId).toBe("p0"));

  it("needs three connected players and the VIP to start", () => {
    expect(reduce(run(join(2)), { type: "start", id: "p0" }, 0).error).toBe("not_enough_players");
    const three = run(join(3));
    expect(reduce(three, { type: "start", id: "p1" }, 0).error).toBe("not_vip");
    expect(reduce(three, { type: "start", id: "p0" }, 0).state.phase).toBe("started");
    expect(canStart(run([{ type: "disconnect", id: "p2" }], three))).toBe(false);
  });

  it("sends the ninth player and late joiners to the audience", () => {
    const nine = run(join(9));
    expect(players(nine)).toHaveLength(MAX_PLAYERS);
    expect(audience(nine).map((m) => m.id)).toEqual(["p8"]);
    const late = run([{ type: "start", id: "p0" }, ...join(1, 50)], run(join(3)));
    expect(audience(late).map((m) => m.id)).toEqual(["p50"]);
  });

  it("refuses blank and duplicate names, ignoring case", () => {
    expect(reduce(initialRoom(), { type: "join", id: "x", name: "" }, 0).error).toBe("name_required");
    expect(reduce(run(join(1)), { type: "join", id: "x", name: "NAME0" }, 0).error).toBe("name_taken");
  });

  it("holds a seat for 120 seconds, then frees it and passes VIP on", () => {
    const s = reduce(run(join(3)), { type: "disconnect", id: "p0" }, 1000).state;
    expect(nextDeadline(s)).toBe(1000 + SEAT_HOLD_MS);
    expect(reduce(s, { type: "tick" }, 1000 + SEAT_HOLD_MS - 1).state).toBe(s);
    const back = reduce(s, { type: "reconnect", id: "p0" }, 5000).state;
    expect(back.vipId).toBe("p0");
    expect(nextDeadline(back)).toBeNull();
    const gone = reduce(s, { type: "tick" }, 1000 + SEAT_HOLD_MS);
    expect(gone.state.vipId).toBe("p1");
    expect(gone.effects).toEqual([{ type: "member_removed", id: "p0" }]);
  });
});

describe("invariants under random play", () => {
  const id = fc.integer({ min: 0, max: 14 }).map((n) => `p${n}`);
  const event: fc.Arbitrary<RoomEvent> = fc.oneof(
    { weight: 4, arbitrary: id.map((i): RoomEvent => ({ type: "join", id: i, name: i })) },
    id.map((i): RoomEvent => ({ type: "disconnect", id: i })),
    id.map((i): RoomEvent => ({ type: "reconnect", id: i })),
    id.map((i): RoomEvent => ({ type: "start", id: i })),
    fc.constant<RoomEvent>({ type: "tick" }),
  );
  const holds = (s: RoomState) => {
    expect(players(s).length).toBeLessThanOrEqual(MAX_PLAYERS);
    expect(audience(s).length).toBeLessThanOrEqual(MAX_AUDIENCE);
    expect(new Set(s.members.map((m) => m.id)).size).toBe(s.members.length);
    if (players(s).length) expect(players(s).some((m) => m.id === s.vipId)).toBe(true);
    else expect(s.vipId).toBeNull();
  };
  it("always has one seated VIP, unique ids and capped seats", () => {
    fc.assert(
      fc.property(fc.array(fc.tuple(event, fc.integer({ min: 0, max: 90_000 })), { maxLength: 80 }), (steps) => {
        let s = initialRoom();
        let now = 0;
        for (const [e, dt] of steps) {
          now += dt;
          const before = JSON.stringify(s);
          const next = reduce(s, e, now);
          expect(JSON.stringify(s)).toBe(before);
          s = next.state;
          holds(s);
        }
      }),
      { numRuns: 500 },
    );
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
