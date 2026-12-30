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
/** How long "we're back" stays up before the show goes on. */
export const BACK_MS = 3_000;
export const AUTHOR_VOTE_WEIGHT = 2;

export type Role = "player" | "audience";
export type Phase = "lobby" | "write" | "prompt" | "pick" | "listen" | "vote" | "reveal" | "scores" | "winner";
/** Prompts of one kind, or "mix": all of them except the spicy ones. */
export const PACKS = ["family", "mix", "movies", "throwback", "love", "chaos", "spicy"] as const;
export type Pack = (typeof PACKS)[number];

/** What the VIP may type in. */
export const LIMITS = {
  clipSeconds: [5, 30],
  pickSeconds: [15, 600],
  voteSeconds: [10, 300],
  writeSeconds: [15, 600],
  rounds: [2, 10],
} as const;

export interface Settings {
  /**
   * "player_prompts": everyone writes a prompt, and its author's vote counts double.
   * "who": no votes. Everyone guesses who picked each song.
   * "clash": two players answer the same prompt, and the others choose between their songs.
   */
  mode: "classic" | "player_prompts" | "who" | "clash";
  pack: Pack;
  /** How long each song plays. Null: the game decides, shorter when more people play. The final and duels play two thirds of it. */
  clipSeconds: number | null;
  /** The other waits of the same kind (a final, a duel) stretch along with these. */
  pickSeconds: number;
  voteSeconds: number;
  writeSeconds: number;
  /** With the final. Null: the game decides. Only for the modes where the game writes the prompts for everybody. */
  rounds: number | null;
  /** Songs with explicit lyrics may be picked, whatever the prompts are. */
  explicit: boolean;
  /** More time to read what the TV shows. */
  slowScreens: boolean;
  /** Beeps, chimes and drumrolls on the TV. Never the songs, never the lobby music. */
  effects: boolean;
  /** Colors of the TV and every phone. */
  theme: Theme;
}

/** The colors themselves are in apps/web/src/themes.css. */
export const THEMES = ["party", "neon", "jungle", "sunset", "vinyl"] as const;
export type Theme = (typeof THEMES)[number];

export const DEFAULT_SETTINGS: Settings = {
  mode: "classic", pack: "family", clipSeconds: null, pickSeconds: 75, voteSeconds: 20, writeSeconds: 90, rounds: null, explicit: true, slowScreens: false, effects: true, theme: "party",
};

export interface PoolPrompt {
  id: string;
  text: string;
  type: string;
  pack: Exclude<Pack, "mix">;
  final: boolean;
}

/** Drawn by docs/emblems/draw.py, one file each in apps/web/public/emblems. More than MAX_PLAYERS, so everybody has a choice. */
export const EMBLEMS = ["boombox", "boot", "guitar", "disco", "sax", "robot", "maracas", "mic", "violin", "mohawk", "cassette", "sun"] as const;
export type Emblem = (typeof EMBLEMS)[number];

export interface Member {
  id: string;
  name: string;
  role: Role;
  /** null while connected; otherwise when the phone dropped. */
  disconnectedAt: number | null;
  /** The VIP removed them mid-game. They keep their score until it ends, but never get the seat back. */
  removed?: true;
  /** Played by the server itself. Never the VIP. */
  bot?: true;
  /** Players only, and never two the same. Missing in rooms saved before emblems existed. */
  emblem?: Emblem;
}

/** One prompt that only two players answer. */
export interface Duel {
  promptId: string;
  text: string;
  players: [string, string];
}

export interface Round {
  promptId: string;
  text: string;
  /** Set only when a player wrote the prompt. */
  authorId: string | null;
  multiplier: number;
  final: boolean;
  /** Head to head: everybody is in two of these. */
  duels?: Duel[];
}

export interface Pick {
  playerId: string;
  track: Track;
  /** Set when the player chose where their clip starts. */
  startMs?: number;
  failed: boolean;
  /** Which duel this song is for. */
  duel?: number;
}

/** For people who are done picking: prompts that never hold up the show, answered with songs that never play. */
export interface BonusAnswer {
  playerId: string;
  /** Index into the round's bonus prompts. */
  prompt: number;
  track: Track;
  /** Who liked it. Never its owner. */
  likes: string[];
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
  /** Who Picked It?: the players who guessed wrong. `votes` holds the ones who were right. */
  fooled?: string[];
}

export interface RoundResult {
  kind: "votes" | "walkover" | "no_picks";
  /** Fewest points first: the order they are revealed in. */
  entries: ResultEntry[];
  /** Players who guessed the prompt's author. */
  guessedRight: string[];
  /** Points for being right about somebody else's song. */
  detective?: Record<string, number>;
}

