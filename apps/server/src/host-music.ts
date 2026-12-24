import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { join } from "node:path";
import type { MusicProvider, Track } from "@tracklash/core";
import { BROWSER_PLAYER_SCOPES, EncryptedFileTokenStore, LoginError, parseEncryptionKey, SpotifyAuth, SpotifyMusic } from "@tracklash/spotify";
import type { HostMusicStatus, SpotifyHealth } from "@tracklash/protocol";
import { findLink, LinkProblem, linkProblem } from "./links.ts";
import { FakeSpotify } from "./fake-spotify.ts";
import { complain } from "./log.ts";

export interface HostMusicOptions {
  /** Private folder for the Client ID and the encrypted login. */
  dataDir: string;
  /** Must match the redirect URI registered in the host's Spotify app, port included. */
  redirectUri?: string;
  /** Set when the game is on the internet. Spotify then sends the host back to this address. */
  publicUrl?: string | null;
  /** Tests replace this so nothing ever reaches the real Spotify. */
  fetch?: typeof fetch;
}

const DAY = 86_400_000;
const CHECK_LOGIN_MS = 60 * 60_000;
const missing = (e: unknown) => (e as NodeJS.ErrnoException).code === "ENOENT";

/**
 * The host's music: made-up songs until Spotify is connected, then Spotify for good.
 * A login that expires mid-game shows up as an error. It never silently turns into fake songs.
 */
export class HostMusic implements MusicProvider {
  private fake = new FakeSpotify();
  private spotify: SpotifyMusic | null = null;
  private live = false;
  private output: { id: string; name: string } | null = null;
  private callback: Server | null = null;
  /** Which signed-in host started each login on the internet. */
  private logins = new Map<string, string>();
  /** False after Spotify turned down or didn't answer the last check. */
  private loginWorks = true;
  private loginCheck: NodeJS.Timeout | null = null;
  readonly redirectUri: string;

  private constructor(private options: HostMusicOptions) {
    this.redirectUri = options.publicUrl ? `${options.publicUrl}/api/host/spotify/callback` : (options.redirectUri ?? "http://127.0.0.1:8888/callback");
  }

  static async open(options: HostMusicOptions): Promise<HostMusic> {
    const host = new HostMusic(options);
    try {
      const saved = JSON.parse(await readFile(host.file("spotify.json"), "utf8")) as { clientId: string };
      await host.use(saved.clientId);
      host.live = (await host.spotify!.auth.status()).connected;
    } catch (e) {
      if (!missing(e)) complain("The saved Spotify login can't be used. Connect again from the TV page", e);
    }
    return host;
  }

  get name(): string {
    return this.active.name;
  }
  private get active(): MusicProvider {
    return this.live && this.spotify ? this.spotify : this.fake;
  }

  /** A pasted Spotify link finds exactly that song. */
  async search(query: string): Promise<Track[]> {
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
    return this.active.getTrack(uri);
  }
  play(uri: string, positionMs: number): Promise<void> {
    return this.active.play(uri, positionMs);
  }
  pause(): Promise<void> {
    return this.active.pause();
  }

  async status(): Promise<HostMusicStatus> {
    const login = await this.spotify?.auth.status();
    return {
      mode: this.live ? "spotify" : "fake",
      hasClientId: this.spotify !== null,
      connected: login?.connected ?? false,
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
  /** A login can die quietly between game nights. Asking Spotify now and then finds out before the party does. */
  watchLogin(): void {
    void this.checkLogin();
    this.loginCheck = setInterval(() => void this.checkLogin(), CHECK_LOGIN_MS).unref();
  }
  async checkLogin(): Promise<void> {
    if (!this.live || !this.spotify) return;
    this.loginWorks = await this.spotify.auth.getAccessToken().then(() => true, (e) => {
      complain("Spotify login check failed", e);
      return false;
    });
  }

  async setClientId(clientId: string): Promise<void> {
    await mkdir(this.options.dataDir, { recursive: true, mode: 0o700 });
    await writeFile(this.file("spotify.json"), JSON.stringify({ clientId }), { mode: 0o600 });
    await this.use(clientId);
    // A login belongs to the app it was made with.
    await this.disconnect();
  }

  /** Listens on the registered redirect address until the login comes back. Returns where to send the host's browser. */
  async startLogin(returnTo: string, session: string | null = null): Promise<string> {
    if (!this.spotify) throw new Error("Paste the Client ID first.");
    const { auth } = this.spotify;
    this.stopLogin();
    if (this.options.publicUrl) {
      if (!session) throw new Error("Sign in as the host first.");
      const url = auth.authorizeUrl();
      this.logins.set(new URL(url).searchParams.get("state")!, session);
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
        this.live = true;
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

  /** On the internet the login comes back through the game's own address. Only the host who started it can finish it. */
  async finishLogin(query: URLSearchParams, session: string | null): Promise<void> {
    const state = query.get("state") ?? "";
    const startedBy = this.logins.get(state);
    if (!this.spotify || !session || startedBy !== session) throw new LoginError("This login was not started by this host.");
    this.logins.delete(state);
    await this.spotify.auth.handleCallback(query);
    this.live = true;
    this.loginWorks = true;
  }

  /** The browser player needs a token. It lasts an hour at most and only goes to the host. */
  token(): Promise<string> {
    return this.connection().auth.getAccessToken();
  }
  devices() {
    return this.connection().listDevices();
  }
  setOutput(output: { id: string; name: string }): void {
    this.connection().useDevice(output);
    this.output = output;
  }
  get speaker() {
    return this.output;
  }
  /** After a restart. The device may be gone by now, which then shows up as "no sound". */
  restoreOutput(output: { id: string; name: string }): void {
    if (this.live && this.spotify) this.setOutput(output);
  }
  async disconnect(): Promise<void> {
    this.live = false;
    this.output = null;
    this.spotify?.useDevice(null);
    await this.spotify?.auth.disconnect();
  }
  close(): void {
    if (this.loginCheck) clearInterval(this.loginCheck);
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
    const store = new EncryptedFileTokenStore({ path: this.file("login.json"), key: await this.key() });
    const net = this.options.fetch ? { fetch: this.options.fetch } : {};
    this.spotify = new SpotifyMusic({ ...net, auth: new SpotifyAuth({ ...net, clientId, redirectUri: this.redirectUri, store, scopes: BROWSER_PLAYER_SCOPES }) });
  }
  /** On a home computer the key is made for you and kept next to the login, readable only by this user. */
  private async key(): Promise<Buffer> {
    if (process.env.SPOTIFY_TOKEN_KEY) return parseEncryptionKey(process.env.SPOTIFY_TOKEN_KEY);
    try {
      return parseEncryptionKey(await readFile(this.file("key"), "utf8"));
    } catch (e) {
      if (!missing(e)) throw e;
    }
    const key = randomBytes(32);
    await mkdir(this.options.dataDir, { recursive: true, mode: 0o700 });
    await writeFile(this.file("key"), key.toString("base64"), { mode: 0o600, flag: "wx" });
    return key;
  }
}
