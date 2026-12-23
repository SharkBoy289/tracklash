import { findLink } from "./links.ts";
import type { MusicProvider, Track } from "@tracklash/core";

const CACHE_LIMIT = 2_000;
const SEARCH_TTL_MS = 10 * 60_000;

/** Something that uses the speakers for a while, in practice a room. */
export interface Listener {
  readonly playing: boolean;
}

/** One place that talks to the music provider: caches lookups and runs playback commands strictly in order. */
export class Jukebox {
  private listener: Listener | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private tracks = new Map<string, Track>();
  private searches = new Map<string, { at: number; hits: Promise<Track[]> }>();

  constructor(readonly provider: MusicProvider, private now: () => number) {}

  /** One Spotify account is one pair of speakers, so only one game at a time gets them. Made-up songs have no such limit. */
  claim(listener: Listener): boolean {
    if (this.provider.name === "spotify" && this.busy && this.listener !== listener) return false;
    this.listener = listener;
    return true;
  }
  get busy(): boolean {
    return this.listener?.playing ?? false;
  }

  search(query: string): Promise<Track[]> {
    const link = findLink(query);
    // The provider changes once, when the host connects Spotify. Links are case-sensitive.
    const key = `${this.provider.name} ${link ?? query.toLowerCase()}`;
    const cached = this.searches.get(key);
    if (cached && this.now() - cached.at < SEARCH_TTL_MS) return cached.hits;
    const hits = this.provider.search(link ?? query).then((found) => {
      for (const t of found) this.keep(this.tracks, t.uri, t);
      return found;
    });
    this.keep(this.searches, key, { at: this.now(), hits });
    hits.catch(() => this.searches.delete(key));
    return hits;
  }

  /** The phone only sends a uri. Title, artist and the explicit flag always come from the provider. */
  async track(uri: string): Promise<Track | null> {
    return this.tracks.get(uri) ?? (await this.provider.getTrack(uri));
  }

  play(uri: string, positionMs: number): Promise<void> {
    return this.enqueue(async () => {
      try {
        await this.provider.play(uri, positionMs);
      } catch (e) {
        // A song that failed can still start late, over the next one.
        await this.provider.pause().catch(() => {});
        throw e;
      }
    });
  }
  pause(): Promise<void> {
    return this.enqueue(() => this.provider.pause());
  }

  private enqueue(run: () => Promise<void>): Promise<void> {
    const done = this.queue.then(run);
    this.queue = done.catch(() => {});
    return done;
  }
  private keep<T>(map: Map<string, T>, key: string, value: T) {
    map.delete(key);
    map.set(key, value);
    if (map.size > CACHE_LIMIT) map.delete(map.keys().next().value!);
  }
}
