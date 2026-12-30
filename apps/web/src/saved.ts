import type { SongCard } from "@tracklash/protocol";

export type Song = SongCard & { uri: string };
const KEY = "tracklash:saved";
/** The oldest one makes room for a new one. */
export const MAX_SAVED = 100;

/** Only used when the browser refuses storage. Then the list lasts until the page closes. */
let memory: Song[] | null = null;

const isSong = (s: Partial<Song> | null) => typeof s?.uri === "string" && typeof s.title === "string" && typeof s.artist === "string";
/** One song can have several addresses on Spotify, and nobody wants to see it twice. */
const same = (a: Song, b: Song) => a.uri === b.uri || (a.title === b.title && a.artist === b.artist);

/** Newest first. */
export function savedSongs(): Song[] {
  if (memory) return memory;
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(value) ? value.filter(isSong) : [];
  } catch {
    return [];
  }
}
export const isSaved = (song: Song): boolean => savedSongs().some((s) => same(s, song));

/** Copies only what the list shows, so nothing else about the game is kept. */
export function saveSong(song: Song, on: boolean): void {
  const { uri, title, artist, artUrl } = song;
  const others = savedSongs().filter((s) => !same(s, song));
  const songs = on ? [{ uri, title, artist, artUrl }, ...others].slice(0, MAX_SAVED) : others;
  try {
    localStorage.setItem(KEY, JSON.stringify(songs));
    memory = null;
  } catch {
    memory = songs;
  }
}
