import type { IncomingMessage } from "node:http";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { MusicProvider } from "@tracklash/core";
import type { Speaker, SpotifyHealth } from "@tracklash/protocol";
import type { Clock } from "./clock.ts";
import type { HostAccess } from "./host-access.ts";
import { HostMusic, newLogin, NotInvitedError, type HostMusicOptions } from "./host-music.ts";
import { Jukebox } from "./jukebox.ts";
import { complain } from "./log.ts";
import { SoundWatch } from "./sound-watch.ts";

/** Whoever provides the music for a room: one Spotify account with its own queue and its own speaker, however many browsers it is used in. Hosts share nothing. */
export interface Host {
  readonly id: string;
  epoch: number;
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
const LOGIN_MS = 10 * 60_000;
const MAX_LOGINS = 1_000;
const WORST_FIRST: SpotifyHealth[] = ["reconnect", "trouble", "renew_soon", "ok"];

/** Mid-game, somebody connected a different account than the game started with. */
export class OtherAccountError extends Error {}

export class Hosts {
  private hosts = new Map<string, Host>();
  private logins = new Map<string, { login: ReturnType<typeof newLogin>; back: string; at: number }>();
  private timer: NodeJS.Timeout | null = null;
  /** Set once the rooms exist. */
  inUse: (host: Host) => boolean = () => false;

  private constructor(private clock: Clock, private access: HostAccess, private online: OnlineSpotify | null) {}

  static async open(music: MusicProvider, clock: Clock, access: HostAccess, online: OnlineSpotify | null): Promise<Hosts> {
    const hosts = new Hosts(clock, access, online);
    if (!online) {
      hosts.add(HOME, music, 0);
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

  /** The host who sent this request. Undefined: nobody has connected Spotify in this browser. */
  of(req: IncomingMessage): Host | undefined {
    if (!this.online) return this.hosts.get(HOME);
    const session = this.access.session(req.headers);
    const host = this.hosts.get(session?.id ?? "");
    return host?.epoch === session?.epoch ? host : undefined;
  }

  /** The host with this id, made now if needed. Only for ids that belong to an approved account. */
  async start(id: string): Promise<Host | null> {
    const known = this.hosts.get(id);
    if (known) return known;
    if (!this.online || !ID.test(id)) return null;
    const { dataDir, clientId, key, ...rest } = this.online;
    const music = await HostMusic.open({ ...rest, dataDir, publicUrl: this.access.origin, own: { clientId, key, file: join("hosts", `${id}.json`) } });
    const epoch = Number(await readFile(this.epochFile(id), "utf8").catch(() => "0")) || 0;
    return this.hosts.get(id) ?? this.add(id, music, epoch);
  }

  /** Where to send a browser that wants to connect Spotify. Changes nothing until Spotify approves. */
  startLogin(back: string): { url: string; state: string } {
    for (const [state, { at }] of this.logins) if (Date.now() - at > LOGIN_MS || this.logins.size >= MAX_LOGINS) this.logins.delete(state);
    const login = newLogin({ clientId: this.online!.clientId, publicUrl: this.access.origin!, fetch: this.online!.fetch });
    this.logins.set(login.state, { login, back, at: Date.now() });
    return login;
  }
  /** The page to return to, or null when this server doesn't know the login (any more). */
  returnFor(state: string): string | null {
    return this.logins.get(state)?.back ?? null;
  }
  /** The host whose account this is, connected. Throws, and leaves every working login alone, when Spotify says no. */
  async finishLogin(query: URLSearchParams, current: Host | undefined): Promise<Host> {
    const state = query.get("state") ?? "";
    const { login } = this.logins.get(state)!;
    this.logins.delete(state);
    const { account, tokens } = await login.finish(query);
    const id = this.access.hostId(account);
    // The game would go on waiting for the first account while its host believes all is well.
    if (current && current.id !== id && current.jukebox.busy) throw new OtherAccountError("A game is running with another Spotify account.");
    const host = (await this.start(id))!;
    await (host.music as HostMusic).adopt(tokens);
    return host;
  }
  async disconnect(host: Host): Promise<void> {
    // Afterwards nobody could stop the song any more.
    if (host.jukebox.user?.inSong) await host.jukebox.pause().catch((e) => complain("pause failed", e));
    host.epoch++;
    if (this.online) await writeFile(this.epochFile(host.id), String(host.epoch), { mode: 0o600 }).catch((e) => complain("A disconnect can't be saved", e));
    await (host.music as HostMusic).disconnect();
  }

  /** On the internet, a working Spotify login is what makes somebody a host. At home everybody in the room may open one. */
  connected(host: Host | undefined): boolean {
    return host !== undefined && (!this.online || (host.music instanceof HostMusic && host.music.ready));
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

  /** Logins can die quietly between game nights. */
  watch(): void {
    void this.checkLogins();
    this.timer = setInterval(() => void this.checkLogins(), CHECK_MS).unref();
  }
  async checkLogins(): Promise<void> {
    for (const host of [...this.hosts.values()]) {
      if (!(host.music instanceof HostMusic)) continue;
      await host.music.checkLogin().catch((e) => (e instanceof NotInvitedError ? this.disconnect(host) : complain("login check", e)));
    }
  }

  close(): void {
    if (this.timer) clearInterval(this.timer);
    for (const host of this.hosts.values()) host.sound.close();
  }

  private epochFile(id: string): string {
    return join(this.online!.dataDir, "hosts", `${id}.epoch`);
  }
  private add(id: string, music: MusicProvider, epoch: number): Host {
    const jukebox = new Jukebox(music, () => this.clock.now());
    const host: Host = { id, epoch, music, jukebox, sound: new SoundWatch(jukebox, this.clock) };
    this.hosts.set(id, host);
    return host;
  }
}
