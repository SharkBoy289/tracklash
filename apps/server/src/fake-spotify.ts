import type { MusicProvider, Track } from "@tracklash/core";

const song = (n: number, title: string, artist: string): Track => ({
  uri: `fake:track:${n}`, title, artist, durationMs: 180_000 + n * 1000, explicit: false, artUrl: null, isrc: `FAKE${n}`,
});

/** Invented songs and silent playback, so development and tests never touch a real Spotify account. */
export class FakeSpotify implements MusicProvider {
  readonly name = "fake";
  readonly calls: string[] = [];
  private catalog = [
    song(1, "Fryer at Midnight", "The Night Managers"),
    song(2, "Airbag Lullaby", "Minor Collision"),
    song(3, "Elevator to Nowhere", "Beige Carpet"),
    song(4, "Victory Lap (Alone)", "Solo Parade"),
    song(5, "Grandma's Bassline", "Doily"),
    song(6, "Left on Read", "Three Dots"),
  ];
  async search(query: string): Promise<Track[]> {
    const q = query.trim().toLowerCase();
    return q ? this.catalog.filter((t) => `${t.title} ${t.artist}`.toLowerCase().includes(q)) : [];
  }
  async play(uri: string, positionMs: number): Promise<void> {
    this.calls.push(`play ${uri} @${positionMs}`);
  }
  async pause(): Promise<void> {
    this.calls.push("pause");
  }
}
