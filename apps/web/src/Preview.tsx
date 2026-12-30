import type { SearchHit } from "@tracklash/protocol";
import { useRef, type CSSProperties, type PointerEvent } from "react";

export const clock = (ms: number) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
const trackId = (uri: string) => /^spotify:track:(\w{22})$/.exec(uri)?.[1];

/** Spotify's own player, on the phone only, so the room doesn't learn the pick from the TV. It stops when this screen goes away. */
export function Preview({ uri }: { uri: string }) {
  const id = trackId(uri);
  if (!id) return <p className="hint">With real Spotify, you can hear the song here.</p>;
  return (
    <>
      <iframe className="preview" title="Hear this song" src={`https://open.spotify.com/embed/track/${id}?theme=0`} height="80" allow="autoplay; encrypted-media" />
      <p className="hint">Keep it quiet! Spotify chooses which part you hear here. <a href={`https://open.spotify.com/track/${id}`} target="_blank" rel="noreferrer">Whole song in Spotify</a></p>
    </>
  );
}

/** The narrowest the yellow part gets, as in the styles. */
const HANDLE_REM = 2.6;
const STEPS = [-5, -1, 1, 5];

/** The handle is as wide as the clip, so people see which part of the song the TV will play. */
export function StartSlider({ song, value, onChange }: { song: SearchHit; value: number; onChange: (ms: number) => void }) {
  const { latestMs, clipMs, durationMs } = song;
  const bar = useRef<HTMLInputElement>(null);
  /** Where on the yellow part the finger is. */
  const grip = useRef<number | null>(null);
  if (latestMs < 2_000) return <p>The TV plays it from the start.</p>;
  const set = (ms: number) => onChange(Math.min(latestMs, Math.max(0, ms)));
  const share = Math.min(0.8, clipMs / durationMs);
  // An iPhone's own slider only moves when a finger lands exactly on the handle. Here a tap anywhere works, in every browser.
  const move = (e: PointerEvent, down: boolean) => {
    if (down ? e.button !== 0 : grip.current === null) return;
    const { left, width } = bar.current!.getBoundingClientRect();
    const handle = Math.max(HANDLE_REM * parseFloat(getComputedStyle(document.documentElement).fontSize), share * width);
    const room = width - handle;
    const x = e.clientX - left;
    if (down) {
      const from = (value / latestMs) * room;
      grip.current = x >= from && x <= from + handle ? x - from : handle / 2;
      e.currentTarget.setPointerCapture(e.pointerId);
      if (x >= from && x <= from + handle) return;
    }
    set(Math.round((((x - grip.current!) / room) * latestMs) / 1000) * 1000);
  };
  const drop = () => void (grip.current = null);
  const says = `${clock(value)} to ${clock(value + clipMs)}`;
  return (
    <div className="start">
      <label>
        <span>The TV plays <b>{says}</b> of {clock(durationMs)}</span>
        <span className="bar" onPointerDown={(e) => move(e, true)} onPointerMove={(e) => move(e, false)} onPointerUp={drop} onPointerCancel={drop}><input ref={bar} type="range" min={0} max={latestMs} step="any" value={value} aria-valuetext={says} style={{ "--clip": `${100 * share}%` } as CSSProperties} onChange={(e) => set(Math.round(Number(e.target.value) / 1000) * 1000)} /></span>
      </label>
      <div className="nudge">
        {STEPS.map((s) => <button key={s} type="button" className="quiet" aria-label={`${Math.abs(s)} ${Math.abs(s) === 1 ? "second" : "seconds"} ${s < 0 ? "earlier" : "later"}`} disabled={s < 0 ? value <= 0 : value >= latestMs} onClick={() => set(value + s * 1000)}>{s < 0 ? `−${-s} s` : `+${s} s`}</button>)}
      </div>
    </div>
  );
}
