import { findLink } from "./links.ts";
import type { MusicProvider, Track } from "@tracklash/core";
import type { SoundListener } from "./sound-watch.ts";

const CACHE_LIMIT = 2_000;
const SEARCH_TTL_MS = 10 * 60_000;

/** One place that talks to the music provider: caches lookups and runs playback commands strictly in order. */
export class Jukebox {
  private listener: SoundListener | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  /** Counts play and pause commands, so an old retry never stops a newer song. */
  private latest = 0;
  /** A song was sent out and nothing has confirmed since that it stopped. */
  private maybePlaying = false;
  private tracks = new Map<string, Track>();
  private searches = new Map<string, { at: number; hits: Promise<Track[]> }>();

  constructor(readonly provider: MusicProvider, private now: () => number, private retryAfterMs: readonly number[] = [1_000, 2_000, 4_000, 8_000, 15_000, 30_000]) {}

  /** One Spotify account is one pair of speakers, so only one game at a time gets them. Made-up songs have no such limit. */
  claim(listener: SoundListener): boolean {
    if (this.provider.name === "spotify" && this.busy && this.listener !== listener) return false;
    // A game everybody left may still be running by itself. It waits from now on, and its host can continue it once the speakers are free.
    if (this.provider.name === "spotify" && this.listener !== listener) this.listener?.soundLost("speaker");
    this.listener = listener;
    return true;
  }
  /** False while another game has the speakers. */
  belongsTo(listener: SoundListener): boolean {
    return this.provider.name !== "spotify" || this.listener === null || this.listener === listener;
  }
  get user(): SoundListener | null {
    return this.listener;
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
    this.latest++;
    return this.enqueue(async () => {
      // Never two songs at once: one that wouldn't stop has to stop now.
      if (this.maybePlaying) await this.silence();
      this.maybePlaying = true;
      try {
        await this.provider.play(uri, positionMs);
      } catch (e) {
        // A song that failed can still start late, over the next one.
        await this.silence().catch(() => {});
        throw e;
      }
    });
  }
  /** Rejects if the first try fails, but keeps trying in the background: otherwise the song would run on through the vote. */
  pause(): Promise<void> {
    const mine = ++this.latest;
    const first = this.enqueue(() => this.silence());
    first.catch(() => void this.keepStopping(mine));
    return first;
  }
  private async keepStopping(mine: number) {
    for (const ms of this.retryAfterMs) {
      await new Promise((r) => setTimeout(r, ms).unref());
      if (this.latest !== mine) return;
      const stopped = await this.enqueue(async () => {
        if (this.latest === mine) await this.silence();
      }).then(() => true, () => false);
      if (stopped) return;
    }
  }

  private async silence(): Promise<void> {
    this.maybePlaying = true;
    await this.provider.pause();
    this.maybePlaying = false;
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
