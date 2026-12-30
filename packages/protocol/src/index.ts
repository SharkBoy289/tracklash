import { z } from "zod";
import { EMBLEMS, LIMITS, PACKS, THEMES, type Emblem, type Pause, type Phase, type Role, type RoomError, type RoundResult, type Settings } from "@tracklash/core";

export { DEFAULT_SETTINGS, LIMITS, PACKS, THEMES } from "@tracklash/core";
export type { Emblem } from "@tracklash/core";
export const roomCode = z.string().trim().toUpperCase().regex(/^[A-Z]{4}$/);
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const within = (key: keyof typeof LIMITS) => z.int().min(LIMITS[key][0]).max(LIMITS[key][1]);

export const joinRequest = z.object({ code: roomCode, name: z.string().max(200) });
export const emblemRequest = z.object({ emblem: z.enum(EMBLEMS) });
export const resumeRequest = z.object({ code: roomCode, token });
export const settingsRequest = z.strictObject({
  mode: z.enum(["classic", "player_prompts", "who", "clash"]),
  pack: z.enum(PACKS),
  clipSeconds: within("clipSeconds").nullable(),
  pickSeconds: within("pickSeconds"),
  voteSeconds: within("voteSeconds"),
  writeSeconds: within("writeSeconds"),
  rounds: within("rounds").nullable(),
  explicit: z.boolean(),
  slowScreens: z.boolean(),
  effects: z.boolean(),
  theme: z.enum(THEMES),
}) satisfies z.ZodType<Settings>;
/** Sent while connecting, so a returning screen has its seat before its first message. */
export const seatHello = resumeRequest.extend({ kind: z.enum(["tv", "player"]) });
export const searchRequest = z.object({ /** Long enough for a whole pasted share message. */ query: z.string().trim().min(1).max(500) });
export const pickRequest = z.object({ uri: z.string().min(1).max(300), /** Where the clip starts. Left out: the game chooses. */ startMs: z.int().min(0).max(24 * 3_600_000).optional(), /** Head to head: which of your prompts it answers. */ duel: z.int().min(0).max(20).optional() });
export const lyricsRequest = z.object({ uri: z.string().min(1).max(300) });
export const bonusRequest = z.object({ uri: z.string().min(1).max(300), prompt: z.int().min(0).max(50) });
export const likeRequest = z.object({ answer: z.int().min(0).max(500), on: z.boolean() });
export const suspectRequest = z.object({ song: z.int().min(0).max(50), playerId: z.string().max(60) });
export const voteRequest = z.object({ songs: z.array(z.int().min(0).max(50)).min(1).max(3) });
export const guessRequest = z.object({ authorId: z.string().max(60) });
export const kickRequest = z.object({ id: z.string().max(60) });
/** The TV or the VIP fills empty seats with computer players. */
export const addBotsRequest = z.object({ count: z.int().min(1).max(8) });
export const removeBotRequest = z.object({ id: z.string().max(60) });
/** Taps that only show up on the TV for a moment. "poke" is for the lobby, the rest are for songs. */
export const REACTIONS = ["fire", "love", "dance", "clap", "laugh", "shock", "cry", "sleep", "poke"] as const;
export const reactRequest = z.object({ kind: z.enum(REACTIONS) });
export const writeRequest = z.object({ text: z.string().max(500) });

export const MAX_NAME_LENGTH = 12;
export const MAX_PROMPT_LENGTH = 90;

export type ErrorCode =
  | RoomError | "bad_request" | "room_not_found" | "session_expired" | "slow_down" | "server_full" | "song_not_found" | "music_down" | "music_busy"
  | "host_only" | "not_a_song" | "not_spotify_link" | "link_failed";
export type Reply<T> = { ok: true; data: T } | { ok: false; error: ErrorCode };
export type Ack<T> = (reply: Reply<T>) => void;

export interface Session {
  code: string;
  token: string;
}
export interface SongCard {
  title: string;
  artist: string;
  artUrl: string | null;
}
export interface LyricLine {
  atMs: number;
  text: string;
}
export interface SearchHit extends SongCard {
  uri: string;
  explicit: boolean;
  durationMs: number;
  /** Where the clip starts unless the player moves it, and the latest it can. */
  startMs: number;
  latestMs: number;
  /** How long the TV plays it. */
  clipMs: number;
  /** False for explicit songs when the host turned those off. They show up but can't be picked. */
  allowed: boolean;
}

export interface RevealCard extends SongCard {
  uri: string;
  failed: boolean;
  pickedBy: string;
  votes: { name: string; rank: number; double: boolean }[];
  audienceRank: number | null;
  /** Who Picked It?: who guessed wrong. Then `votes` holds the people who were right. */
  fooled: string[] | null;
  sweep: boolean;
  points: number;
}

