import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import type { Track } from "@tracklash/core";
import {
  BROWSER_PLAYER_SCOPES, EncryptedFileTokenStore, LoginError, NoDeviceError, parseEncryptionKey, RateLimitedError, ReconnectNeededError, SpotifyApiError, SpotifyAuth, SpotifyMusic,
  SpotifyUnavailableError,
} from "@tracklash/spotify";
import type { HostMusicStatus, Speaker, SpotifyHealth } from "@tracklash/protocol";
import { findLink, LinkProblem, linkProblem } from "./links.ts";
import { FakeSpotify } from "./fake-spotify.ts";
import { complain } from "./log.ts";
import type { Trouble, WatchedMusic } from "./sound-watch.ts";

export interface HostMusicOptions {
  /** Private folder for the Client ID and the encrypted login. */
  dataDir: string;
  /** Must match the redirect URI registered in the host's Spotify app, port included. */
  redirectUri?: string;
  /** Set when the game is on the internet. Spotify then sends the host back to this address. */
  publicUrl?: string | null;
  /** Tests replace this so nothing ever reaches the real Spotify. */
  fetch?: typeof fetch;
  /** On the internet: the app and the key belong to the server, and every host has a login file of their own. Never plays made-up songs. */
  own?: { clientId: string; key: Buffer; file: string };
  /** How long to look for a speaker that just went away. Tests don't want to wait. */
  findForMs?: number;
  /** How long "Test the sound" plays. */
  testClipMs?: number;
}

const DAY = 86_400_000;
/** Spotify let them log in, but the app's owner hasn't added their account. */
export class NotInvitedError extends Error {}
const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

/**
 * The host's music: made-up songs until Spotify is connected, then Spotify for good.
 * A login that expires mid-game shows up as an error. It never silently turns into fake songs.
 */
export class HostMusic implements WatchedMusic {
  private fake = new FakeSpotify();
  private spotify: SpotifyMusic | null = null;
  private live = false;
  private output: Speaker | null = null;
  /** Spotify refused the login, even with a fresh token. */
  private refused = false;
  /** Browser tabs that can play right now, by connection. */
  private tabs = new Map<object, string>();
  onSoundChange = () => {};
  private callback: Server | null = null;
  /** The page each login on the internet returns to. */
  private logins = new Map<string, string>();
  /** False after Spotify turned down or didn't answer the last check. */
  private loginWorks = true;
  private triedAgainAt = 0;
  /** There is a login, as far as we know. */
  private hasLogin = false;
  /** Whose Spotify this is, once Spotify has said so. Never leaves the server. */
  account: string | null = null;
  readonly redirectUri: string;
  readonly testClipMs: number;

  private constructor(private options: HostMusicOptions) {
    this.testClipMs = options.testClipMs ?? 8_000;
    this.redirectUri = options.publicUrl ? `${options.publicUrl}/api/host/spotify/callback` : (options.redirectUri ?? "http://127.0.0.1:8888/callback");
  }

  static async open(options: HostMusicOptions): Promise<HostMusic> {
    const host = new HostMusic(options);
    if (options.own) {
      await host.use(options.own.clientId);
      host.live = true;
      host.hasLogin = (await host.spotify!.auth.status()).connected;
      return host;
    }
    try {
      const saved = JSON.parse(await readFile(host.file("spotify.json"), "utf8")) as { clientId: string };
      await host.use(saved.clientId);
      host.live = host.hasLogin = (await host.spotify!.auth.status()).connected;
    } catch (e) {
      if (!missing(e)) complain("The saved Spotify login can't be used. Connect again from the TV page", e);
    }
    return host;
  }

  /** Without asking anybody: this host can play songs. */
  get ready(): boolean {
    return this.live && this.hasLogin && !this.refused;
  }
  get name(): string {
    return this.active.name;
  }
  private get active(): SpotifyMusic | FakeSpotify {
    return this.live && this.spotify ? this.spotify : this.fake;
  }

  /** A pasted Spotify link finds exactly that song. */
  search(query: string): Promise<Track[]> {
    return this.noticeLogout(() => this.find(query));
  }
  private async find(query: string): Promise<Track[]> {
    const link = findLink(query);
    if (this.live && this.spotify && link) {
      const { uri } = await this.spotify.parseTrackLink(link).catch((e) => {
        throw linkProblem(e);
      });
      const track = await this.spotify.getTrack(uri);
      if (!track) throw new LinkProblem("song_not_found");
      return [track];
    }
    return this.active.search(query);
  }
  async getTrack(uri: string): Promise<Track | null> {
    if (this.live && !/^spotify:track:[A-Za-z0-9]{22}$/.test(uri)) return null;
    return this.noticeLogout(() => this.active.getTrack(uri));
  }
  play(uri: string, positionMs: number): Promise<void> {
    return this.noticeLogout(async () => {
      // Left alone, the adapter would look for some other device that happens to be on.
      if (this.live && this.speakerMissing) throw new NoDeviceError("The chosen speaker is not there");
      await this.active.play(uri, positionMs);
    });
  }
  pause(): Promise<void> {
    return this.noticeLogout(() => this.active.pause());
  }

