import type { HostMusicStatus, Speaker } from "@tracklash/protocol";
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from "react";
import { LOGIN, LOGIN_TAB, loginWarning } from "./recovery.ts";
import { hush } from "./sounds.ts";
import { DeviceIcon, Icon } from "./icons.tsx";
import { host, SPEAKER_NAME, speakerReady, startSpeaker, stopSong } from "./speaker.ts";

/** Null on any screen that isn't the host's own computer: only that one may touch the account. */
export function useHostMusic() {
  const [status, setStatus] = useState<HostMusicStatus | null>(null);
  const stranger = useRef(false);
  const refresh = useCallback(async () => {
    const reply = await fetch("/api/host/spotify", { cache: "no-store" }).catch(() => null);
    // Connected in another tab. This page's live connection still counts as a stranger's, so it has to start again.
    if (reply?.ok && stranger.current) return location.reload();
    stranger.current = reply?.status === 401;
    if (reply) setStatus(reply.ok ? await reply.json() : null);
  }, []);
  useEffect(() => {
    void refresh();
    const timer = setInterval(() => void refresh(), 10_000);
    return () => clearInterval(timer);
  }, [refresh]);
  return { status, refresh };
}

export const soundOff = (s: HostMusicStatus) => !s.output || (s.output.name === SPEAKER_NAME && !speakerReady());

/** During a game: only appears when the music can't play. */
export function MusicBanner({ status, refresh }: { status: HostMusicStatus | null; refresh: () => Promise<void> }) {
  const [problem, setProblem] = useState<string | null>(null);
  if (!status || status.mode !== "spotify") return null;
  if (!status.connected) return <p className="banner">Spotify disconnected. <a href={LOGIN_TAB} target="_blank" rel="noopener">Connect again</a></p>;
  if (!soundOff(status)) return null;
  const wake = () => startSpeaker().then((speaker) => host("/output", speaker)).then(refresh, (e: Error) => setProblem(e.message));
  return <p className="banner">{problem ?? "The sound is off."} <button onClick={wake}>Turn it on</button></p>;
}

/** One line in the lobby. The setup itself opens over it, so it never squeezes the players. With a label of its own it waits for a click. */
export function MusicButton({ label: ownLabel, ...music }: { status: HostMusicStatus | null; refresh: () => Promise<void>; label?: string }) {
  const { status } = music;
  const dialog = useRef<HTMLDialogElement>(null);
  const greeted = useRef(false);
  const title = useId();
  useEffect(() => {
    if (!status || greeted.current || ownLabel) return;
    greeted.current = true;
    // Back from the Spotify login, there is one step left: choosing where to play.
    if (location.search.includes("spotify=") || (status.connected && soundOff(status))) dialog.current?.showModal();
  }, [status, ownLabel]);
  if (!status) return null;
  const label = ownLabel ?? (status.mode === "fake" ? "Practice mode, no sound. Connect Spotify"
    : !status.connected ? "Spotify disconnected. Connect again"
    : soundOff(status) ? "Sound is off. Choose a speaker"
    : `Playing on ${status.output!.name === SPEAKER_NAME ? "this screen" : status.output!.name}`);
  return (
    <>
      <button className="music-button" onClick={() => dialog.current?.showModal()}>♪ {label}</button>
      <dialog ref={dialog} className="sound-settings" aria-labelledby={title}>
        <form method="dialog" className="settings-head">
          <h2 id={title}>{status.mode === "spotify" && status.connected ? "Speaker" : "Spotify"}</h2>
          <button aria-label="Close"><Icon name="close" /></button>
        </form>
        <MusicPanel {...music} />
      </dialog>
    </>
  );
}

function MusicPanel({ status, refresh }: { status: HostMusicStatus | null; refresh: () => Promise<void> }) {
  const [clientId, setClientId] = useState("");
  const [note, setNote] = useState<string | null>(() => (new URLSearchParams(location.search).get("spotify") === "failed" ? "Spotify didn't connect. Try again." : null));
  const [busy, setBusy] = useState(false);
  const [changing, setChanging] = useState(false);
  const [now] = useState(() => Date.now());
  const connected = status?.mode === "spotify" && status.connected;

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
        {status.ownClientId && <p className="fine">Your Spotify app needs this redirect address: {status.redirectUri}. <button className="link" onClick={() => setChanging(true)}>Change the Client ID</button></p>}
      </div>
    );
  }
  const warning = loginWarning(status, now);
  return (
    <div className="music">
      <Speakers status={status} refresh={refresh} />
      {warning && <p className="error">{warning} <a href={LOGIN_TAB} target="_blank" rel="noopener">Connect again</a></p>}
      <button className="link" disabled={busy} onClick={() => void run(async () => {
        stopSong();
        await host("/disconnect");
        // The lobby shows how to connect again. At home that is this same panel.
        if (!status.ownClientId) location.assign("/tv");
        return null;
      })}>Disconnect Spotify</button>
      {note && <p role="alert" className="error">{note}</p>}
    </div>
  );
}

