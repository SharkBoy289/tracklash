import type { RevealCard, RoomView } from "@tracklash/protocol";
import { describe, expect, it } from "vitest";
import { captionFor, soundFor } from "../src/show.ts";

const player = (id: string, done = false): RoomView["players"][number] => ({ id, name: id, isVip: false, connected: true, removed: false, done, score: null });
const view = (over: Partial<RoomView>): RoomView => ({
  code: "ABCD", phase: "lobby", endsInMs: null, phaseMs: null, paused: null, settings: { mode: "classic", pack: "family", extendedTimers: false },
  players: [player("a")], audienceCount: 0, minPlayers: 3, maxPlayers: 8, canStart: false,
  round: { number: 1, total: 4, text: "x", multiplier: 1, final: false, byPlayer: false }, playing: null, songs: null, reveal: null, champions: null, you: null, ...over,
});
const card = (over: Partial<RevealCard> = {}): RevealCard => ({ title: "t", artist: "a", artUrl: null, failed: false, pickedBy: "a", votes: [], audienceRank: null, sweep: false, points: 100, ...over });
const reveal = (...cards: RevealCard[]) => view({ phase: "reveal", reveal: { kind: "votes", cards, hidden: 1, author: null } });
const listen = (n: number) => view({ phase: "listen", playing: { title: "t", artist: "a", artUrl: null, number: n, total: 3, stage: "clip" } });

describe("sounds", () => {
  it("marks arrivals, locked picks, reveals and the win", () => {
    expect(soundFor(view({}), view({ players: [player("a"), player("b")] }))).toBe("join");
    expect(soundFor(view({ phase: "pick" }), view({ phase: "pick", players: [player("a", true)] }))).toBe("lock");
    expect(soundFor(view({ phase: "vote" }), reveal(card()))).toBe("reveal");
    expect(soundFor(reveal(card()), reveal(card(), card({ sweep: true })))).toBe("sweep");
    expect(soundFor(view({ phase: "scores" }), view({ phase: "winner" }))).toBe("win");
  });
  it("stays silent on a reload, when nothing changed, and always during songs", () => {
    expect(soundFor(null, reveal(card()))).toBeNull();
    expect(soundFor(reveal(card()), reveal(card()))).toBeNull();
    expect(soundFor(view({ phase: "pick", players: [player("a")] }), { ...listen(1), players: [player("a", true)] })).toBeNull();
    expect(soundFor(listen(1), listen(2))).toBeNull();
  });
});

describe("captions", () => {
  it("fit the moment and never give away an unplayed detail", () => {
    expect(captionFor(view({ phase: "vote" }))).toBeNull();
    expect(captionFor(listen(1))).not.toBe(captionFor(listen(2)));
    expect(captionFor(reveal(card({ points: 0 })))).not.toBe(captionFor(reveal(card())));
    expect(captionFor(view({ phase: "winner", champions: [] }))).toBeNull();
  });
});
