import type { SearchHit } from "@tracklash/protocol";
import { useEffect, useRef, useState } from "react";
import { Art } from "./Countdown.tsx";
import { errorText } from "./messages.ts";
import { RecentSearches } from "./RecentSearches.tsx";
import { clearSearches, loadSearches, saveSearch } from "./remember.ts";
import { useDemo } from "./useTunes.ts";
import { ask, type RoomSocket } from "./useRoom.ts";

const isLink = (text: string) => /https?:\/\/|\bspotify:[a-z]+:/i.test(text);

/** `onLink`: what to do with the one song a pasted link leads to. Without it, that song shows up as a result. It must stay the same function. */
export function useSongSearch(socket: RoomSocket, first?: () => string | null, onLink?: (song: SearchHit) => void) {
  const [query, setQuery] = useState(() => first?.() ?? "");
  const [result, setResult] = useState<{ query: string; hits: SearchHit[]; problem: string | null } | null>(null);
  const latest = useRef(0);
  /** Coming back from the Spotify app reconnects. Ask again, because the first try may have gone nowhere. */
  const [visits, setVisits] = useState(0);
  useEffect(() => {
    const again = () => setVisits((n) => n + 1);
    socket.on("connect", again);
    return () => void socket.off("connect", again);
  }, [socket]);

  useEffect(() => {
    const q = query.trim();
    const mine = ++latest.current;
    if (q.length < 2) return;
    const timer = setTimeout(async () => {
      const reply = await ask<SearchHit[]>(socket.timeout(8000).emitWithAck("player:search", { query: q }));
      if (latest.current !== mine) return;
      const only = reply.ok ? reply.data[0] : undefined;
      // A pasted link means exactly one song, so there is nothing to choose from.
      if (onLink && only?.allowed && isLink(q)) {
        setQuery("");
        return onLink(only);
      }
      setResult({ query: q, hits: reply.ok ? reply.data : [], problem: reply.ok ? null : errorText[reply.error] });
    }, isLink(q) ? 0 : 400);
    return () => clearTimeout(timer);
  }, [query, socket, visits, onLink]);
  return { query, setQuery, result };
}

export function SongSearch({ search: { query, setQuery, result }, onPick, busy = false, short = false }: {
  search: ReturnType<typeof useSongSearch>; onPick: (song: SearchHit) => void; busy?: boolean; /** Without the hint: people have done this before. */ short?: boolean;
}) {
  const demo = useDemo();
  const [recent, setRecent] = useState(loadSearches);
  /** Only on HTTPS. On home Wi-Fi people use the keyboard's own paste. */
  const canPaste = typeof navigator.clipboard?.readText === "function";
  // Never show results for an older search: they would sit right under a tapping thumb.
  const typed = query.trim();
  const shown = typed.length >= 2 && result?.query === typed ? result : null;
  /** Only searches that found the song are worth keeping. */
  const pick = (song: SearchHit) => {
    if (!isLink(typed)) setRecent(saveSearch(typed));
    onPick(song);
  };
  const clear = () => {
    clearSearches();
    setRecent([]);
  };
  return (
    <div className="search">
      <input type="search" aria-label="Search for a song" placeholder={demo ? "Type any song title" : "Song, artist or link"} value={query} onChange={(e) => setQuery(e.target.value)} autoComplete="off" autoCorrect="off" enterKeyHint="search" />
      <RecentSearches searches={recent} typed={typed} onPick={setQuery} onClear={clear} />
      {canPaste && !typed && !demo && !short && <button className="quiet" onClick={() => navigator.clipboard.readText().then(setQuery, () => {})}>Paste a Spotify link</button>}
      {!typed && !short && <p>{demo ? "Make one up! The demo invents the song, and a tune to go with it." : "Got the song open in Spotify? Tap Share, then Copy link, and paste it here."}</p>}
      {shown?.problem && <p role="alert" className="error">{shown.problem}</p>}
      {typed.length >= 2 && !shown && <p>{isLink(typed) ? "Opening the link…" : "Searching…"}</p>}
      {shown?.hits.length === 0 && !shown.problem && <p>No songs found. Try fewer words.</p>}
      <ul>
        {shown?.hits.map((t) => (
          <li key={t.uri}>
            <button disabled={!t.allowed || busy} onClick={() => pick(t)}>
              <Art url={t.artUrl} />
              <span><b>{t.title}</b>{t.artist}{t.explicit && <em> Explicit{!t.allowed && ", turned off by the host"}</em>}</span>
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
