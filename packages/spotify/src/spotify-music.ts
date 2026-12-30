import type { MusicProvider, Track } from "@tracklash/core";
import { SpotifyApi } from "./api.ts";
import type { SpotifyAuth } from "./auth.ts";
import { NoDeviceError, PlaybackNotConfirmedError, SpotifyApiError, SpotifyError, SpotifyUnavailableError } from "./errors.ts";
import { wait, type Fetch } from "./http.ts";
import { parseTrackLink, type TrackRef } from "./links.ts";

export interface SpotifyDevice {
  id: string;
  name: string;
  type: string;
  isActive: boolean;
}

export interface PlaybackState {
  isPlaying: boolean;
  /** The song Spotify says is loaded. */
  uri: string | null;
  /** The song we asked for, when Spotify swapped in the version for the host's country. */
  linkedFromUri: string | null;
  progressMs: number | null;
  deviceId: string | null;
}

export interface WrongPlace {
  offMs: number;
  fixed: boolean;
  tookMs: number;
}

export interface SpotifyMusicOptions {
  auth: SpotifyAuth;
  fetch?: Fetch;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  timeoutMs?: number;
  maxRetryWaitMs?: number;
  /** How often and how long to look for a play or pause in the player state. */
  confirmEveryMs?: number;
  confirmForMs?: number;
  /** How long a device that just appeared may take to show up in the device list. */
  findForMs?: number;
  /** Told when Spotify started a song somewhere else than asked: how far off, whether it moved in the end, and how long after the start that was. */
  onWrongPlace?: (report: WrongPlace) => void;
}

const TRACK_URI = /^spotify:track:[A-Za-z0-9]{22}$/;
const SAME_PLACE_MS = 2_500;
/** How long a jump may take to show in the player state before asking again. */
const MOVE_WITHIN_MS = 1_500;
const MOVE_TRIES = 2;
const SEARCH_LIMIT = 10; // Spotify's maximum since February 2026.

/** The real MusicProvider. Never uses Spotify's queue: the game decides what plays and when it stops. */
export class SpotifyMusic implements MusicProvider {
  readonly name = "spotify";
  readonly auth: SpotifyAuth;
  private readonly api: SpotifyApi;
  private readonly fetcher: Fetch;
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly timeoutMs: number;
  private readonly confirmEveryMs: number;
  private readonly confirmForMs: number;
  private readonly findForMs: number;
  private readonly onWrongPlace: (report: WrongPlace) => void;
  private device: { id: string; name: string | null } | null = null;
  private tail: Promise<unknown> = Promise.resolve();

  constructor(options: SpotifyMusicOptions) {
    this.auth = options.auth;
    this.fetcher = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? wait;
    this.timeoutMs = options.timeoutMs ?? 5000;
    this.confirmEveryMs = options.confirmEveryMs ?? 250;
    this.confirmForMs = options.confirmForMs ?? 4000;
    this.findForMs = options.findForMs ?? 5000;
    this.onWrongPlace = options.onWrongPlace ?? (() => {});
    this.api = new SpotifyApi({
      auth: this.auth, fetch: this.fetcher, now: this.now, sleep: this.sleep,
      timeoutMs: this.timeoutMs, maxRetryWaitMs: options.maxRetryWaitMs ?? 5000,
    });
  }

  async search(query: string): Promise<Track[]> {
    const q = query.trim().slice(0, 250);
    if (!q) return [];
    const reply = (await this.api.call("GET", "/search", { query: { q, type: "track", limit: String(SEARCH_LIMIT) } })) as { tracks?: { items?: (RawTrack | null)[] } } | null;
    return (reply?.tracks?.items ?? []).filter((t): t is RawTrack => t !== null && isPlayable(t)).slice(0, SEARCH_LIMIT).map(toTrack);
  }

  /** Null when the song does not exist or cannot be played on the host's account. Play the returned `uri`, which may differ. */
  async getTrack(idOrUri: string): Promise<Track | null> {
    const id = /^(?:spotify:track:)?([A-Za-z0-9]{22})$/.exec(idOrUri)?.[1];
    if (!id) throw new SpotifyError("Not a Spotify track id");
    try {
      const raw = (await this.api.call("GET", `/tracks/${id}`)) as RawTrack;
      return isPlayable(raw) ? toTrack(raw) : null;
    } catch (error) {
      if (error instanceof SpotifyApiError && (error.status === 404 || error.status === 400)) return null;
      throw error;
    }
  }

