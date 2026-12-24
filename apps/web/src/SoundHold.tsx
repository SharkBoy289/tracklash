import type { HostMusicStatus, RoomView } from "@tracklash/protocol";
import { useEffect, useRef, useState } from "react";
import { MusicButton, soundOff } from "./HostMusic.tsx";
import { LOGIN_TAB, loginWarning, soundPaused } from "./recovery.ts";
import { canRestart, onSpeaker, speakerId, startSpeaker, playHere } from "./speaker.ts";
import type { RoomSocket } from "./useRoom.ts";

interface Music {
  status: HostMusicStatus | null;
  refresh: () => Promise<void>;
}

/** Tells the server whether this tab can play, and again after every reconnect. The server notices by itself when the tab is gone. */
export function useSpeakerReport(socket: RoomSocket, connected: boolean) {
  useEffect(() => {
    if (!connected) return;
    const report = () => void socket.emit("tv:speaker", { id: speakerId() });
    report();
    return onSpeaker(report);
  }, [socket, connected]);
}

/** Is this the moment for the whole screen? A game that runs without sound only gets the thin banner. */
export const needsHold = (view: RoomView, { status }: Music) =>
  soundPaused(view) || (view.paused !== null && status?.mode === "spotify" && (!status.connected || soundOff(status)));

/** Fills the TV while the sound is gone: what happened, and the one thing to click. */
export function SoundHold({ view, music }: { view: RoomView; music: Music }) {
  const { status, refresh } = music;
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const tried = useRef(false);
  const vip = view.players.find((p) => p.isVip)?.name ?? "The VIP";

  // Asks only our own server, never Spotify.
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 2_000);
    return () => clearInterval(timer);
  }, [refresh, view.paused]);

  const play = async () => {
    setBusy(true);
    setProblem(null);
    try {
      await playHere(await startSpeaker());
    } catch (e) {
      setProblem((e as Error).message);
    }
    await refresh();
    setBusy(false);
  };

  const login = view.paused === "login" || (status?.mode === "spotify" && !status.connected);
  const tabSilent = status !== null && !login && soundOff(status);
  // A dead login also stops the speaker in this tab. Somebody clicked here before, so it may start again without asking.
  useEffect(() => {
    if (!tabSilent || tried.current || !canRestart()) return;
    tried.current = true;
    startSpeaker().then(playHere).then(refresh, (e: Error) => setProblem(e.message));
  }, [tabSilent, refresh]);
  // Enter or the remote's OK button should work too.
  useEffect(() => {
    if (tabSilent) button.current?.focus();
  }, [tabSilent]);

  if (view.soundBack) {
    return (
      <div className="tv hold" role="status">
        <p className="headline">We're back</p>
        <p className="big">{view.playing?.stage === "clip" ? "Same song, from the top." : "On we go."}</p>
      </div>
    );
  }
  const byHand = <p>{vip} can also continue from their phone.</p>;
  if (login) {
    return (
      <div className="tv hold" role="status">
        <p className="headline">Spotify logged out</p>
        {status
          ? <><a className="cta hold-cta" href={LOGIN_TAB} target="_blank" rel="noopener">Connect Spotify again</a><p className="big">It opens in a new tab. {view.paused === "login" ? "The game goes on by itself after that." : "Come back here after that."}</p></>
          : location.protocol === "https:" ? <p className="big">Sign in as the host on this page to connect it again.</p>
          : <p className="big">On the computer that runs the game, open <b>127.0.0.1:{location.port || "80"}{LOGIN_TAB}</b></p>}
        {byHand}
      </div>
    );
  }
  if (tabSilent) {
    return (
      <div className="tv hold" role="status">
        <p className="headline">The sound is off</p>
        <button ref={button} className="cta hold-cta" disabled={busy} onClick={play}>{busy ? "Turning it on…" : "Turn the sound on"}</button>
        {problem && <p role="alert" className="error">{problem}</p>}
        <p className="big">{view.paused === "speaker" ? "One click, and the game goes on." : "One click brings it back."}</p>
        <MusicButton {...music} label="Use another speaker" />
        {byHand}
      </div>
    );
  }
  if (view.paused === "network") {
    return (
      <div className="tv hold" role="status">
        <p className="headline">Spotify isn't answering</p>
        <p className="big">Nothing is lost. We keep trying, and the game goes on by itself.</p>
        {byHand}
      </div>
    );
  }
  return (
    <div className="tv hold" role="status">
      <p className="headline">Where did the speaker go?</p>
      <p className="big">{status?.output && !status.output.thisScreen ? `Open Spotify on ${status.output.name}. The game goes on by itself.` : "The game goes on by itself when it's back."}</p>
      {status && <button className="cta" disabled={busy} onClick={play}>{busy ? "Turning it on…" : "Play on this screen instead"}</button>}
      {problem && <p role="alert" className="error">{problem}</p>}
      {status && <MusicButton {...music} label="Use another speaker" />}
      {byHand}
    </div>
  );
}

/** In the TV lobby, while there is still time to do something about it. */
export function LoginWarning({ status }: { status: HostMusicStatus | null }) {
  const [now] = useState(() => Date.now());
  const text = loginWarning(status, now);
  return text && <p className="banner">{text} <a href={LOGIN_TAB} target="_blank" rel="noopener">Connect again now</a></p>;
}