/** One played song, remembered for the awards and the list of tonight's songs. */
export interface Played {
  round: number;
  track: Track;
  playerId: string;
  votes: number;
  points: number;
  failed: boolean;
  fooled: number;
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
  /** Who wants to skip the song that is playing. */
  skips: string[];
  /** Voter id to song indexes, best first. */
  ballots: Record<string, number[]>;
  guesses: Record<string, string>;
  /** Who Picked It?: player id to song index to the player they suspect. */
  suspects: Record<string, Record<number, string>>;
  /** Head to head: every song of the round, until its duel comes up. */
  hand: Pick[];
  duel: number;
  /** This round's prompts for people who are done picking, and what they answered so far. */
  bonus: { prompts: { id: string; text: string }[]; answers: BonusAnswer[] };
  result: RoundResult | null;
  shown: number;
  tally: Record<string, Tally>;
  played: Played[];
  /** How much time was left when the last player locked in. Null if the clock ran out. */
  spareMs: number | null;
}

/** Why no song can come out of the speakers. These pauses end by themselves once the sound is back. */
export type SoundTrouble = "speaker" | "login" | "network";
export interface Pause {
  /** "vip": somebody wanted it. "music": two songs in a row wouldn't play. "restart": the server came back mid-game. */
  reason: "vip" | "music" | "restart" | SoundTrouble;
  elapsedMs: number;
  leftMs: number;
  /** The sound is back, and the show goes on at this time. */
  backAt: number | null;
}
export const isSoundPause = (p: Pause | null): boolean => p !== null && ["speaker", "login", "network"].includes(p.reason);

export interface RoomState {
  phase: Phase;
  phaseStartedAt: number;
  /** When this phase ends by itself, or null if it waits for people. */
  deadline: number | null;
  /** Set while the show is on hold. `deadline` is null meanwhile. */
  paused: Pause | null;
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
  settings: DEFAULT_SETTINGS,
  game: null,
  usedPrompts: [],
});

/**
 * A saved room after the server came back. Everyone is away until their screen reconnects, with a fresh seat hold,
 * and a running show waits for the VIP. Times are shifted because the new clock may not match the old one.
 */
export function wake(s: RoomState, savedAt: number, now: number): RoomState {
  const held: Pause | null = isSoundPause(s.paused) ? { ...s.paused!, reason: "restart", backAt: null } : s.paused;
  const paused: Pause | null = s.deadline === null ? held : { reason: "restart", elapsedMs: Math.max(0, savedAt - s.phaseStartedAt), leftMs: Math.max(0, s.deadline - savedAt), backAt: null };
  return { ...s, phaseStartedAt: now, deadline: null, paused, members: s.members.map((m) => ({ ...m, disconnectedAt: now })) };
}

export const players = (s: RoomState) => s.members.filter((m) => m.role === "player");
export const audience = (s: RoomState) => s.members.filter((m) => m.role === "audience");
export const connectedPlayers = (s: RoomState) => players(s).filter((m) => m.disconnectedAt === null);
export const canStart = (s: RoomState) => s.phase === "lobby" && connectedPlayers(s).length >= MIN_PLAYERS;
export const currentRound = (g: Game): Round => g.rounds[g.round]!;

/** How many people want to skip the song, and how many it takes: more than half of everybody holding a phone. Bots don't mind. */
export function skipVotes(s: RoomState): { votes: number; needed: number } {
  const here = s.members.filter((m) => m.disconnectedAt === null && !m.bot);
  return { votes: here.filter((m) => s.game?.skips.includes(m.id)).length, needed: Math.floor(here.length / 2) + 1 };
}

/** The duel on the TV, or undefined outside one. */
export const duelNow = (g: Game): Duel | undefined => g.rounds[g.round]?.duels?.[g.duel];
/** The prompt everybody can see. While people pick for their duels, there is none. */
export const promptNow = (g: Game): string => duelNow(g)?.text ?? currentRound(g).text;
/** The duels this player still owes a song. Always empty outside head to head. */
export const owes = (g: Game, id: string): number[] =>
  (currentRound(g).duels ?? []).flatMap((d, i) => (d.players.includes(id) && !g.hand.some((p) => p.playerId === id && p.duel === i) ? [i] : []));
/** Everybody answers the bonus prompts in the same order, so this is also the index of the next one. */
export const bonusAnswered = (g: Game, id: string): number => g.bonus.answers.filter((a) => a.playerId === id).length;
/** The most liked bonus song of the round. The earlier one wins a tie. */
export const bonusFavorite = (g: Game): BonusAnswer | null =>
  g.bonus.answers.reduce<BonusAnswer | null>((best, a) => (a.likes.length > (best?.likes.length ?? 0) ? a : best), null);
/** The songs this player has to put a name to. */
export const cases = (g: Game, id: string): number[] => g.picks.flatMap((p, i) => (p.playerId === id ? [] : [i]));

/** How many songs this voter ranks: one, or up to three in the final. Never their own. */
export function ballotSize(g: Game, voterId: string): number {
  // In a duel, the two rivals watch.
  if (duelNow(g)?.players.includes(voterId)) return 0;
  const options = g.picks.filter((p) => p.playerId !== voterId).length;
  return Math.min(currentRound(g).final ? 3 : 1, options);
}
