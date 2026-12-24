import type { HostMusicStatus } from "@tracklash/protocol";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { hush } from "./sounds.ts";
import { host, SPEAKER_NAME, speakerReady, startSpeaker } from "./speaker.ts";

const LOGIN = "/api/host/spotify/login";
const DAY = 86_400_000;

/** Null on any screen that isn't the host's own computer: only that one may touch the account. */
export function useHostMusic() {
  const [status, setStatus] = useState<HostMusicStatus | null>(null);
  const refresh = useCallback(async () => {
    const reply = await fetch("/api/host/spotify", { cache: "no-store" }).catch(() => null);
    if (reply) setStatus(reply.ok ? await reply.json() : null);
  }, []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(timer);
  }, [refresh]);
  return { status, refresh };
}

const soundOff = (s: HostMusicStatus) => !s.output || (s.output.name === SPEAKER_NAME && !speakerReady());

/** During a game: only appears when the music can't play. */
export function MusicBanner({ status, refresh }: { status: HostMusicStatus | null; refresh: () => Promise<void> }) {
  const [problem, setProblem] = useState<string | null>(null);
  if (!status || status.mode !== "spotify") return null;
  if (!status.connected) return <p className="banner">Spotify disconnected. <a href={LOGIN}>Connect again</a></p>;
  if (!soundOff(status)) return null;
  const wake = () => startSpeaker().then((speaker) => host("/output", speaker)).then(refresh, (e: Error) => setProblem(e.message));
  return <p className="banner">{problem ?? "The sound is off."} <button onClick={wake}>Turn it on</button></p>;
}

/** One line in the lobby. The setup itself opens over it, so it never squeezes the players. */
export function MusicButton(music: { status: HostMusicStatus | null; refresh: () => Promise<void> }) {
  const { status } = music;
  const dialog = useRef<HTMLDialogElement>(null);
  const greeted = useRef(false);
  useEffect(() => {
    if (!status || greeted.current) return;
    greeted.current = true;
    // Back from the Spotify login, there is one step left: choosing where to play.
    if (location.search.includes("spotify=") || (status.connected && soundOff(status))) dialog.current?.showModal();
  }, [status]);
  if (!status) return null;
  const label = status.mode === "fake" ? "Practice mode, no sound. Connect Spotify"
    : !status.connected ? "Spotify disconnected. Connect again"
    : soundOff(status) ? "Sound is off. Choose a speaker"
    : `Playing on ${status.output!.name === SPEAKER_NAME ? "this screen" : status.output!.name}`;
  return (
    <>
      <button className="music-button" onClick={() => dialog.current?.showModal()}>♪ {label}</button>
      <dialog ref={dialog} aria-label="Music">
        <MusicPanel {...music} />
        <form method="dialog"><button className="music-button">Close</button></form>
      </dialog>
    </>
  );
}

function MusicPanel({ status, refresh }: { status: HostMusicStatus | null; refresh: () => Promise<void> }) {
  const [clientId, setClientId] = useState("");
  const [devices, setDevices] = useState<{ id: string; name: string }[]>([]);
  const [note, setNote] = useState<string | null>(() => (new URLSearchParams(location.search).get("spotify") === "failed" ? "Spotify didn't connect. Try again." : null));
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const connected = status?.mode === "spotify" && status.connected;

  const loadDevices = useCallback(async () => {
    const found = await host<{ id: string; name: string }[]>("/devices").catch(() => []);
    setDevices(found.filter((d) => d.name !== SPEAKER_NAME));
  }, []);
  useEffect(() => {
    if (connected) void loadDevices();
  }, [connected, loadDevices]);

  if (!status) return null;
  const run = async (work: () => Promise<string | null>) => {
    setBusy(true);
    setNote(null);
    try {
      setNote(await work());
    } catch (e) {
      setNote((e as Error).message);
    }
    await refresh();
    setBusy(false);
  };

  if (!status.hasClientId || changing) {
    const save = (e: FormEvent) => {
      e.preventDefault();
      void run(async () => {
        await host("/client", { clientId });
        location.href = LOGIN;
        return null;
      });
    };
    return (
      <form className="music" onSubmit={save}>
        <p><b>Practice mode:</b> made-up songs, no sound.</p>
        <label>Client ID from your Spotify app
          <input value={clientId} onChange={(e) => setClientId(e.target.value.trim())} pattern="[0-9a-fA-F]{32}" title="32 letters and numbers, from your app's page at developer.spotify.com" required spellCheck={false} autoComplete="off" />
        </label>
        <button className="primary" disabled={busy}>Connect Spotify</button>
        {note && <p role="alert" className="error">{note}</p>}
      </form>
    );
  }
  if (!connected) {
    return (
      <div className="music">
        <p>{status.mode === "spotify" ? "Spotify disconnected." : <><b>Practice mode:</b> made-up songs, no sound.</>}</p>
        <a className="button primary" href={LOGIN}>Connect Spotify</a>
        {note && <p role="alert" className="error">{note}</p>}
        <p className="fine">Your Spotify app needs this redirect address: {status.redirectUri}. <button className="link" onClick={() => setChanging(true)}>Change the Client ID</button></p>
      </div>
    );
  }
  const off = soundOff(status);
  const daysLeft = status.reconnectBy === null ? null : Math.floor((status.reconnectBy - Date.now()) / DAY);
  return (
    <div className="music">
      <p><b>Spotify is connected.</b> {off ? "Where should the songs play?" : `Playing on ${status.output!.name === SPEAKER_NAME ? "this screen" : status.output!.name}.`}</p>
      <div className="row">
        <button aria-pressed={!off && status.output!.name === SPEAKER_NAME} disabled={busy} onClick={() => run(async () => { await host("/output", await startSpeaker()); return null; })}>This screen</button>
        {devices.map((d) => (
          <button key={d.id} aria-pressed={status.output?.id === d.id} disabled={busy} onClick={() => run(async () => { await host("/output", { id: d.id, name: d.name }); return null; })}>{d.name}</button>
        ))}
        <button className="link" onClick={() => void loadDevices()}>Look again</button>
      </div>
      {!off && <button disabled={busy} onClick={() => run(async () => { hush(20_000); const t = await host<{ title: string }>("/test"); return `Playing 8 seconds of ${t.title}.`; })}>Test the sound</button>}
      {note && <p role="status">{note}</p>}
      {daysLeft !== null && daysLeft < 21 && <p className="error">Your Spotify login runs out in {Math.max(0, daysLeft)} days. <a href={LOGIN}>Connect again</a></p>}
    </div>
  );
}
