import { describe, expect, it } from "vitest";
import { initialRoom, nextDeadline, reduce, LOBBY_HOLD_MS, wake, type RoomState } from "../src/index.ts";

const member = (id: string, disconnectedAt: number | null = null) => ({ id, name: id, role: "player" as const, disconnectedAt });
const running: RoomState = { ...initialRoom(), phase: "scores", phaseStartedAt: 1_000, deadline: 9_000, vipId: "a", members: [member("a"), member("b"), member("c", 500)] };

describe("waking up a saved room", () => {
  it("holds a running show with the time it had left, whatever the new clock says", () => {
    for (const now of [0, 5_000, 10_000_000]) {
      const s = wake(running, 4_000, now);
      expect(s).toMatchObject({ deadline: null, paused: { reason: "restart", elapsedMs: 3_000, leftMs: 5_000 } });
      const back = reduce(reduce(s, { type: "reconnect", id: "a" }, now + 10).state, { type: "resume", id: "a" }, now + 20);
      expect(back.error).toBeUndefined();
      expect(back.state).toMatchObject({ paused: null, deadline: now + 5_020 });
    }
  });
  it("gives everyone a fresh seat hold", () => {
    const s = wake({ ...running, phase: "lobby", deadline: null }, 4_000, 50);
    expect(s.paused).toBeNull();
    expect(nextDeadline(s)).toBe(50 + LOBBY_HOLD_MS);
    expect(reduce(s, { type: "tick" }, 49 + LOBBY_HOLD_MS).state.members).toHaveLength(3);
    expect(reduce(s, { type: "tick" }, 50 + LOBBY_HOLD_MS).state.members).toHaveLength(0);
  });
  it("keeps an existing pause as it was", () => {
    const paused = { reason: "music" as const, elapsedMs: 1, leftMs: 2, backAt: null };
    expect(wake({ ...running, deadline: null, paused }, 4_000, 0).paused).toEqual(paused);
  });
});