interface Device {
  id: string;
  name: string;
  type?: string;
}
const HERE = "this screen";

/** Works like the Bluetooth list on a phone: pick a device, see that it's connected, try it. */
function Speakers({ status, refresh }: { status: HostMusicStatus; refresh: () => Promise<void> }) {
  /** Null while the first search runs. */
  const [devices, setDevices] = useState<Device[] | null>(null);
  const [looking, setLooking] = useState(false);
  const [connecting, setConnecting] = useState<string | null>(null);
  const [test, setTest] = useState<{ title: string; ms: number } | "starting" | "stopping" | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const look = useCallback(async () => {
    setLooking(true);
    try {
      const found = await host<Device[]>("/devices");
      setDevices(found.filter((d) => d.name !== SPEAKER_NAME));
    } catch (e) {
      setDevices((before) => before ?? []);
      setProblem((e as Error).message);
    }
    setLooking(false);
  }, []);
  useEffect(() => void look(), [look]);

  const playing = test !== null && typeof test === "object" ? test : null;
  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => setTest(null), playing.ms);
    return () => clearTimeout(timer);
  }, [playing]);

  const start = async () => {
    setProblem(null);
    setTest("starting");
    hush(20_000);
    try {
      setTest(await host<{ title: string; ms: number }>("/test"));
    } catch (e) {
      setTest(null);
      setProblem((e as Error).message);
    }
  };
  const stop = async () => {
    setTest("stopping");
    if (status.output?.thisScreen) stopSong();
    try {
      await host("/test/stop");
    } catch (e) {
      setProblem((e as Error).message);
    }
    setTest(null);
  };
  const choose = async (key: string, find: () => Promise<Speaker>) => {
    setProblem(null);
    setConnecting(key);
    try {
      // Otherwise the test song would play on where it was.
      if (playing) await stop();
      await host("/output", await find());
      await refresh();
    } catch (e) {
      setProblem((e as Error).message);
    }
    setConnecting(null);
  };

  const off = soundOff(status);
  const here = status.output?.name === SPEAKER_NAME;
  const busy = connecting !== null || test === "starting" || test === "stopping";
  const row = (key: string, name: string, type: string | undefined, connected: boolean, find: () => Promise<Speaker>) => (
    <li key={key}>
      <button className="device" aria-pressed={connected} disabled={busy} onClick={() => void choose(key, find)}>
        <DeviceIcon type={type} />
        <span className="device-name">{name}</span>
        {connecting === key ? <span className="device-state">Connecting…</span> : connected && <span className="device-state on">Connected <Icon name="check" /></span>}
      </button>
    </li>
  );
  return (
    <>
      <p className="fine" role="status">{off ? "Choose where the songs play." : `Playing on ${here ? HERE : status.output!.name}.`}</p>
      <div className="devices">
        <ul aria-label="This computer">{row(HERE, "This screen", "Computer", !off && here, startSpeaker)}</ul>
        <div className="devices-head">
          <h3>Other devices</h3>
          <button className="text-button" disabled={looking} onClick={() => { setProblem(null); void look(); }}>{looking ? "Searching…" : "Refresh"}</button>
        </div>
        {devices?.length ? (
          <ul aria-label="Other devices">{devices.map((d) => row(d.id, d.name, d.type, !here && status.output?.id === d.id, async () => ({ id: d.id, name: d.name })))}</ul>
        ) : (
          <p className="fine">{devices ? "Nothing found. Open Spotify on a speaker, TV or phone, then refresh." : "Searching for devices…"}</p>
        )}
      </div>
      {problem && <p role="alert" className="error">{problem}</p>}
      <div className="sound-test">
        <p>
          <b>Sound test</b>
          <span className="fine">{playing ? playing.title : off ? "Choose a device first" : "Plays a few seconds of a song"}</span>
        </p>
        <button className="test-button" disabled={off || busy} onClick={() => void (playing ? stop() : start())}>
          <Icon name={playing ? "stop" : "play"} />
          {test === "starting" ? "Starting…" : test === "stopping" ? "Stopping…" : playing ? "Stop" : "Test the sound"}
        </button>
        {playing && <i className="test-progress" style={{ animationDuration: `${playing.ms}ms` }} />}
      </div>
    </>
  );
}