  async soundTrouble(error?: unknown): Promise<Trouble | null> {
    if (!this.live || !this.spotify) return null;
    if (error instanceof ReconnectNeededError || !(await this.loggedIn())) return { why: "login" };
    if (error instanceof RateLimitedError) return { why: "network", retryAfterMs: error.retryAfterMs };
    if (error instanceof SpotifyUnavailableError || (error instanceof SpotifyApiError && error.status >= 500)) return { why: "network" };
    if (error instanceof NoDeviceError || this.speakerMissing) return { why: "speaker" };
    if (this.output!.thisScreen) return null;
    try {
      const { id, name } = this.output!;
      const devices = await this.noticeLogout(() => this.connection().listDevices());
      // Devices can come back under a new id. The adapter finds them by name too.
      return devices.some((d) => d.id === id || d.name === name) ? null : { why: "speaker" };
    } catch (e) {
      return e instanceof ReconnectNeededError ? { why: "login" } : { why: "network", ...(e instanceof RateLimitedError ? { retryAfterMs: e.retryAfterMs } : {}) };
    }
  }
  /** What we know without asking Spotify: nothing was chosen, or it was a browser tab that is closed or silent. */
  private get speakerMissing(): boolean {
    return !this.output || (this.output.thisScreen === true && ![...this.tabs.values()].includes(this.output.id));
  }
  /** A browser tab says whether its own speaker works. Null: it doesn't, or the tab is gone. */
  tabSpeaker(tab: object, id: string | null): void {
    if ((this.tabs.get(tab) ?? null) === id) return;
    if (id === null) this.tabs.delete(tab);
    else this.tabs.set(tab, id);
    this.onSoundChange();
  }
  private async loggedIn(): Promise<boolean> {
    return !this.refused && this.spotify !== null && (await this.spotify.auth.status()).connected;
  }
  /** Any call can be the one that finds out the login is dead, even a phone searching for a song. */
  private async noticeLogout<T>(work: () => Promise<T>): Promise<T> {
    try {
      const result = await work();
      if (this.refused) this.loginChanged(false);
      return result;
    } catch (e) {
      if (e instanceof ReconnectNeededError && !this.refused) this.loginChanged(true);
      throw e;
    }
  }
  private loginChanged(refused: boolean): void {
    this.refused = refused;
    this.onSoundChange();
  }

  async status(): Promise<HostMusicStatus> {
    const login = await this.spotify?.auth.status();
    return {
      mode: this.live ? "spotify" : "fake",
      hasClientId: this.spotify !== null,
      ownClientId: !this.options.own,
      connected: await this.loggedIn(),
      reconnectBy: login?.reconnectBy ?? null,
      output: this.output,
      redirectUri: this.redirectUri,
    };
  }

  /** For the health check, so it says nothing about the account. "renew_soon" leaves two weeks to log in again. */
  async health(): Promise<{ spotify: SpotifyHealth; daysLeft: number | null }> {
    if (!this.spotify) return { spotify: "practice", daysLeft: null };
    const { connected, reconnectBy, saved } = await this.spotify.auth.status();
    if (!connected || reconnectBy === null) return { spotify: "reconnect", daysLeft: null };
    const daysLeft = Math.max(0, Math.floor((reconnectBy - Date.now()) / DAY));
    return { spotify: !this.loginWorks || !saved ? "trouble" : daysLeft <= 14 ? "renew_soon" : "ok", daysLeft };
  }
  async loggedInSince(): Promise<number | null> {
    return (await this.spotify?.auth.status())?.authorizedAt ?? null;
  }
  /** Asking Spotify now and then finds a dead login before the party does. */
  async checkLogin(): Promise<void> {
    if (!this.ready) return;
    this.loginWorks = await this.token().then(() => true, (e) => {
      complain("Spotify login check failed", e);
      return false;
    });
    if (this.loginWorks && this.options.own) this.account ??= await this.noticeLogout(() => this.connection().accountId()).catch(() => null);
  }

  async setClientId(clientId: string): Promise<void> {
    await mkdir(this.options.dataDir, { recursive: true, mode: 0o700 });
    await writeFile(this.file("spotify.json"), JSON.stringify({ clientId }), { mode: 0o600 });
    await this.use(clientId);
    // A login belongs to the app it was made with.
    await this.disconnect();
  }

