import { describe, expect, it } from "vitest";
import { canHurry, initialRoom, nextDeadline, players, reduce, skipVotes, type Effect, type PoolPrompt, type RoomEvent, type RoomState, type Track } from "../src/index.ts";

const POOL: PoolPrompt[] = Array.from({ length: 20 }, (_, i) => ({ id: `q${i}`, text: `Prompt ${i}`, type: `t${i % 4}`, pack: "family", final: i % 4 === 0 }));
const track = (title: string): Track => ({ uri: `t:${title}`, title, artist: "Someone", durationMs: 200_000, explicit: false, artUrl: null, isrc: null });

function game(n = 4) {
  let state: RoomState = initialRoom();
  let now = 1000;
  const t = {
    get state() { return state; },
    get now() { return now; },
    wait(ms: number) { now += ms; },
    send(event: RoomEvent): { error?: string; effects: Effect[] } {
      const r = reduce(state, event, now);
      state = r.state;
      return { effects: r.effects, ...(r.error ? { error: r.error } : {}) };
    },
    until(done: () => boolean) {
      for (let i = 0; !done(); i++) {
        if (i > 200) throw new Error(`stuck in ${state.phase}`);
        now = Math.max(now, nextDeadline(state)!);
        t.send({ type: "tick" });
      }
    },
    /** Everyone picks, then on to the given song's clip. */
    clip(song = 0) {
      t.until(() => state.phase === "pick");
      players(state).filter((p) => p.disconnectedAt === null).forEach((p) => t.send({ type: "pick", id: p.id, track: track(p.id) }));
      t.until(() => state.phase === "listen" && state.game!.listen.stage === "clip" && state.game!.listen.song === song);
    },
  };
  for (let i = 0; i < n; i++) t.send({ type: "join", id: `p${i}`, name: `P${i}` });
  t.send({ type: "start", id: "p0", seed: 5, pool: POOL });
  return t;
}
const playing = (t: ReturnType<typeof game>) => t.state.game!.picks[t.state.game!.listen.song]!;

describe("pausing", () => {
  it("stops the song, holds the clock for as long as it takes, and continues from the same spot", () => {
    const t = game();
    t.until(() => t.state.phase === "pick");
    t.clip();
    const started = t.now;
    const left = t.state.deadline! - t.now;
    t.wait(12_000);
    expect(t.send({ type: "pause", id: "p1" }).error).toBe("not_vip");
    expect(t.send({ type: "pause", id: "p0" }).effects).toEqual([{ type: "pause" }]);
    expect(t.send({ type: "pause", id: "p0" }).error).toBe("wrong_phase");
    expect(nextDeadline(t.state)).toBeNull();
    t.wait(60 * 60_000);
    t.send({ type: "tick" });
    expect(t.state.phase).toBe("listen");
    const { effects } = t.send({ type: "resume", id: "p0" });
    expect(effects).toEqual([{ type: "play", uri: playing(t).track.uri, positionMs: 60_000 + 12_000 }]);
    expect(t.state.deadline! - t.now).toBe(left - 12_000);
    expect(started).toBeLessThan(t.now);
  });

  it("lets players finish while paused, then moves on soon after continuing", () => {
    const t = game();
    t.until(() => t.state.phase === "pick");
    t.send({ type: "pause", id: "p0" });
    players(t.state).forEach((p) => expect(t.send({ type: "pick", id: p.id, track: track(p.id) }).error).toBeUndefined());
    expect(t.state.phase).toBe("pick");
    expect(t.send({ type: "next", id: "p0" }).error).toBe("wrong_phase");
    expect(t.send({ type: "resume", id: "p0" }).effects).toEqual([]);
    expect(t.state.deadline! - t.now).toBe(1_000);
  });

  it("hands the controls on when the VIP vanishes during a pause", () => {
    const t = game();
    t.send({ type: "pause", id: "p0" });
    t.send({ type: "disconnect", id: "p0" });
    t.until(() => t.state.vipId === "p1");
    expect(t.send({ type: "resume", id: "p1" }).error).toBeUndefined();
  });
});

