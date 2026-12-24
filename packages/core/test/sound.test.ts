import { describe, expect, it } from "vitest";
import { BACK_MS, initialRoom, nextDeadline, players, reduce, wake, type Effect, type PoolPrompt, type RoomEvent, type RoomState, type Track } from "../src/index.ts";

const POOL: PoolPrompt[] = Array.from({ length: 20 }, (_, i) => ({ id: `q${i}`, text: `Prompt ${i}`, type: `t${i % 4}`, pack: "family", final: i % 4 === 0 }));
const track = (title: string): Track => ({ uri: `t:${title}`, title, artist: "Someone", durationMs: 200_000, explicit: false, artUrl: null, isrc: null });

function game() {
  let state: RoomState = initialRoom();
  let now = 1000;
  const t = {
    get state() { return state; },
    get now() { return now; },
    send(event: RoomEvent): { error?: string; effects: Effect[] } {
      const r = reduce(state, event, now);
      state = r.state;
      return { effects: r.effects, ...(r.error ? { error: r.error } : {}) };
    },
    /** Lets time pass, with the ticks the shell would send. */
    wait(ms: number): Effect[] {
      const end = now + ms;
      const effects: Effect[] = [];
      for (let next = nextDeadline(state); next !== null && next <= end; next = nextDeadline(state)) {
        now = Math.max(now, next);
        effects.push(...t.send({ type: "tick" }).effects);
      }
      now = end;
      return effects;
    },
    until(done: () => boolean) {
      for (let i = 0; !done(); i++) {
        if (i > 300) throw new Error(`stuck in ${state.phase}`);
        t.wait(Math.max(0, nextDeadline(state)! - now));
      }
    },
    clip() {
      t.until(() => state.phase === "pick");
      players(state).forEach((p) => t.send({ type: "pick", id: p.id, track: track(p.id) }));
      t.until(() => state.phase === "listen" && state.game!.listen.stage === "clip");
    },
  };
  for (const id of ["p0", "p1", "p2"]) t.send({ type: "join", id, name: id });
  t.send({ type: "start", id: "p0", seed: 5, pool: POOL });
  return t;
}
const uri = (t: ReturnType<typeof game>) => t.state.game!.picks[t.state.game!.listen.song]!.track.uri;

describe("losing the sound", () => {
  it("holds the interrupted song and plays it again from its start, after a short beat, without anyone tapping", () => {
    const t = game();
    t.clip();
    const whole = t.state.deadline! - t.now;
    const song = uri(t);
    t.wait(12_000);
    expect(t.send({ type: "sound_lost", why: "speaker" }).effects).toEqual([{ type: "pause" }]);
    expect(t.state.paused).toMatchObject({ reason: "speaker" });
    expect(t.wait(60 * 60_000)).toEqual([]);
    expect(t.send({ type: "sound_back" }).effects).toEqual([]);
    expect(t.state.paused).toMatchObject({ reason: "speaker", backAt: t.now + BACK_MS });
    expect(t.wait(BACK_MS)).toEqual([{ type: "play", uri: song, positionMs: 60_000 }]);
    expect(t.state).toMatchObject({ paused: null, deadline: t.now + whole });
    expect(t.state.game!.picks.some((p) => p.failed)).toBe(false);
  });

  it("holds the clock in the other phases, and gives the time back", () => {
    const t = game();
    t.until(() => t.state.phase === "scores");
    t.wait(1_000);
    const left = t.state.deadline! - t.now;
    expect(t.send({ type: "sound_lost", why: "login" }).effects).toEqual([]);
    t.wait(100_000);
    expect(t.state.phase).toBe("scores");
    t.send({ type: "sound_back" });
    t.wait(BACK_MS);
    expect(t.state.deadline! - t.now).toBe(left);
  });

  it("starts the beat again when the sound goes away during it", () => {
    const t = game();
    t.clip();
    t.send({ type: "sound_lost", why: "speaker" });
    t.send({ type: "sound_back" });
    t.wait(BACK_MS - 1);
    t.send({ type: "sound_lost", why: "login" });
    expect(t.wait(100_000)).toEqual([]);
    expect(t.state.paused).toMatchObject({ reason: "login", backAt: null });
  });

  it("is ignored in the lobby, on the winner screen, and when no song is left to play", () => {
    expect(reduce(initialRoom(), { type: "sound_lost", why: "speaker" }, 5).state).toEqual(initialRoom());
    const t = game();
    t.until(() => t.state.phase === "scores" && t.state.game!.round === t.state.game!.rounds.length - 1);
    t.send({ type: "sound_lost", why: "speaker" });
    expect(t.state.paused).toBeNull();
    // Without an answer from Spotify the last song may still be running, so that one does hold.
    t.send({ type: "sound_lost", why: "network" });
    expect(t.state.paused?.reason).toBe("network");
    t.send({ type: "sound_back" });
    t.until(() => t.state.phase === "winner");
    t.send({ type: "sound_lost", why: "network" });
    expect(t.state.paused).toBeNull();
  });
});

describe("the VIP stays in charge", () => {
  it("never undoes a pause the VIP made", () => {
    const t = game();
    t.clip();
    t.send({ type: "pause", id: "p0" });
    const held = t.state;
    t.send({ type: "sound_lost", why: "speaker" });
    t.send({ type: "sound_back" });
    expect(t.wait(100_000)).toEqual([]);
    expect(t.state).toEqual(held);
  });

  it("can turn a sound pause, or the beat after it, into their own", () => {
    const t = game();
    t.clip();
    t.send({ type: "sound_lost", why: "speaker" });
    expect(t.send({ type: "pause", id: "p1" }).error).toBe("not_vip");
    t.send({ type: "sound_back" });
    expect(t.send({ type: "pause", id: "p0" })).toEqual({ effects: [] });
    expect(t.wait(100_000)).toEqual([]);
    expect(t.state.paused?.reason).toBe("vip");
    expect(t.send({ type: "pause", id: "p0" }).error).toBe("wrong_phase");
    expect(t.send({ type: "resume", id: "p0" }).effects).toMatchObject([{ type: "play", positionMs: 60_000 }]);
  });

  it("can continue or skip by hand, and a skipped song doesn't count as failed", () => {
    const t = game();
    t.clip();
    const song = uri(t);
    t.send({ type: "sound_lost", why: "speaker" });
    expect(t.send({ type: "resume", id: "p0" }).effects).toEqual([{ type: "play", uri: song, positionMs: 60_000 }]);
    t.send({ type: "sound_lost", why: "speaker" });
    expect(t.send({ type: "next", id: "p0" }).error).toBeUndefined();
    expect(t.state).toMatchObject({ paused: null, phase: "listen", game: { listen: { song: 1, stage: "card" } } });
    expect(t.state.game!.picks[0]!.failed).toBe(false);
  });
});

it("after a restart waits for the VIP, because nobody may be back yet", () => {
  const t = game();
  t.clip();
  t.send({ type: "sound_lost", why: "speaker" });
  t.send({ type: "sound_back" });
  const s = wake(t.state, t.now, 5);
  expect(s.paused).toMatchObject({ reason: "restart", backAt: null, elapsedMs: 0 });
  expect(reduce(s, { type: "sound_back" }, 10).state.paused?.reason).toBe("restart");
});
