import type { BonusView, Reply, SearchHit } from "@tracklash/protocol";
import { useState } from "react";
import { Art } from "./Countdown.tsx";
import { errorText } from "./messages.ts";
import { SongSearch, useSongSearch } from "./SongSearch.tsx";
import { ask, type RoomSocket } from "./useRoom.ts";

function Answer({ bonus, socket, run }: { bonus: BonusView; socket: RoomSocket; run: (request: Promise<Reply<null>>) => Promise<void> }) {
  const search = useSongSearch(socket);
  const [busy, setBusy] = useState(false);
  const send = async (song: SearchHit) => {
    setBusy(true);
    await run(socket.timeout(8000).emitWithAck("player:bonus", { uri: song.uri, prompt: bonus.prompt }));
    setBusy(false);
  };
  return (
    <>
      <p className="phone-prompt" data-testid="bonus-prompt">{bonus.text}</p>
      <SongSearch search={search} onPick={send} busy={busy} short />
    </>
  );
}

/** For players who are done picking. It disappears the moment everybody is, so nothing here may matter much. */
export function Bonus({ bonus, socket }: { bonus: BonusView; socket: RoomSocket }) {
  const [error, setError] = useState<string | null>(null);
  const run = async (request: Promise<Reply<null>>) => {
    const reply = await ask(request);
    setError(reply.ok ? null : errorText[reply.error]);
  };
  return (
    <section className="bonus" aria-label="Bonus prompts">
      <h2>While you wait</h2>
      <p>Tap a song to answer. Every ❤️ you get is worth 10 points.</p>
      {error && <p role="alert" className="error">{error}</p>}
      {bonus.text === null ? <p className="big">That was the last one. Show some love below.</p> : <Answer key={bonus.prompt} bonus={bonus} socket={socket} run={run} />}
      {bonus.feed.length > 0 && (
        <ul className="feed" aria-label="Bonus songs">
          {bonus.feed.map((a) => (
            <li key={a.answer}>
              <Art url={a.artUrl} />
              <span><small>{a.text}</small><b>{a.title}</b>{a.artist}</span>
              {a.mine ? <em>Yours{a.likes ? ` · ${a.likes} ❤️` : ""}</em>
                : <button aria-pressed={a.liked} aria-label={`Like ${a.title}`} onClick={() => run(socket.timeout(5000).emitWithAck("player:like", { answer: a.answer, on: !a.liked }))}>{a.liked ? "❤️" : "🤍"}</button>}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