  /** Listens on the registered redirect address until the login comes back. Returns where to send the host's browser. */
  async startLogin(returnTo: string): Promise<string> {
    if (!this.spotify) throw new Error("Paste the Client ID first.");
    const { auth } = this.spotify;
    this.stopLogin();
    if (this.options.publicUrl) {
      const url = auth.authorizeUrl();
      this.logins.set(new URL(url).searchParams.get("state")!, new URL(returnTo).pathname);
      if (this.logins.size > 20) this.logins.delete(this.logins.keys().next().value!);
      return url;
    }
    const redirect = new URL(this.redirectUri);
    const server = createServer(async (req, res) => {
      const url = new URL(req.url ?? "/", redirect);
      if (url.pathname !== redirect.pathname) return void res.writeHead(404).end();
      const back = new URL(returnTo);
      try {
        await auth.handleCallback(url.searchParams);
        this.live = this.hasLogin = true;
        this.loginChanged(false);
      } catch (e) {
        complain("Spotify login failed", e);
        back.searchParams.set("spotify", "failed");
      }
      res.writeHead(302, { location: back.href, "cache-control": "no-store", "referrer-policy": "no-referrer", connection: "close" }).end();
      if (this.callback === server) this.stopLogin();
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(Number(redirect.port), redirect.hostname, resolve);
    });
    this.callback = server;
    return auth.authorizeUrl();
  }

  /** Once in a while. The server sleeps when nobody is connected, which can happen while somebody types their Spotify password. */
  mayTryAgain(): boolean {
    if (Date.now() - this.triedAgainAt < 60_000) return false;
    this.triedAgainAt = Date.now();
    return true;
  }
  /** Where a login on the internet goes back to. A path on this server, never somewhere else. */
  returnFor(query: URLSearchParams): string | null {
    return this.logins.get(query.get("state") ?? "") ?? null;
  }

  /** On the internet the login comes back through the game's own address. Only the host who started it can finish it. */
  async finishLogin(query: URLSearchParams): Promise<void> {
    const state = query.get("state") ?? "";
    if (!this.spotify || !this.logins.delete(state)) throw new LoginError("This login was not started by this host.");
    await this.spotify.auth.handleCallback(query);
    try {
      this.account = await this.spotify.accountId();
    } catch (e) {
      // Spotify logs in anybody, and only then refuses the accounts that aren't on the app's list.
      await this.disconnect();
      throw e instanceof SpotifyApiError && e.status === 403 ? new NotInvitedError("This Spotify account isn't on the app's list.") : e;
    }
    this.live = this.hasLogin = true;
    this.loginWorks = true;
    this.loginChanged(false);
  }

  /** The browser player needs a token. It lasts an hour at most and only goes to the host. */
  token(): Promise<string> {
    return this.noticeLogout(() => this.connection().auth.getAccessToken());
  }
  devices() {
    return this.noticeLogout(() => this.connection().listDevices());
  }
  setOutput(output: Speaker): void {
    this.connection().useDevice(output);
    this.output = output;
    this.onSoundChange();
  }
  get speaker() {
    return this.output;
  }
  /** After a restart. The device may be gone by now, which then shows up as "no sound". */
  restoreOutput(output: Speaker): void {
    if (this.live && this.spotify) this.setOutput(output);
  }
  async disconnect(): Promise<void> {
    this.live = this.options.own !== undefined;
    this.hasLogin = false;
    this.account = null;
    this.output = null;
    this.refused = false;
    this.spotify?.useDevice(null);
    await this.spotify?.auth.disconnect();
    this.onSoundChange();
  }
  close(): void {
    this.stopLogin();
  }

  private stopLogin(): void {
    this.callback?.close();
    this.callback = null;
  }
  private connection(): SpotifyMusic {
    if (!this.live || !this.spotify) throw new Error("Spotify isn't connected.");
    return this.spotify;
  }
  private file(name: string): string {
    return join(this.options.dataDir, name);
  }
  private async use(clientId: string): Promise<void> {
    const store = new EncryptedFileTokenStore({ path: this.file(this.options.own?.file ?? "login.json"), key: this.options.own?.key ?? (await tokenKey(this.options.dataDir)) });
    const net = this.options.fetch ? { fetch: this.options.fetch } : {};
    this.spotify = new SpotifyMusic({ ...net, findForMs: this.options.findForMs, auth: new SpotifyAuth({ ...net, clientId, redirectUri: this.redirectUri, store, scopes: BROWSER_PLAYER_SCOPES }) });
  }
}

/** Locks the saved logins. On a home computer it is made for you and kept next to the login, readable only by this user. */
export async function tokenKey(dataDir: string): Promise<Buffer> {
  if (process.env.SPOTIFY_TOKEN_KEY) return parseEncryptionKey(process.env.SPOTIFY_TOKEN_KEY);
  const path = join(dataDir, "key");
  try {
    return parseEncryptionKey(await readFile(path, "utf8"));
  } catch (e) {
    if (!missing(e)) throw e;
  }
  const key = randomBytes(32);
  await mkdir(dataDir, { recursive: true, mode: 0o700 });
  await writeFile(path, key.toString("base64"), { mode: 0o600, flag: "wx" });
  return key;
}