describe("songs that won't play", () => {
  it("skips one, but stops the show when two in a row fail", () => {
    const t = game();
    t.clip();
    t.send({ type: "play_failed", uri: playing(t).track.uri });
    expect(t.state.game!.listen).toEqual({ song: 1, stage: "card" });
    t.until(() => t.state.game!.listen.stage === "clip");
    t.send({ type: "play_failed", uri: playing(t).track.uri });
    expect(t.state.paused?.reason).toBe("music");
    expect(t.state.game!.listen).toEqual({ song: 1, stage: "clip" });
    // Continuing plays the whole clip from its start.
    expect(t.send({ type: "resume", id: "p0" }).effects).toEqual([{ type: "play", uri: playing(t).track.uri, positionMs: 60_000 }]);
    expect(t.state.game!.picks.map((p) => p.failed)).toEqual([true, false, false, false]);
  });

  it("lets the VIP skip past it instead", () => {
    const t = game();
    t.clip();
    t.send({ type: "play_failed", uri: playing(t).track.uri });
    t.until(() => t.state.game!.listen.stage === "clip");
    t.send({ type: "play_failed", uri: playing(t).track.uri });
    expect(t.send({ type: "next", id: "p0" }).error).toBeUndefined();
    expect(t.state).toMatchObject({ paused: null, phase: "listen" });
    expect(t.state.game!.listen.song).toBe(2);
    expect(t.state.game!.picks[1]!.failed).toBe(true);
  });
});

describe("not waiting", () => {
  it("needs half the connected players to be done", () => {
    const t = game(4);
    t.until(() => t.state.phase === "pick");
    t.send({ type: "pick", id: "p1", track: track("a") });
    expect(canHurry(t.state)).toBe(false);
    expect(t.send({ type: "next", id: "p0" }).error).toBe("too_soon");
    t.send({ type: "pick", id: "p2", track: track("b") });
    expect(t.send({ type: "next", id: "p1" }).error).toBe("not_vip");
    expect(t.send({ type: "next", id: "p0" }).error).toBeUndefined();
    expect(t.state.phase).toBe("listen");
  });
});

describe("removing someone", () => {
  it("frees the seat in the lobby", () => {
    let s = initialRoom();
    const send = (e: RoomEvent) => {
      const r = reduce(s, e, 1);
      s = r.state;
      return r;
    };
    send({ type: "join", id: "a", name: "A" });
    send({ type: "join", id: "b", name: "B" });
    expect(send({ type: "kick", id: "b", targetId: "a" }).error).toBe("not_vip");
    expect(send({ type: "kick", id: "a", targetId: "a" }).error).toBe("not_found");
    expect(send({ type: "kick", id: "a", targetId: "b" }).effects).toEqual([{ type: "member_removed", id: "b" }]);
    expect(s.members.map((m) => m.id)).toEqual(["a"]);
  });

  it("mid-game keeps their song in play, stops waiting for them, and drops them afterwards", () => {
    const t = game(4);
    t.until(() => t.state.phase === "pick");
    t.send({ type: "pick", id: "p3", track: track("p3") });
    for (const id of ["p0", "p1"]) t.send({ type: "pick", id, track: track(id) });
    expect(t.state.deadline! - t.now).toBeGreaterThan(1_000);
    t.send({ type: "kick", id: "p0", targetId: "p2" });
    expect(t.state.deadline! - t.now).toBe(1_000);
    t.send({ type: "kick", id: "p0", targetId: "p3" });
    expect(t.send({ type: "kick", id: "p0", targetId: "p3" }).error).toBe("not_found");
    expect(t.state.game!.picks).toHaveLength(3);
    t.until(() => t.state.phase === "winner");
    t.send({ type: "again", id: "p0" });
    expect(t.state.members.map((m) => m.id)).toEqual(["p0", "p1"]);
  });

  it("takes back an audience member's vote", () => {
    const t = game(3);
    t.send({ type: "join", id: "x", name: "X" });
    t.clip();
    t.until(() => t.state.phase === "vote");
    expect(t.send({ type: "vote", id: "x", songs: [0] }).error).toBeUndefined();
    t.send({ type: "kick", id: "p0", targetId: "x" });
    expect(t.state.game!.ballots).toEqual({});
    expect(t.state.members).toHaveLength(3);
  });
});

