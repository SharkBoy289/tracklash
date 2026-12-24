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

export const speakerReady = () => deviceId !== null && problem === null;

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
export async function startSpeaker(): Promise<{ id: string; name: string }> {
  await loadSdk();
  problem = null;
  if (player && deviceId) {
    await player.activateElement();
    return { id: deviceId, name: SPEAKER_NAME };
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
      void host("/output", { id: deviceId, name: SPEAKER_NAME }).catch(console.error);
    });
    made.addListener("not_ready", () => (deviceId = null));
    made.addListener("autoplay_failed", () => (problem = "The browser blocked the sound."));
    for (const [event, text] of [
      ["initialization_error", "This browser can't play Spotify. Use Chrome, or play on a Spotify device."],
      ["authentication_error", "Spotify wants you to connect again."],
      ["account_error", "Spotify Premium is needed to play songs."],
    ] as const) {
      made.addListener(event, () => {
        clearTimeout(timer);
        player = null;
        deviceId = null;
        reject(new Error(text));
      });
    }
  });
  await made.activateElement();
  await made.connect();
  return { id: await ready, name: SPEAKER_NAME };
}
