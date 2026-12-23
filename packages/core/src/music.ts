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
  play(uri: string, positionMs: number): Promise<void>;
  pause(): Promise<void>;
}
