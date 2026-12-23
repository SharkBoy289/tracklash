import type { RoomView, Session } from "@tracklash/protocol";
import { useEffect, useState, type FormEvent } from "react";
import { errorText } from "./messages.ts";
import { HostControls } from "./HostControls.tsx";
import { PhoneGame } from "./PhoneGame.tsx";
import { ask, useRoom } from "./useRoom.ts";

const linkCode = (new URLSearchParams(location.search).get("code") ?? "").toUpperCase().replace(/[^A-Z]/g, "").slice(0, 4);

/** Keeps the screen on while seated. Browsers only allow it on HTTPS, so on home Wi-Fi it quietly does nothing. */
function useWakeLock(active: boolean) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    const acquire = async () => {
      if (document.visibilityState !== "visible") return;
      const next = await navigator.wakeLock.request("screen").catch(() => null);
      if (stopped) void next?.release();
      else lock = next;
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, [active]);
}

function VipSettings({ view, onChange }: { view: RoomView; onChange: (s: RoomView["settings"]) => void }) {
  const s = view.settings;
  return (
    <div className="settings">
      <label>Prompts
        <select value={s.mode === "player_prompts" ? "ours" : s.pack} onChange={(e) => {
          const v = e.target.value;
          onChange(v === "ours" ? { ...s, mode: "player_prompts" } : { ...s, mode: "classic", pack: v as "family" | "spicy" });
        }}>
          <option value="family">Family</option>
          <option value="spicy">Spicy (18+)</option>
          <option value="ours">We write our own</option>
        </select>
      </label>
      {s.mode === "player_prompts" && (
        <label className="check"><input type="checkbox" checked={s.pack === "spicy"} onChange={(e) => onChange({ ...s, pack: e.target.checked ? "spicy" : "family" })} /> Allow explicit songs</label>
      )}
      <label className="check"><input type="checkbox" checked={s.extendedTimers} onChange={(e) => onChange({ ...s, extendedTimers: e.target.checked })} /> Longer timers</label>
    </div>
  );
}

export function Phone() {
  const { socket, connected, view, endsAt, resuming, status, remember } = useRoom("player");
  const [code, setCode] = useState(linkCode);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const you = view?.you;
  useWakeLock(Boolean(you) && status === "live");

  const join = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const reply = await ask<Session>(socket.timeout(5000).emitWithAck("player:join", { code, name }));
    if (reply.ok) remember(reply.data);
    else setError(errorText[reply.error]);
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
        <p className="big">You're in the audience. All 8 seats are taken, but you still get to vote.</p>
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
      {error && <p role="alert" className="error">{error}</p>}
    </main>
  );
}
