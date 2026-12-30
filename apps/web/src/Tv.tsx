import type { Reply, Session } from "@tracklash/protocol";
import QRCode from "qrcode";
import { useCallback, useEffect, useState } from "react";
import { Crowd, usePokes } from "./Crowd.tsx";
import { MusicBanner, MusicButton, useHostMusic } from "./HostMusic.tsx";
import { HostSignIn, justConnected, useMustConnect } from "./HostSignIn.tsx";
import { Emblem } from "./Emblem.tsx";
import { Logo } from "./Logo.tsx";
import { LoginWarning, needsHold, SoundHold, useSpeakerReport } from "./SoundHold.tsx";
import { errorText } from "./messages.ts";
import { MODE_NAMES, PACK_NAMES, timing } from "./show.ts";
import { useSounds, wakeSounds } from "./sounds.ts";
import { stopSong } from "./speaker.ts";
import { TvGame } from "./TvGame.tsx";
import { useAwake } from "./useAwake.ts";
import { ask, useRoom } from "./useRoom.ts";
import { gameConfig, useTunes } from "./useTunes.ts";
import "./narrow.css";

/** Inside the demo page, which has the start button and wants to know the room code. */
const inDemo = window.parent !== window && new URLSearchParams(location.search).has("demo");
const tellDemo = (message: object) => window.parent.postMessage(message, location.origin);

/** Phones can't open 127.0.0.1, so on a laptop we point them at its Wi-Fi address. */
async function joinOrigin(): Promise<string> {
  const { publicUrl, lanAddress } = await gameConfig();
  if (publicUrl) return publicUrl.replace(/\/$/, "");
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(location.hostname);
  return loopback && lanAddress ? `${location.protocol}//${lanAddress}:${location.port}` : location.origin;
}

