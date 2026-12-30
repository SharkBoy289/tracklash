import type { RevealCard, RoomView } from "@tracklash/protocol";
import type { Run } from "./PhoneGame.tsx";
import { Art } from "./Countdown.tsx";
import type { RoomSocket } from "./useRoom.ts";
import { Emblem } from "./Emblem.tsx";

/** Who Picked It?: a name for every song that isn't yours. */
export function Suspects({ view, socket, run }: { view: RoomView; socket: RoomSocket; run: Run }) {
  const you = view.you!;
  const left = you.cases.filter((song) => you.suspects[song] === undefined).length;
  return (
    <>
      <h2>Who picked it?</h2>
      <p>{left ? `${left} ${left === 1 ? "song" : "songs"} to go. Right guess: ${100 * view.round!.multiplier} points.` : "All done. You can still change your mind."}</p>
      <ul className="cases">
        {you.cases.map((song) => (
          <li key={song}>
            <p><Art url={view.songs![song]!.artUrl} /><span><b>{view.songs![song]!.title}</b>{view.songs![song]!.artist}</span></p>
            <div className="suspects">
              {view.players.map((p, i) => p.id !== you.id && (
                <button key={p.id} className={`chip c${i}`} aria-pressed={you.suspects[song] === p.id} onClick={() => run(socket.timeout(5000).emitWithAck("player:suspect", { song, playerId: p.id }))}>
                  {you.suspects[song] === p.id && "✓ "}<Emblem of={p} />{p.name}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Under the picker's name on the TV: who was right, and who fell for it. */
export function Verdict({ card }: { card: RevealCard }) {
  if (!card.votes.length && !card.fooled!.length) return <p className="votes">Nobody even tried.</p>;
  return (
    <p className="votes">
      {card.votes.map((v, i) => <span key={v.name} className="right" style={{ animationDelay: `${0.3 + i * 0.15}s` }}>✓ {v.name}</span>)}
      {card.fooled!.map((name, i) => <span key={name} style={{ animationDelay: `${0.3 + (card.votes.length + i) * 0.15}s` }}>✗ {name}</span>)}
    </p>
  );
}

/** Head to head: the prompt gets a moment of its own before its two songs. */
export function DuelCard({ view }: { view: RoomView }) {
  return (
    <div className="stage" data-testid="duel">
      <p className="big">Head to head {view.duel!.number} of {view.duel!.total}</p>
      <h1 className={`prompt ${view.round!.text.length > 64 ? "longest" : view.round!.text.length > 36 ? "long" : ""}`}>{view.round!.text}</h1>
    </div>
  );
}
