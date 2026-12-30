import type { IncomingMessage } from "node:http";
import { mkdir, readdir } from "node:fs/promises";
import { join } from "node:path";
import type { MusicProvider } from "@tracklash/core";
import type { Speaker, SpotifyHealth } from "@tracklash/protocol";
import type { Clock } from "./clock.ts";
import { SESSION_MS, type HostAccess } from "./host-access.ts";
import { HostMusic, type HostMusicOptions } from "./host-music.ts";
import { Jukebox } from "./jukebox.ts";
import { complain } from "./log.ts";
import { SoundWatch, type SoundListener } from "./sound-watch.ts";

/** Whoever provides the music for a room: one Spotify account with its own queue and its own speaker. Hosts share nothing. */
export interface Host {
  readonly id: string;
  readonly music: MusicProvider;
  readonly jukebox: Jukebox;
  readonly sound: SoundWatch;
}

/** Set when the game is on the internet: everybody who hosts brings their own Spotify. */
export interface OnlineSpotify extends Pick<HostMusicOptions, "fetch" | "findForMs" | "testClipMs"> {
  dataDir: string;
  clientId: string;
  /** Locks the saved logins. */
  key: Buffer;
}

const HOME = "home";
const ID = /^[0-9a-f]{32}$/;
const CHECK_MS = 60 * 60_000;
/** Far more than the handful of people Spotify allows, so only somebody making a mess gets here. */
const MAX_HOSTS = 200;
const WORST_FIRST: SpotifyHealth[] = ["reconnect", "trouble", "renew_soon", "ok"];

export class Hosts {
  private hosts = new Map<string, Host>();
  private timer: NodeJS.Timeout | null = null;
  /** Set once the rooms exist. */
  inUse: (host: Host) => boolean = () => false;

  private constructor(private clock: Clock, private access: HostAccess, private online: OnlineSpotify | null) {}

  static async open(music: MusicProvider, clock: Clock, access: HostAccess, online: OnlineSpotify | null): Promise<Hosts> {
    const hosts = new Hosts(clock, access, online);
    if (!online) {
      hosts.add(HOME, music);
      return hosts;
    }
    // Every login is one file, so whoever connected before a restart is still connected after it.
    await mkdir(join(online.dataDir, "hosts"), { recursive: true, mode: 0o700 });
    for (const file of await readdir(join(online.dataDir, "hosts"))) {
      const id = file.replace(/\.json$/, "");
      if (ID.test(id)) await hosts.start(id).catch((e) => complain("A saved Spotify login can't be used", e));
    }
    return hosts;
  }

  /** The host who sent this request. Undefined: nobody here has started a login in this browser. */
  of(req: IncomingMessage): Host | undefined {
    return this.hosts.get(this.online ? (this.access.session(req.headers) ?? "") : HOME);
  }

  /** The host with this id, made now if needed. Null when the server has no room for another. */
  async start(id: string): Promise<Host | null> {
    const known = this.hosts.get(id);
    if (known) return known;
    if (!this.online || !ID.test(id)) return null;
    if (this.hosts.size >= MAX_HOSTS) {
      // Somebody who never finished a login makes way.
      const idle = [...this.hosts.values()].find((h) => !this.connected(h) && !this.inUse(h));
      if (!idle) return null;
      this.hosts.delete(idle.id);
    }
    const { dataDir, clientId, key, ...rest } = this.online;
    const music = await HostMusic.open({ ...rest, dataDir, publicUrl: this.access.origin, own: { clientId, key, file: join("hosts", `${id}.json`) } });
    return this.hosts.get(id) ?? this.add(id, music);
  }

  /** On the internet, a working Spotify login is what makes somebody a host. At home everybody in the room may open one. */
  connected(host: Host | undefined): boolean {
    return host !== undefined && (!this.online || (host.music instanceof HostMusic && host.music.ready));
  }

  /** Two browsers can be logged in to the same Spotify account, and that account still plays one song at a time. */
  claim(host: Host, room: SoundListener): boolean {
    return !this.accountBusy(host) && host.jukebox.claim(room);
  }
  /** True while another host's game is using this host's account. */
  accountBusy(host: Host): boolean {
    const account = (h: Host) => (h.music instanceof HostMusic ? h.music.account : null);
    return account(host) !== null && [...this.hosts.values()].some((h) => h !== host && h.jukebox.busy && account(h) === account(host));
  }

  speakers(): Record<string, Speaker> {
    return Object.fromEntries([...this.hosts.values()].flatMap((h) => (h.music instanceof HostMusic && h.music.speaker ? [[h.id, h.music.speaker]] : [])));
  }
  restoreSpeakers(saved: Record<string, Speaker>): void {
    for (const [id, speaker] of Object.entries(saved)) {
      const music = this.hosts.get(id)?.music;
      if (music instanceof HostMusic) music.restoreOutput(speaker);
    }
  }

  /** For strangers: the worst state of any login that matters now. */
  async health(): Promise<SpotifyHealth> {
    const states = await Promise.all([...this.hosts.values()].flatMap((h) =>
      h.music instanceof HostMusic && (!this.online || h.music.ready || this.inUse(h)) ? [h.music.health()] : []));
    return WORST_FIRST.find((s) => states.some((one) => one.spotify === s)) ?? "practice";
  }

  /** Logins can die quietly between game nights. Also clears out the ones no browser can use any more. */
  watch(): void {
    void this.checkLogins();
    this.timer = setInterval(() => void this.checkLogins(), CHECK_MS).unref();
  }
  async checkLogins(): Promise<void> {
    for (const host of [...this.hosts.values()]) {
      if (!(host.music instanceof HostMusic)) continue;
      if (this.online && !this.inUse(host)) {
        const since = await host.music.loggedInSince().catch(() => null);
        if (since !== null && since + SESSION_MS < Date.now()) await host.music.disconnect().catch((e) => complain("An old login can't be removed", e));
      }
      await host.music.checkLogin();
    }
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    for (const host of this.hosts.values()) host.sound.close();
  }

  private add(id: string, music: MusicProvider): Host {
    const jukebox = new Jukebox(music, () => this.clock.now());
    const host = { id, music, jukebox, sound: new SoundWatch(jukebox, this.clock) };
    this.hosts.set(id, host);
    return host;
  }
}
