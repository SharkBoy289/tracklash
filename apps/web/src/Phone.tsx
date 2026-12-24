import type { RoomView, Session } from "@tracklash/protocol";
import { useState, type FormEvent } from "react";
import { PokeButton } from "./Crowd.tsx";
import { errorText } from "./messages.ts";
import { HostControls } from "./HostControls.tsx";
import { PhoneGame } from "./PhoneGame.tsx";
import { SharedSong } from "./SharedSong.tsx";
import { rules } from "./show.ts";
import { useAwake } from "./useAwake.ts";
import { ask, useRoom } from "./useRoom.ts";

const linkCode = (new URLSearchParams(location.search).get("code") ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);

function VipSettings({ view, onChange }: { view: RoomView; onChange: (s: RoomView["settings"]) => void }) {
  const s = view.settings;
  return (
    <div className="settings">
      <label>Game
        <select value={s.mode} onChange={(e) => onChange({ ...s, mode: e.target.value as typeof s.mode })}>
          <option value="classic">Classic: best song wins</option>
          <option value="player_prompts">We write the prompts</option>
          <option value="who">Who picked it?</option>
          <option value="clash">Head to head</option>
        </select>
      </label>
      <label>Prompts and songs
        <select value={s.pack} onChange={(e) => onChange({ ...s, pack: e.target.value as "family" | "spicy" })}>
          <option value="family">Family</option>
          <option value="spicy">Spicy (18+)</option>
        </select>
      </label>
      <label className="check"><input type="checkbox" checked={s.shortClips} onChange={(e) => onChange({ ...s, shortClips: e.target.checked })} /> Short song clips (15 seconds)</label>
      <label className="check"><input type="checkbox" checked={s.extendedTimers} onChange={(e) => onChange({ ...s, extendedTimers: e.target.checked })} /> Longer timers</label>
    </div>
  );
}

export function Phone() {
  const { socket, connected, view, endsAt, resuming, status, remember } = useRoom("player", linkCode);
  const [code, setCode] = useState(linkCode);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const you = view?.you;
  useAwake(Boolean(you) && status === "live");

  const join = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const reply = await ask<Session>(socket.timeout(5000).emitWithAck("player:join", { code, name }));
    if (reply.ok) {
      remember(reply.data);
      // The address must name this room, or a reload would look like a scan of another one.
      history.replaceState(null, "", `/?code=${reply.data.code}`);
    } else setError(errorText[reply.error]);
    setBusy(false);
  };
  const start = async () => {
    setError(null);
    const reply = await ask(socket.timeout(5000).emitWithAck("player:start"));
    if (!reply.ok) setError(errorText[reply.error]);
  };

  if (status !== "live") {
    return (
      <main className="phone">
        <h1>{status === "replaced" ? "You're playing in another tab" : status === "removed" ? "The VIP removed you from the room" : "This room has closed"}</h1>
        <button className="cta" onClick={() => location.reload()}>{status === "replaced" ? "Play here instead" : "Join another room"}</button>
      </main>
    );
  }
  if (resuming) return <main className="phone"><h1>Getting your seat back…</h1></main>;

  if (!view || !you) {
    return (
      <main className="phone">
        <h1 className="logo">TRACK<b>LASH</b></h1>
        <SharedSong next="Join a room, and it goes into the search when picking starts." />
        <form onSubmit={join}>
          <label>Room code
            <input className="code-input" value={code} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4))}
              placeholder="ABCD" autoCapitalize="characters" autoComplete="off" autoCorrect="off" spellCheck={false} required minLength={4} />
          </label>
          <label>Your name
            <input value={name} onChange={(e) => setName(e.target.value)} maxLength={12} autoComplete="off" autoFocus={linkCode.length === 4} required />
          </label>
          <button className="cta" disabled={!connected || busy}>{connected ? "Join" : "Connecting…"}</button>
          {error && <p role="alert" className="error">{error}</p>}
        </form>
      </main>
    );
  }

  if (view.phase !== "lobby") {
    return (
      <main className="phone playing">
        {!connected && <p className="banner">Reconnecting… your seat is saved</p>}
        {you.role === "player" && (view.phase !== "pick" || you.locked) && <SharedSong next="It goes into the search the next time you pick." />}
        <PhoneGame view={view} endsAt={endsAt} socket={socket} />
      </main>
    );
  }

  const seat = view.players.findIndex((p) => p.id === you.id);
  return (
    <main className={`phone seated ${seat >= 0 ? `c${seat}` : ""}`}>
      {!connected && <p className="banner">Reconnecting… your seat is saved</p>}
      <p className="room">Room {view.code}</p>
      <h1 data-testid="my-name">{you.name}</h1>
      {you.role === "audience" ? (
        <p className="big">You're in the audience. All 8 seats are taken{view.settings.mode === "who" ? ", but you can guess along." : ", but you still get to vote."}</p>
      ) : you.isVip ? (
        <>
          <p className="big">You're the VIP. {view.canStart ? "Start when everyone has joined." : `You need ${view.minPlayers} players to start.`}</p>
          <VipSettings view={view} onChange={(settings) => ask(socket.timeout(5000).emitWithAck("player:settings", settings))} />
          <button className="cta" disabled={!view.canStart || !connected} onClick={start}>Everybody's in</button>
          <HostControls view={view} socket={socket} />
        </>
      ) : (
        <p className="big">You're in! Waiting for {view.players.find((p) => p.isVip)?.name} to start.</p>
      )}
      {you.role === "player" && <SharedSong next="It goes into the search when picking starts." />}
      {error && <p role="alert" className="error">{error}</p>}
      {seat >= 0 && <PokeButton socket={socket} />}
      <section className="rules">
        <h2>How it works</h2>
        <ol>{rules(view.settings).map((r) => <li key={r}>{r}</li>)}</ol>
      </section>
    </main>
  );
}
