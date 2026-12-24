import type { Track } from "./music.ts";

export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
export const MAX_AUDIENCE = 50;
/** The VIP role moves on after this long. */
export const SEAT_HOLD_MS = 120_000;
/** Phones lock while a lobby waits for the last guests, so seats there last longer. The VIP can remove somebody who left. */
export const LOBBY_HOLD_MS = 10 * 60_000;
/** Finding a song in the Spotify app makes a phone drop out. Everyone waits this long before moving on without it. */
export const AWAY_MS = 60_000;
export const AUTHOR_VOTE_WEIGHT = 2;

export type Role = "player" | "audience";
export type Phase = "lobby" | "write" | "prompt" | "pick" | "listen" | "vote" | "reveal" | "scores" | "winner";
export type Pack = "family" | "spicy";

export interface Settings {
  /** "player_prompts": everyone writes a prompt, and its author's vote counts double. */
  mode: "classic" | "player_prompts";
  pack: Pack;
  extendedTimers: boolean;
  shortClips: boolean;
}

export interface PoolPrompt {
  id: string;
  text: string;
  type: string;
  pack: Pack;
  final: boolean;
}

export interface Member {
  id: string;
  name: string;
  role: Role;
  /** null while connected; otherwise when the phone dropped. */
  disconnectedAt: number | null;
  /** The VIP removed them mid-game. They keep their score until it ends, but never get the seat back. */
  removed?: true;
}

export interface Round {
  promptId: string;
  text: string;
  /** Set only when a player wrote the prompt. */
  authorId: string | null;
  multiplier: number;
  final: boolean;
}

export interface Pick {
  playerId: string;
  track: Track;
  /** Set when the player chose where their clip starts. */
  startMs?: number;
  failed: boolean;
}

export interface Vote {
  voterId: string;
  /** 1 is best. Always 1 outside the final. */
  rank: number;
}

export interface ResultEntry {
  /** Index into `picks`. */
  song: number;
  playerId: string;
  votes: Vote[];
  audienceRank: number | null;
  sweep: boolean;
  points: number;
}

export interface RoundResult {
  kind: "votes" | "walkover" | "no_picks";
  /** Fewest points first: the order they are revealed in. */
  entries: ResultEntry[];
  /** Players who guessed the prompt's author. */
  guessedRight: string[];
}

/** One played song, remembered for the awards and the list of tonight's songs. */
export interface Played {
  round: number;
  track: Track;
  playerId: string;
  votes: number;
  points: number;
  failed: boolean;
}

export interface Tally {
  score: number;
  finalPoints: number;
  votes: number;
  sweeps: number;
}

export interface Game {
  seed: number;
  pool: PoolPrompt[];
  written: Record<string, string>;
  rounds: Round[];
  round: number;
  /** Lock-in order while picking, then shuffled into playing order. */
  picks: Pick[];
  listen: { song: number; stage: "card" | "clip" };
  /** Voter id to song indexes, best first. */
  ballots: Record<string, number[]>;
  guesses: Record<string, string>;
  result: RoundResult | null;
  shown: number;
  tally: Record<string, Tally>;
  played: Played[];
  /** How much time was left when the last player locked in. Null if the clock ran out. */
  spareMs: number | null;
}

export interface RoomState {
  phase: Phase;
  phaseStartedAt: number;
  /** When this phase ends by itself, or null if it waits for people. */
  deadline: number | null;
  /** Set while the show is on hold. `deadline` is null meanwhile. "restart": the server came back mid-game. */
  paused: { reason: "vip" | "music" | "restart"; elapsedMs: number; leftMs: number } | null;
  /** Join order. */
  members: Member[];
  vipId: string | null;
  settings: Settings;
  game: Game | null;
  /** Prompts this room has already seen, across games. */
  usedPrompts: string[];
}

export const initialRoom = (): RoomState => ({
  phase: "lobby",
  phaseStartedAt: 0,
  deadline: null,
  paused: null,
  members: [],
  vipId: null,
  settings: { mode: "classic", pack: "family", extendedTimers: false, shortClips: false },
  game: null,
  usedPrompts: [],
});

/**
 * A saved room after the server came back. Everyone is away until their screen reconnects, with a fresh seat hold,
 * and a running show waits for the VIP. Times are shifted because the new clock may not match the old one.
 */
export function wake(s: RoomState, savedAt: number, now: number): RoomState {
  const paused = s.deadline === null ? s.paused : { reason: "restart" as const, elapsedMs: Math.max(0, savedAt - s.phaseStartedAt), leftMs: Math.max(0, s.deadline - savedAt) };
  return { ...s, phaseStartedAt: now, deadline: null, paused, members: s.members.map((m) => ({ ...m, disconnectedAt: now })) };
}

export const players = (s: RoomState) => s.members.filter((m) => m.role === "player");
export const audience = (s: RoomState) => s.members.filter((m) => m.role === "audience");
export const connectedPlayers = (s: RoomState) => players(s).filter((m) => m.disconnectedAt === null);
export const canStart = (s: RoomState) => s.phase === "lobby" && connectedPlayers(s).length >= MIN_PLAYERS;
export const currentRound = (g: Game): Round => g.rounds[g.round]!;

/** How many songs this voter ranks: one, or up to three in the final. Never their own. */
export function ballotSize(g: Game, voterId: string): number {
  const options = g.picks.filter((p) => p.playerId !== voterId).length;
  return Math.min(currentRound(g).final ? 3 : 1, options);
}