it("ends the game early and stops the music", () => {
  const t = game();
  t.clip();
  expect(t.send({ type: "again", id: "p1" }).error).toBe("not_vip");
  expect(t.send({ type: "again", id: "p0" }).effects).toEqual([{ type: "pause" }]);
  expect(t.state).toMatchObject({ phase: "lobby", game: null, deadline: null });
  expect(t.send({ type: "again", id: "p0" }).error).toBe("wrong_phase");
});

it("starts over from the TV, but only after the winner", () => {
  const t = game();
  t.clip();
  expect(t.send({ type: "tv_again" }).error).toBe("wrong_phase");
  t.until(() => t.state.phase === "winner");
  // Everybody's phone is gone, and the TV can still go on.
  for (const m of t.state.members) t.send({ type: "disconnect", id: m.id });
  expect(t.send({ type: "tv_again" }).error).toBeUndefined();
  expect(t.state).toMatchObject({ phase: "lobby", game: null });
});

describe("voting to skip a song", () => {
  it("ends the song once more than half want that, and starts the next one from zero", () => {
    const t = game(4);
    t.clip();
    t.wait(5_000);
    t.send({ type: "skip", id: "p1" });
    // The same phone can't vote twice.
    t.send({ type: "skip", id: "p1" });
    t.send({ type: "skip", id: "p2" });
    expect(skipVotes(t.state)).toEqual({ votes: 2, needed: 3 });
    expect(t.state.deadline!).toBeGreaterThan(t.now + 5_000);
    t.send({ type: "skip", id: "p3" });
    expect(t.state.deadline).toBe(t.now);
    expect(t.send({ type: "tick" }).effects).toEqual([{ type: "pause" }]);
    expect(t.send({ type: "skip", id: "p1" }).error).toBe("wrong_phase");
    t.clip(1);
    expect(skipVotes(t.state)).toEqual({ votes: 0, needed: 3 });
  });

  it("gives every song its first three seconds", () => {
    const t = game(3);
    t.clip();
    const start = t.now;
    for (const id of ["p0", "p1"]) t.send({ type: "skip", id });
    expect(t.state.deadline).toBe(start + 3_000);
  });

  it("counts the people who are here: the audience too, but no bots and no lost phones", () => {
    const t = game(3);
    t.send({ type: "again", id: "p0" });
    for (const id of ["b1", "b2", "b3"]) t.send({ type: "join", id, name: id, bot: true });
    t.send({ type: "start", id: "p0", seed: 5, pool: POOL });
    t.send({ type: "join", id: "x", name: "X" });
    t.clip();
    t.wait(5_000);
    expect(skipVotes(t.state).needed).toBe(3);
    t.send({ type: "skip", id: "x" });
    t.send({ type: "skip", id: "p1" });
    expect(t.state.deadline!).toBeGreaterThan(t.now);
    // Two of three is more than half.
    t.send({ type: "disconnect", id: "p2" });
    expect(t.state.deadline).toBe(t.now);
  });

  it("waits while the show is paused, and keeps the votes", () => {
    const t = game(3);
    t.clip();
    t.wait(5_000);
    t.send({ type: "skip", id: "p1" });
    t.send({ type: "pause", id: "p0" });
    expect(t.send({ type: "skip", id: "p2" }).error).toBe("wrong_phase");
    t.send({ type: "disconnect", id: "p2" });
    t.send({ type: "disconnect", id: "p0" });
    t.send({ type: "reconnect", id: "p0" });
    t.send({ type: "resume", id: "p0" });
    expect(skipVotes(t.state)).toEqual({ votes: 1, needed: 2 });
    t.send({ type: "skip", id: "p0" });
    expect(t.state.deadline).toBe(t.now);
  });
});
