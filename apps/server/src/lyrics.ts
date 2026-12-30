import type { Track } from "@tracklash/core";
import type { LyricLine } from "@tracklash/protocol";

export type FindLyrics = (track: Track) => Promise<LyricLine[]>;

const HOME = "https://lrclib.net/api";
const TIMEOUT_MS = 6_000;
/** Another version of the song has its lines at other times. */
const SAME_LENGTH_S = 2;
const KEEP = 300;

/** "[01:02.50] words" per line. A line can have more than one time. Lines without words are pauses. */
export function readTimes(text: string): LyricLine[] {
  return text.split(/\r?\n/).flatMap((line) => {
    const times = [...line.matchAll(/\[(\d{1,3}):(\d{2}(?:\.\d{1,3})?)\]/g)];
    const words = line.replace(/\[[^\]]*\]/g, "").replace(/<\d+:[\d.]+>/g, "").replace(/\s+/g, " ").trim();
    return words ? times.map((t) => ({ atMs: Math.round((Number(t[1]) * 60 + Number(t[2])) * 1000), text: words.slice(0, 200) })) : [];
  }).sort((a, b) => a.atMs - b.atMs).slice(0, 400);
}

/** Spotify adds things to titles that a lyrics database doesn't have. */
const plainTitle = (title: string) => title.replace(/\s*[([](feat|ft|with)\b[^)\]]*[)\]]/gi, "").replace(/\s+-\s+.*\b(remaster(ed)?|mono|stereo|version|edit|mix)\b.*$/i, "").trim() || title;

interface Found {
  duration?: unknown;
  syncedLyrics?: unknown;
}

/** Lyrics with a time per line from LRCLIB, a free database without accounts. It only learns the song, never who asks. Empty when it has none. */
export function lrclib(fetcher: typeof fetch = fetch): FindLyrics {
  const known = new Map<string, Promise<LyricLine[]>>();
  const find = async (track: Track): Promise<LyricLine[]> => {
    const query = new URLSearchParams({ track_name: plainTitle(track.title), artist_name: track.artist.split(", ")[0]! });
    const reply = await fetcher(`${HOME}/search?${query}`, { headers: { "user-agent": "song-game/1.0" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
    if (reply.status === 404) return [];
    if (!reply.ok) throw new Error(`lyrics answered ${reply.status}`);
    const all = (await reply.json()) as Found[];
    const off = (f: Found) => Math.abs(Number(f.duration) - track.durationMs / 1000);
    const best = (Array.isArray(all) ? all : []).filter((f) => typeof f?.syncedLyrics === "string" && f.syncedLyrics && off(f) <= SAME_LENGTH_S).sort((a, b) => off(a) - off(b))[0];
    return best ? readTimes(best.syncedLyrics as string).filter((l) => l.atMs < track.durationMs) : [];
  };
  return (track) => {
    const before = known.get(track.uri);
    if (before) return before;
    const asked = find(track);
    known.set(track.uri, asked);
    asked.catch(() => known.delete(track.uri));
    if (known.size > KEEP) known.delete(known.keys().next().value!);
    return asked;
  };
}

const MADE_UP = ["Hello, this is the first line", "Nobody wrote this song", "The robot forgot his shoes", "So he danced in his socks all night", "Oh, the socks, the socks", "They were never a pair", "Hello again, robot", "Someone turn off the lights"];
/** For made-up songs, so everything can be tried without the internet. */
export const madeUpLyrics: FindLyrics = async (track) => (/instrumental/i.test(track.title) ? [] : MADE_UP.map((text, i) => ({ atMs: 10_000 + i * 20_000, text })));
