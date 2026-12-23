import type { MusicProvider, Track } from "@tracklash/core";

const ARTISTS = ["The Pretend Band", "DJ Placeholder", "Nobody & The Nothings", "Fake Orchestra"];

/** Turns any search into plausible made-up songs, with silent playback, so nothing touches a real account. */
export class FakeSpotify implements MusicProvider {
  readonly name = "fake";
  readonly calls: string[] = [];

  async search(query: string): Promise<Track[]> {
    const title = query.trim().replace(/\s+/g, " ").replace(/(^|\s)\S/g, (c) => c.toUpperCase());
    if (!title) return [];
    return [title, `${title} (Live)`, `${title} All Night`, `Return of ${title}`].map((t, i) => this.make(t, i));
  }
  async getTrack(uri: string): Promise<Track | null> {
    const m = /^fake:track:(\d):(.+)$/.exec(uri);
    if (!m || !ARTISTS[Number(m[1])]) return null;
    try {
      return this.make(decodeURIComponent(m[2]!), Number(m[1]));
    } catch {
      return null;
    }
  }
  async play(uri: string, positionMs: number): Promise<void> {
    this.calls.push(`play ${uri} @${positionMs}`);
  }
  async pause(): Promise<void> {
    this.calls.push("pause");
  }
  private make(title: string, artist: number): Track {
    return {
      uri: `fake:track:${artist}:${encodeURIComponent(title)}`, title, artist: ARTISTS[artist]!, durationMs: 200_000,
      explicit: /explicit/i.test(title), artUrl: null, isrc: null,
    };
  }
}