  parseTrackLink(link: string): Promise<TrackRef> {
    return parseTrackLink(link, { fetch: this.fetcher, timeoutMs: this.timeoutMs });
  }

  /** Whose account this is. Answers 403 when the app's owner hasn't added them. */
  async accountId(): Promise<string> {
    const me = (await this.api.call("GET", "/me")) as { id?: unknown } | null;
    if (typeof me?.id !== "string" || !me.id) throw new SpotifyApiError(200, null, "account reply was not understood");
    return me.id;
  }

  /** Devices that accept commands. Spotify lists some it will not let us control; those are left out. */
  async listDevices(): Promise<SpotifyDevice[]> {
    const reply = (await this.api.call("GET", "/me/player/devices")) as { devices?: RawDevice[] } | null;
    return (reply?.devices ?? []).flatMap((d) => (d.id && !d.is_restricted ? [{ id: d.id, name: d.name, type: d.type, isActive: d.is_active }] : []));
  }

  /** Plays on this device from now on, without sending anything to Spotify yet. */
  useDevice(device: { id: string; name?: string } | null): void {
    this.device = device && { id: device.id, name: device.name ?? null };
  }

  /** Moves the session to this device and uses it from now on. Music that is already playing keeps playing there. */
  transfer(device: { id: string; name?: string }): Promise<void> {
    return this.serial(async () => {
      await this.transferTo(device.id);
      this.useDevice(device);
    });
  }

  async playbackState(): Promise<PlaybackState | null> {
    const raw = (await this.api.call("GET", "/me/player")) as RawState | null;
    if (!raw) return null;
    return {
      isPlaying: raw.is_playing === true,
      uri: raw.item?.uri ?? null,
      linkedFromUri: raw.item?.linked_from?.uri ?? null,
      progressMs: raw.progress_ms ?? null,
      deviceId: raw.device?.id ?? null,
    };
  }

  /** Resolves once the player state shows this song playing. If it rejects, call `pause()`: the song may still start late. */
  play(uri: string, positionMs: number): Promise<void> {
    if (!TRACK_URI.test(uri)) return Promise.reject(new SpotifyError("Only Spotify track URIs can be played"));
    if (!Number.isFinite(positionMs) || positionMs < 0) return Promise.reject(new SpotifyError("The start position must be zero or more"));
    const position = Math.round(positionMs);
    return this.serial(async () => {
      const device = this.device ?? (await this.pickDevice());
      const start = (id: string) => this.api.call("PUT", "/me/player/play", { query: { device_id: id }, body: { uris: [uri], position_ms: position } });
      let id = device.id;
      try {
        await start(id);
      } catch (error) {
        if (!(error instanceof SpotifyApiError && error.status === 404)) throw error;
        // The device went to sleep or came back under a new id. Find it, wake it, try once more.
        id = await this.findAgain(device);
        await this.transferTo(id);
        await start(id);
      }
      const startedAt = this.now();
      let seen: PlaybackState | null = null;
      const confirmed = await this.confirm((s) => {
        seen = s;
        if (s === null || !s.isPlaying || (s.deviceId !== null && s.deviceId !== id)) return false;
        if (s.uri === uri || s.linkedFromUri === uri) return true;
        // Spotify may play the same song under another id and no longer reliably says so. Then the place in the song gives it away.
        const expected = position + (this.now() - startedAt);
        return s.deviceId === id && s.uri !== null && position > 0 && s.progressMs !== null && Math.abs(s.progressMs - expected) < SAME_PLACE_MS;
      });
      if (!confirmed) throw new PlaybackNotConfirmedError("Spotify accepted the song but did not start it");
      await this.correctPlace(seen, id, position, startedAt).catch(() => {});
    });
  }

  /** Some players start a song at the top, or where it last stopped. The right song in the wrong place still counts as playing, so this never fails the song. */
  private async correctPlace(seen: PlaybackState | null, device: string, position: number, startedAt: number): Promise<void> {
    let since = startedAt;
    const off = (s: PlaybackState | null) => {
      if (!s?.isPlaying || s.progressMs === null) return 0;
      const early = s.progressMs - position;
      const late = early - (this.now() - since);
      return early < -SAME_PLACE_MS ? early : late > SAME_PLACE_MS ? late : 0;
    };
    if (!off(seen)) return;
    // The first answer after a start can be an old one.
    await this.sleep(this.confirmEveryMs);
    const offMs = off(await this.playbackState());
    if (!offMs) return;
    let fixed = false;
    try {
      for (let tries = 0; !fixed && tries < MOVE_TRIES; tries++) {
        await this.api.call("PUT", "/me/player/seek", { query: { position_ms: String(position), device_id: device } });
        since = this.now();
        fixed = await this.confirm((s) => s !== null && s.isPlaying && s.progressMs !== null && !off(s), MOVE_WITHIN_MS);
      }
    } finally {
      this.onWrongPlace({ offMs, fixed, tookMs: this.now() - startedAt });
    }
  }

