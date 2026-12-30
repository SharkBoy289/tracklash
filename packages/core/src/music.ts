/** The game only ever talks to music through this port. Spotify and the fake both implement it. */
export interface Track {
  uri: string;
  title: string;
  artist: string;
  durationMs: number;
  explicit: boolean;
  artUrl: string | null;
  isrc: string | null;
}

export interface MusicProvider {
  readonly name: string;
  search(query: string): Promise<Track[]>;
  getTrack(uri: string): Promise<Track | null>;
  play(uri: string, positionMs: number): Promise<void>;
  pause(): Promise<void>;
}

const simplify = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/\s*[([](feat|ft|with|remaster|\d{4} remaster|live|deluxe|bonus)[^)\]]*[)\]]/g, "")
    .replace(/\s+-\s+.*\b(remaster(ed)?|version|edit|mono|stereo)\b.*$/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, "");

/** The same recording on a single, album or remaster counts as one song. */
export function sameSong(a: Track, b: Track): boolean {
  if (a.uri === b.uri || (a.isrc !== null && a.isrc === b.isrc)) return true;
  const key = (t: Track) => `${simplify(t.title)}|${simplify(t.artist)}`;
  return key(a) === key(b);
}

/** Where a clip starts: the player's choice, as long as the whole clip still fits, or else the game's. */
export const startOf = (track: Track, clipMs: number, chosen?: number): number =>
  chosen === undefined ? clipStartMs(track.durationMs, clipMs) : Math.min(chosen, latestStart(track.durationMs, clipMs));

/** The whole clip has to fit, with a second to spare. */
export const latestStart = (durationMs: number, clipMs: number): number => Math.max(0, durationMs - clipMs - 1_000);

/** About 30% in, where most songs have got going. Short songs start at the top. */
export function clipStartMs(durationMs: number, clipMs: number): number {
  if (durationMs < clipMs + 45_000) return 0;
  return Math.min(75_000, Math.max(30_000, Math.round(durationMs * 0.3)), durationMs - clipMs - 5_000);
}
