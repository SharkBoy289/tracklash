import type { SearchHit } from "@tracklash/protocol";

const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const trackId = (uri: string) => /^spotify:track:(\w{22})$/.exec(uri)?.[1];

/** Spotify's own player, on the phone only, so the room doesn't learn the pick from the TV. It stops when this screen goes away. */
export function Preview({ uri }: { uri: string }) {
  const id = trackId(uri);
  if (!id) return <p className="hint">With real Spotify, you can hear the song here.</p>;
  return (
    <>
      <iframe className="preview" title="Hear this song" src={`https://open.spotify.com/embed/track/${id}?theme=0`} height="80" allow="autoplay; encrypted-media" />
      <p className="hint">Keep it quiet, or everyone will know. <a href={`https://open.spotify.com/track/${id}`} target="_blank" rel="noreferrer">Whole song in Spotify</a></p>
    </>
  );
}

/** Leaves room at the end for the longest clip. */
const TAIL_MS = 36_000;

export function StartSlider({ song, value, onChange }: { song: SearchHit; value: number; onChange: (ms: number) => void }) {
  const max = Math.floor((song.durationMs - TAIL_MS) / 1000) * 1000;
  if (max < 5_000) return null;
  return (
    <label className="start">
      <span>The TV starts your song at <b>{clock(value)}</b> of {clock(song.durationMs)}</span>
      <input type="range" min={0} max={max} step={1000} value={value} aria-valuetext={clock(value)} onChange={(e) => onChange(Number(e.target.value))} />
    </label>
  );
}
