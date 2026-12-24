import type { RevealCard, RoomView } from "@tracklash/protocol";
import { describe, expect, it } from "vitest";
import { captionFor, rules, soundFor } from "../src/show.ts";

const player = (id: string, done = false): RoomView["players"][number] => ({ id, name: id, isVip: false, connected: true, removed: false, done, score: null });
const view = (over: Partial<RoomView>): RoomView => ({
  code: "ABCD", phase: "lobby", endsInMs: null, phaseMs: null, paused: null, soundBack: false, settings: { mode: "classic", pack: "family", extendedTimers: false, shortClips: false },
  players: [player("a")], audienceCount: 0, minPlayers: 3, maxPlayers: 8, canStart: false,
  round: { number: 1, total: 4, text: "x", multiplier: 1, final: false, byPlayer: false }, playing: null, songs: null, reveal: null, champions: null, you: null, ...over,
});
const card = (over: Partial<RevealCard> = {}): RevealCard => ({ title: "t", artist: "a", artUrl: null, failed: false, pickedBy: "a", votes: [], audienceRank: null, sweep: false, points: 100, ...over });
const reveal = (...cards: RevealCard[]) => view({ phase: "reveal", reveal: { kind: "votes", cards, hidden: 1, author: null } });
const listen = (n: number) => view({ phase: "listen", playing: { title: "t", artist: "a", artUrl: null, number: n, total: 3, stage: "clip" } });

describe("sounds", () => {
  it("marks arrivals, locked picks, reveals and the win", () => {
    expect(soundFor(view({}), view({ players: [player("a"), player("b")] }))).toBe("join");
    expect(soundFor(view({ phase: "pick" }), view({ phase: "pick", players: [player("a", true), player("b")] }))).toBe("lock");
    expect(soundFor(view({ phase: "pick" }), view({ phase: "pick", players: [player("a", true)] }))).toBe("allin");
    expect(soundFor(reveal(card()), view({ phase: "scores" }))).toBe("race");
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
  it("teach the rules in round one, then switch to jokes", () => {
    const prompt = view({ phase: "prompt" });
    expect(captionFor(prompt)).toContain("Keep it secret");
    expect(captionFor(view({ ...prompt, round: { ...prompt.round!, number: 2 } }))).not.toContain("Keep it secret");
    // The ballot needs the whole screen, and the phones explain voting.
    expect(captionFor(view({ phase: "vote" }))).toBeNull();
    expect(captionFor(listen(1))).toContain("Don't say");
    expect(captionFor(listen(2))).not.toContain("Don't say");
    // A lone song wins without votes, so the voting lesson would be wrong.
    expect(captionFor(view({ phase: "reveal", reveal: { kind: "walkover", cards: [card()], hidden: 0, author: null } }))).not.toContain("Every vote");
  });
  it("explain the mode the VIP chose", () => {
    const { settings } = view({});
    expect(rules(settings).join(" ")).toContain("counts triple");
    expect(rules({ ...settings, mode: "player_prompts" }).join(" ")).toContain("guess who wrote");
  });
  it("notice a tie and a lone vote", () => {
    const second = { number: 2, total: 4, text: "x", multiplier: 1, final: false, byPlayer: false };
    const vote = { name: "b", rank: 1, double: false };
    const last = (...cards: RevealCard[]) => captionFor(view({ round: second, phase: "reveal", reveal: { kind: "votes", cards, hidden: 0, author: null } }));
    expect(last(card(), card())).toContain("A tie");
    expect(last(card({ points: 0 }), card({ votes: [vote] }))).toContain("One vote");
  });
  it("fit the moment and never give away an unplayed detail", () => {
    expect(captionFor(listen(1))).not.toBe(captionFor(listen(2)));
    expect(captionFor(reveal(card(), card({ points: 0 })))).not.toBe(captionFor(reveal(card(), card())));
    expect(captionFor(view({ phase: "winner", champions: [] }))).toBeNull();
  });
});
