import type { Reply, RoomView } from "@tracklash/protocol";
import { useEffect, useState } from "react";
import { errorText } from "./messages.ts";
import { soundPaused } from "./recovery.ts";
import { ask, type RoomSocket } from "./useRoom.ts";

/** Needs a second tap within four seconds, so a pocket or a stray thumb can't end the party. */
function SureButton({ label, sure, onSure }: { label: string; sure: string; onSure: () => void }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(timer);
  }, [armed]);
  return (
    <button type="button" className={`quiet ${armed ? "danger" : ""}`} onClick={() => {
      if (armed) onSure();
      setArmed(!armed);
    }}>{armed ? sure : label}</button>
  );
}

/** Runs the show from the VIP's phone. */
export function HostControls({ view, socket }: { view: RoomView; socket: RoomSocket }) {
  const [error, setError] = useState<string | null>(null);
  const you = view.you!;
  const run = async (request: Promise<Reply<null>>) => {
    const reply = await ask(request);
    setError(reply.ok ? null : errorText[reply.error]);
  };
  const send = () => socket.timeout(5000);
  const bots = view.players.filter((p) => p.bot && !p.removed);
  const people = [...view.players.filter((p) => p.id !== you.id && !p.removed && !p.bot), ...you.audience];
  const removeBot = (id: string) => run(send().emitWithAck("bots:remove", { id }));
  const free = view.maxPlayers - view.players.length;
  const inGame = view.phase !== "lobby";

  return (
    <>
      {view.paused && <button className="cta" onClick={() => run(send().emitWithAck("player:resume_show"))}>Continue</button>}
      {view.paused && view.playing?.stage === "clip" && <button className="quiet" onClick={() => run(send().emitWithAck("player:next"))}>Skip this song</button>}
      {you.canHurry && <SureButton label="Don't wait for the rest" sure="Tap again to move on" onSure={() => run(send().emitWithAck("player:next"))} />}
      {error && <p role="alert" className="error">{error}</p>}
      {!inGame && (
        <section className="bots" aria-label="Bots">
          {bots.length > 0 && <ul>{bots.map((p) => (
            <li key={p.id} className={`chip c${view.players.indexOf(p)}`}>{p.name}<button type="button" aria-label={`Remove ${p.name}`} onClick={() => removeBot(p.id)}>×</button></li>
          ))}</ul>}
          {free > 0 && <div className="bot-buttons">
            <button type="button" className="quiet" onClick={() => run(send().emitWithAck("bots:add", { count: 1 }))}>+ Add a bot</button>
            {free > 1 && <button type="button" className="quiet" onClick={() => run(send().emitWithAck("bots:add", { count: free }))}>Fill the room</button>}
          </div>}
        </section>
      )}
      {(inGame || people.length > 0) && <details className="controls">
        <summary>Host controls</summary>
        <div>
          {inGame && (!view.paused || soundPaused(view)) && <button className="quiet" onClick={() => run(send().emitWithAck("player:pause"))}>{view.paused ? "Stay paused, even when the sound is back" : "Pause"}</button>}
          {inGame && bots.map((p) => <button key={p.id} type="button" className="quiet" onClick={() => removeBot(p.id)}>Remove {p.name} (bot)</button>)}
          {people.map((p) => (
            <SureButton key={p.id} label={`Remove ${p.name}`} sure={`Tap again to remove ${p.name}`} onSure={() => run(send().emitWithAck("player:kick", { id: p.id }))} />
          ))}
          {inGame && <SureButton label="End the game" sure="Tap again to end it for everyone" onSure={() => run(send().emitWithAck("player:again"))} />}
        </div>
      </details>}
    </>
  );
}