export function Tv() {
  const { socket, connected, view, endsAt, resuming, status, remember } = useRoom("tv");
  useAwake();
  const music = useHostMusic();
  const mustConnect = useMustConnect();
  useSpeakerReport(socket, connected);
  const singing = view?.playing?.stage === "clip" && !view.paused;
  useEffect(() => {
    if (singing) return stopSong;
  }, [singing]);
  const play = useSounds(view, endsAt);
  const lobbyMusic = useTunes(view);
  usePokes(socket, useCallback((seat) => (seat === "all" ? play("allin") : play("poke", seat)), [play]));
  const [error, setError] = useState<string | null>(null);
  const [origin, setOrigin] = useState(location.origin);
  const [qr, setQr] = useState<string | null>(null);

  useEffect(() => {
    joinOrigin().then(setOrigin, () => {});
  }, []);

  const create = useCallback(async () => {
    setError(null);
    wakeSounds();
    const reply = await ask<Session>(socket.timeout(5000).emitWithAck("tv:create"));
    if (reply.ok) {
      remember(reply.data);
      // It worked after all, so an old "?spotify=failed" has no business in the address.
      history.replaceState(null, "", inDemo ? location.href : location.pathname);
    } else setError(errorText[reply.error]);
  }, [socket, remember]);

  const waiting = connected && !resuming && !view && status === "live";
  useEffect(() => {
    // Reconnecting for a room that is still open is not a reason for a second one.
    if ((waiting || view) && justConnected() && waiting) void create();
  }, [waiting, view, create]);
  // A room that opened without a click has no sound until the first one.
  useEffect(() => {
    addEventListener("pointerdown", wakeSounds, { once: true });
    return () => removeEventListener("pointerdown", wakeSounds);
  }, []);

  const code = view?.code;
  useEffect(() => {
    if (!inDemo || !connected) return;
    window.tracklashOpenRoom = () => void create();
    tellDemo({ type: "tracklash:ready" });
  }, [connected, create]);
  useEffect(() => {
    if (inDemo && code) tellDemo({ type: "tracklash:code", code });
  }, [code]);
  const run = async (request: Promise<Reply<null>>) => {
    const reply = await ask(request);
    setError(reply.ok ? null : errorText[reply.error]);
  };
  useEffect(() => {
    if (!code) return;
    void QRCode.toString(`${origin}/?code=${code}`, { type: "svg", margin: 1 }).then(setQr);
  }, [code, origin]);

  if (status !== "live") {
    return (
      <main className="tv center">
        <Logo />
        <p className="big">{status === "replaced" ? "This room is open on another screen." : "This room has closed."}</p>
        <button className="cta" onClick={() => location.reload()}>{status === "replaced" ? "Use this screen" : "New room"}</button>
      </main>
    );
  }

  // Also in the lobby: without Spotify there would be no music to start with.
  if (mustConnect && (view ? view.phase === "lobby" : !resuming)) return <HostSignIn />;

  if (!view) {
    return (
      <main className="tv center">
        <Logo />
        <p className="big">Pick the perfect song. Win the room.</p>
        {resuming ? <p>Reopening your room…</p> : <button className="cta" disabled={!connected} onClick={create}>{connected ? "Open a room" : "Connecting…"}</button>}
        {error && <p role="alert" className="error">{error}</p>}
      </main>
    );
  }

  if (view.phase !== "lobby") {
    const hold = needsHold(view, music);
    return (
      <>
        {connected ? !hold && <MusicBanner {...music} /> : <p className="banner">Reconnecting…</p>}
        {view.phase === "listen" && !hold && <Crowd socket={socket} />}
        <TvGame view={view} endsAt={endsAt} next={<>
          <button className="cta" disabled={!connected} onClick={() => run(socket.timeout(5000).emitWithAck("tv:again"))}>Play again</button>
          {!view.players.some((p) => !p.bot && p.connected) && <button className="music-button" disabled={!connected} onClick={create}>New room</button>}
          {error && <p role="alert" className="error">{error}</p>}
        </>} />
        {hold && <SoundHold view={view} music={music} />}
      </>
    );
  }

  const vip = view.players.find((p) => p.isVip);
  const free = view.maxPlayers - view.players.length;
  const missing = view.minPlayers - view.players.filter((p) => p.connected).length;
  return (
    <main className="tv lobby">
      {connected ? <LoginWarning {...music} /> : <p className="banner">Reconnecting…</p>}
      <section className="join">
        <Logo />
        <div className="qr" role="img" aria-label="QR code to join" dangerouslySetInnerHTML={{ __html: qr ?? "" }} />
        <p>Scan, or go to <strong className="address">{origin.replace(/^https?:\/\//, "")}</strong></p>
        <p className="code" data-testid="room-code">{view.code}</p>
      </section>
      <section className="crowd">
        <ul className="seats">
          {Array.from({ length: view.maxPlayers }, (_, i) => {
            const p = view.players[i];
            return p ? (
              <li key={p.id} className={`seat c${i} ${p.connected ? "" : "away"}`} data-testid="seat">
                <Emblem of={p} />
                <span className={p.name.length > 7 ? "long" : ""}>{p.name}</span>
                {p.bot && !vip && <button className="seat-remove" aria-label={`Remove ${p.name}`} title={`Remove ${p.name}`} onClick={() => run(socket.timeout(5000).emitWithAck("bots:remove", { id: p.id }))}>×</button>}
                {(p.isVip || !p.connected) && <small>{p.connected ? "VIP" : "reconnecting…"}</small>}
              </li>
            ) : (
              <li key={`empty${i}`} className="seat empty" aria-hidden="true" />
            );
          })}
        </ul>
        <p className="big" data-testid="hint">
          {!vip ? "Join with your phone to be the host" : !vip.connected ? `Waiting for ${vip.name}'s phone` : missing > 0 ? `Waiting for ${missing} more ${missing === 1 ? "player" : "players"}` : `${vip?.name}, tap "Everybody's in" on your phone`}
        </p>
        {/* Once there is a host, their phone is the remote. */}
        {((free > 0 && !vip) || error) && <div className="bot-row">
          {free > 0 && !vip && <button className="music-button" onClick={() => run(socket.timeout(5000).emitWithAck("bots:add", { count: 1 }))}>+ Add a bot</button>}
          {free > 1 && !vip && <button className="music-button" onClick={() => run(socket.timeout(5000).emitWithAck("bots:add", { count: free }))}>Fill the room with bots</button>}
          {error && <p role="alert" className="error">{error}</p>}
        </div>}
        <div className="options"><p>{MODE_NAMES[view.settings.mode]} · {PACK_NAMES[view.settings.pack]}{timing(view.settings)}</p><button className="music-button" onClick={lobbyMusic.toggle}>Lobby music {lobbyMusic.on ? "on" : "off"}</button><MusicButton {...music} /></div>
        {view.audienceCount > 0 && <p>{view.audienceCount} in the audience</p>}
      </section>
    </main>
  );
}