export interface RoomView {
  code: string;
  phase: Phase;
  /** Time left when this was sent. Sent as a duration so phone clocks don't matter. */
  endsInMs: number | null;
  phaseMs: number | null;
  paused: Pause["reason"] | null;
  /** The sound returned, and the show goes on by itself in a moment. */
  soundBack: boolean;
  settings: Settings;
  players: { id: string; name: string; isVip: boolean; connected: boolean; removed: boolean; bot: boolean; done: boolean; score: number | null; emblem: Emblem | null }[];
  audienceCount: number;
  minPlayers: number;
  maxPlayers: number;
  canStart: boolean;
  round: { number: number; total: number; text: string; multiplier: number; final: boolean; byPlayer: boolean } | null;
  playing: (SongCard & { uri: string; number: number; total: number; stage: "card" | "clip"; /** Votes to skip it. Only the number: nobody has to know who. */ skip: { votes: number; needed: number } }) | null;
  /** The ballot, in playing order. A vote sends the index. */
  songs: SongCard[] | null;
  reveal: { kind: RoundResult["kind"]; cards: RevealCard[]; hidden: number; author: { name: string; guessedBy: string[] } | null } | null;
  champions: string[] | null;
  /** The bonus song people liked most this round. Only on the scoreboard. */
  favorite: (SongCard & { text: string; pickedBy: string; likes: number }) | null;
  /** Every song of the game, once it is over. */
  tonight: (SongCard & { uri: string; round: number; pickedBy: string; votes: number; points: number; failed: boolean; fooled: number })[] | null;
  /** Head to head: which pair of songs is on. */
  duel: { number: number; total: number } | null;
  /** While the first song plays: how early the last player locked in. */
  spareMs: number | null;
  /** Only sent to phones. */
  you: You | null;
}
export interface BonusView {
  /** The next prompt to answer. Its text is null when there are none left. */
  prompt: number;
  text: string | null;
  /** Newest first. `answer` is what a like sends. Likes are only counted for your own songs. */
  feed: (SongCard & { answer: number; text: string; mine: boolean; liked: boolean; likes: number | null })[];
}
export interface You {
  id: string;
  name: string;
  role: Role;
  isVip: boolean;
  /** Voted to skip the song that is playing. */
  skipped: boolean;
  locked: SongCard | null;
  wrote: string | null;
  mySong: number | null;
  ballot: number[];
  ballotSize: number;
  canGuess: boolean;
  guess: string | null;
  /** Head to head, while picking: your prompts, and what you locked in for each. */
  tasks: { duel: number; text: string; locked: SongCard | null }[] | null;
  /** Something to do for players who are done picking, or null. No names: those come out on the scoreboard. */
  bonus: BonusView | null;
  /** What the bonus prompts of this round brought in. Only on the scoreboard. */
  bonusPoints: number;
  /** Who Picked It?: the songs to put a name to, and your guesses so far. */
  cases: number[];
  suspects: Record<number, string>;
  /** VIP only: enough players are done to stop waiting for the rest. */
  canHurry: boolean;
  /** VIP only: who is watching, so they can be removed. */
  audience: { id: string; name: string }[];
}

/** The device id of the Spotify speaker in this browser tab, or null when it can't play. */
export const speakerReport = z.object({ id: z.string().min(1).max(200).nullable() });

type Request<S extends z.ZodType, T> = (req: z.input<S>, ack: Ack<T>) => void;
export interface ClientEvents {
  "tv:create": (ack: Ack<Session>) => void;
  "tv:again": (ack: Ack<null>) => void;
  "tv:speaker": (req: z.input<typeof speakerReport>) => void;
  "tv:resume": Request<typeof resumeRequest, Session>;
  "player:join": Request<typeof joinRequest, Session>;
  "player:resume": Request<typeof resumeRequest, Session>;
  "player:start": (ack: Ack<null>) => void;
  "player:next": (ack: Ack<null>) => void;
  "player:skip": (ack: Ack<null>) => void;
  "player:again": (ack: Ack<null>) => void;
  "player:pause": (ack: Ack<null>) => void;
  "player:resume_show": (ack: Ack<null>) => void;
  "player:kick": Request<typeof kickRequest, null>;
  "bots:add": Request<typeof addBotsRequest, null>;
  "bots:remove": Request<typeof removeBotRequest, null>;
  "player:settings": Request<typeof settingsRequest, null>;
  "player:emblem": Request<typeof emblemRequest, null>;
  "player:search": Request<typeof searchRequest, SearchHit[]>;
  "player:lyrics": Request<typeof lyricsRequest, LyricLine[]>;
  "player:pick": Request<typeof pickRequest, null>;
  "player:bonus": Request<typeof bonusRequest, null>;
  "player:like": Request<typeof likeRequest, null>;
  "player:vote": Request<typeof voteRequest, null>;
  "player:suspect": Request<typeof suspectRequest, null>;
  "player:guess": Request<typeof guessRequest, null>;
  "player:write": Request<typeof writeRequest, null>;
  /** No reply: a lost tap doesn't matter. */
  "player:react": (req: z.input<typeof reactRequest>) => void;
}

export interface Reaction {
  kind: (typeof REACTIONS)[number];
  /** Which seat poked. Always null during songs, because those taps are anonymous. */
  seat: number | null;
}

export interface ServerEvents {
  snapshot: (view: RoomView) => void;
  /** Only sent to the TV. */
  reaction: (reaction: Reaction) => void;
  /** Another tab or phone took over this seat. */
  replaced: () => void;
  /** The VIP took this phone out of the room. */
  removed: () => void;
  /** The seat or the room is gone. */
  ended: () => void;
}

/** Whether this browser may open a room. Everybody may ask. */
export interface HostAccessStatus {
  /** The game is on the internet, so everybody hosts with their own Spotify. */
  needed: boolean;
  connected: boolean;
  /** The asker's own address as the server sees it. Everybody showing the same one means the rate limits are shared. */
  yourAddress: string;
}
/** For the public health check. "trouble": Spotify didn't confirm the login last time. "reconnect": the host has to log in again. */
export type SpotifyHealth = "practice" | "ok" | "renew_soon" | "trouble" | "reconnect";

export interface Speaker {
  id: string;
  name: string;
  /** The TV page itself plays the songs, so the sound goes when that tab goes. */
  thisScreen?: boolean;
}

/** What the host's TV page sees about the music. */
export interface HostMusicStatus {
  mode: "fake" | "spotify";
  hasClientId: boolean;
  /** False on the internet, where the Spotify app is the server's and only the login is the host's. */
  ownClientId: boolean;
  connected: boolean;
  /** Spotify logins stop working at this time at the latest. */
  reconnectBy: number | null;
  output: Speaker | null;
  redirectUri: string;
}