  /** Resolves once nothing is playing. Already paused, or no active device, counts as done. */
  pause(): Promise<void> {
    return this.serial(async () => {
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          // No device_id: this stops whichever device is making sound.
          await this.api.call("PUT", "/me/player/pause");
        } catch (error) {
          // Spotify answers 403 or 404 when there is nothing to pause. The player state decides.
          const maybeFine = error instanceof SpotifyUnavailableError || (error instanceof SpotifyApiError && error.status !== 400);
          if (!maybeFine) throw error;
        }
        if (await this.confirm((s) => s === null || !s.isPlaying)) return;
      }
      throw new PlaybackNotConfirmedError("Spotify did not stop the music");
    });
  }

  /** One playback command at a time, in the order they were asked for: Spotify does not promise to keep the order itself. */
  private serial<T>(job: () => Promise<T>): Promise<T> {
    const run = this.tail.then(job);
    this.tail = run.catch(() => {});
    return run;
  }

  private async confirm(done: (state: PlaybackState | null) => boolean, forMs = this.confirmForMs): Promise<boolean> {
    const deadline = this.now() + forMs;
    for (;;) {
      if (done(await this.playbackState())) return true;
      if (this.now() + this.confirmEveryMs > deadline) return false;
      await this.sleep(this.confirmEveryMs);
    }
  }

  private async transferTo(id: string): Promise<void> {
    try {
      await this.api.call("PUT", "/me/player", { body: { device_ids: [id], play: false } });
    } catch (error) {
      if (error instanceof SpotifyApiError && error.status === 404) throw new NoDeviceError("That device is not available any more");
      throw error;
    }
  }

  private async pickDevice(): Promise<SpotifyDevice> {
    const devices = await this.listDevices();
    const device = devices.find((d) => d.isActive) ?? (devices.length === 1 ? devices[0] : undefined);
    if (!device) throw new NoDeviceError(devices.length ? "Choose which device should play" : "Open Spotify on the device that should play");
    return device;
  }

  private async findAgain(device: { id: string; name: string | null }): Promise<string> {
    const look = async () => {
      const devices = await this.listDevices();
      const sameName = devices.filter((d) => device.name !== null && d.name === device.name);
      return devices.find((d) => d.id === device.id) ?? (sameName.length === 1 ? sameName[0] : undefined);
    };
    // A browser speaker says it is ready before Spotify's servers know about it.
    const deadline = this.now() + this.findForMs;
    let found = await look();
    while (!found && this.now() < deadline) {
      await this.sleep(1000);
      found = await look();
    }
    if (!found) throw new NoDeviceError("The chosen device is gone. Open Spotify on it, or choose another.");
    if (this.device?.id === device.id) this.device = { id: found.id, name: found.name };
    return found.id;
  }
}

interface RawTrack {
  uri: string;
  name: string;
  duration_ms: number;
  explicit?: boolean;
  is_local?: boolean;
  is_playable?: boolean;
  restrictions?: { reason?: string };
  artists?: { name: string }[];
  album?: { images?: { url: string }[] };
  external_ids?: { isrc?: string };
}
interface RawDevice {
  id: string | null;
  name: string;
  type: string;
  is_active: boolean;
  is_restricted: boolean;
}
interface RawState {
  is_playing?: boolean;
  progress_ms?: number | null;
  item?: { uri?: string; linked_from?: { uri?: string } } | null;
  device?: { id?: string | null };
}

const isPlayable = (t: RawTrack) => t.is_playable !== false && !t.restrictions && !t.is_local && TRACK_URI.test(t.uri);

const toTrack = (t: RawTrack): Track => ({
  uri: t.uri,
  title: t.name,
  artist: (t.artists ?? []).map((a) => a.name).join(", "),
  durationMs: t.duration_ms,
  explicit: t.explicit === true,
  artUrl: t.album?.images?.[0]?.url ?? null,
  isrc: t.external_ids?.isrc ?? null,
});
