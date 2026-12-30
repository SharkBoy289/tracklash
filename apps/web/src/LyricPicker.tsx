import type { LyricLine, SearchHit } from "@tracklash/protocol";
import { useState } from "react";
import { matchLines } from "./lyrics.ts";
import { errorText } from "./messages.ts";
import { clock } from "./Preview.tsx";
import { ask, type RoomSocket } from "./useRoom.ts";
import "./lyrics.css";

/** The singer needs to start with the word, not after it. */
const LEAD_MS = 300;

/** Search the words of the song, tap a line, and the TV starts there. */
export function LyricPicker({ socket, song, value, onChange }: { socket: RoomSocket; song: SearchHit; value: number; onChange: (ms: number) => void }) {
  const [lines, setLines] = useState<LyricLine[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [typed, setTyped] = useState("");
  const open = async () => {
    setBusy(true);
    setProblem(null);
    const reply = await ask<LyricLine[]>(socket.timeout(9000).emitWithAck("player:lyrics", { uri: song.uri }));
    setBusy(false);
    if (!reply.ok) return setProblem(reply.error === "music_down" ? "Couldn't get the lyrics. Try again, or use the bar." : errorText[reply.error]);
    if (!reply.data.length) return setProblem("No lyrics with times for this song. Use the bar.");
    setLines(reply.data);
  };
  if (!lines) return <>
    <button type="button" className="quiet" disabled={busy} onClick={open}>{busy ? "Getting the lyrics…" : "Start at a lyric"}</button>
    {problem && <p role="status">{problem}</p>}
  </>;
  const startAt = (l: LyricLine) => Math.min(song.latestMs, Math.max(0, l.atMs - LEAD_MS));
  const shown = matchLines(lines, typed);
  return (
    <div className="lyrics">
      <input type="search" aria-label="Search the lyrics" placeholder="Search the lyrics" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" autoCorrect="off" enterKeyHint="search" />
      <ul aria-label="Lyrics">
        {shown.map((l) => (
          <li key={`${l.atMs} ${l.text}`}>
            <button type="button" aria-pressed={startAt(l) === value} onClick={() => onChange(startAt(l))}><small>{clock(l.atMs)}</small><span>{l.text}</span></button>
          </li>
        ))}
      </ul>
      {!shown.length && <p>Nothing found. Try fewer words.</p>}
    </div>
  );
}
