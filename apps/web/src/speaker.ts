import type { HostMusicStatus, Speaker } from "@tracklash/protocol";

/** Turns this browser tab into a Spotify speaker (Web Playback SDK). Lives outside React so it survives every screen change. */
interface Player {
  connect(): Promise<boolean>;
  disconnect(): void;
  pause(): Promise<void>;
  activateElement(): Promise<void>;
  addListener(event: string, run: (e: { device_id?: string; message?: string }) => void): void;
}
declare global {
  interface Window {
    onSpotifyWebPlaybackSDKReady?: () => void;
    Spotify?: { Player: new (options: { name: string; volume: number; getOAuthToken: (give: (token: string) => void) => void }) => Player };
  }
}

export const SPEAKER_NAME = "Tracklash TV";
let player: Player | null = null;
let deviceId: string | null = null;
let problem: string | null = null;

const listeners = new Set<() => void>();
const changed = () => listeners.forEach((run) => run());

export const speakerReady = () => deviceId !== null && problem === null;
/** The device that can play right now in this tab, or null. */
export const speakerId = () => (speakerReady() ? deviceId : null);
/** Returns a function that stops listening. */
export function onSpeaker(run: () => void): () => void {
  listeners.add(run);
  return () => void listeners.delete(run);
}
/** The player is gone, but this page was clicked before, so the browser allows sound without another click. */
export const canRestart = () => player === null && navigator.userActivation?.hasBeenActive === true;
export const playHere = (speaker: Speaker) => host("/output", speaker);
/** Spotify gave this tab a new device id. Only matters if the host still wants the music here. */
async function newId(id: string) {
  const status = (await (await fetch("/api/host/spotify", { cache: "no-store" })).json()) as HostMusicStatus;
  if (status.output?.thisScreen) await playHere({ id, name: SPEAKER_NAME, thisScreen: true });
}

export async function host<T>(path: string, body: unknown = {}): Promise<T> {
  const reply = await fetch(`/api/host/spotify${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  const data = await reply.json();
  if (!reply.ok) throw new Error(data.error ?? "That didn't work.");
  return data as T;
}

/** Stops the song right here in the browser. Backs up the command that goes through Spotify's servers. */
export const stopSong = () => void player?.pause().catch(() => {});

function loadSdk(): Promise<void> {
  if (window.Spotify) return Promise.resolve();
  return new Promise((resolve, reject) => {
    window.onSpotifyWebPlaybackSDKReady = resolve;
    const script = document.createElement("script");
    script.src = "https://sdk.scdn.co/spotify-player.js";
    script.onerror = () => {
      script.remove();
      reject(new Error("Spotify's player didn't load. Is this computer online?"));
    };
    document.head.append(script);
  });
}

/** Call from a click: browsers only allow sound after one. */
export async function startSpeaker(): Promise<Speaker> {
  await loadSdk();
  problem = null;
  if (player && deviceId) {
    await player.activateElement();
    changed();
    return { id: deviceId, name: SPEAKER_NAME, thisScreen: true };
  }
  player?.disconnect();
  const made = new window.Spotify!.Player({
    name: SPEAKER_NAME,
    volume: 0.8,
    getOAuthToken: (give) => void host<{ token: string }>("/token").then((t) => give(t.token), (e) => console.error(e)),
  });
  player = made;
  const ready = new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error("Spotify's player didn't get ready. Try again, or use Chrome.")), 20_000);
    made.addListener("ready", ({ device_id }) => {
      // Spotify gives a new id after a dropped connection, so tell the server every time.
      deviceId = device_id!;
      clearTimeout(timer);
      resolve(deviceId);
      changed();
      void newId(deviceId).catch(console.error);
    });
    made.addListener("not_ready", () => {
      deviceId = null;
      changed();
    });
    made.addListener("autoplay_failed", () => {
      problem = "The browser blocked the sound.";
      changed();
    });
    for (const [event, text] of [
      ["initialization_error", "This browser can't play Spotify. Use Chrome, or play on a Spotify device."],
      ["authentication_error", "Spotify wants you to connect again."],
      ["account_error", "Spotify Premium is needed to play songs."],
    ] as const) {
      made.addListener(event, () => {
        clearTimeout(timer);
        player = null;
        deviceId = null;
        changed();
        reject(new Error(text));
      });
    }
  });
  await made.activateElement();
  await made.connect();
  return { id: await ready, name: SPEAKER_NAME, thisScreen: true };
}
