import { createHash, randomBytes } from "node:crypto";
import { LoginError, RateLimitedError, ReconnectNeededError, SpotifyApiError, SpotifyError } from "./errors.ts";
import { retryAfterMs, send, type Fetch } from "./http.ts";
import type { StoredTokens, TokenStore } from "./token-store.ts";

/** Enough to list devices, start, pause and read the player. */
export const PLAYBACK_SCOPES = ["user-modify-playback-state", "user-read-playback-state"] as const;
/** Also lets a browser tab be the speaker (Web Playback SDK). */
export const BROWSER_PLAYER_SCOPES = [...PLAYBACK_SCOPES, "streaming", "user-read-email", "user-read-private"] as const;

const DAY = 86_400_000;
export const REFRESH_TOKEN_LIFETIME_MS = 180 * DAY;
const LOGIN_TTL_MS = 10 * 60_000;
const MAX_PENDING_LOGINS = 20;
const REFRESH_EARLY_MS = 5 * 60_000;

export interface SpotifyAuthOptions {
  clientId: string;
  redirectUri: string;
  store: TokenStore;
  scopes?: readonly string[];
  fetch?: Fetch;
  now?: () => number;
  timeoutMs?: number;
}

export interface ConnectionStatus {
  connected: boolean;
  authorizedAt: number | null;
  /** The login stops working at this time at the latest. Nag the host well before it. */
  reconnectBy: number | null;
  /** False when the newest tokens could not be written, so a restart would need a new login. */
  saved: boolean;
}

/** Authorization Code + PKCE for the one host account. There is no client secret. */
export class SpotifyAuth {
  private readonly options: SpotifyAuthOptions;
  private readonly fetcher: Fetch;
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly pending = new Map<string, { verifier: string; expiresAt: number }>();
  private tokens: StoredTokens | null | undefined;
  private unsaved = false;
  private refreshing: Promise<string> | null = null;
  /** Goes up on login and disconnect, so a refresh that was already running cannot overwrite the new state. */
  private generation = 0;
  /** Saves and clears run one at a time, so a slow save can't bring back a login that was just removed. */
  private storing: Promise<unknown> = Promise.resolve();

  constructor(options: SpotifyAuthOptions) {
    if (!options.clientId) throw new SpotifyError("A Spotify Client ID is required");
    this.options = options;
    this.fetcher = options.fetch ?? fetch;
    this.now = options.now ?? Date.now;
    this.timeoutMs = options.timeoutMs ?? 8000;
  }

  /** Where to send the host's browser. */
  authorizeUrl(scopes: readonly string[] = this.options.scopes ?? PLAYBACK_SCOPES): string {
    for (const [state, login] of this.pending) if (login.expiresAt <= this.now()) this.pending.delete(state);
    if (this.pending.size >= MAX_PENDING_LOGINS) this.pending.delete(this.pending.keys().next().value!);
    const state = randomBytes(24).toString("base64url");
    const verifier = randomBytes(64).toString("base64url");
    this.pending.set(state, { verifier, expiresAt: this.now() + LOGIN_TTL_MS });
    const url = new URL("https://accounts.spotify.com/authorize");
    url.search = new URLSearchParams({
      client_id: this.options.clientId,
      response_type: "code",
      redirect_uri: this.options.redirectUri,
      state,
      scope: scopes.join(" "),
      code_challenge_method: "S256",
      code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    }).toString();
    return url.toString();
  }

  /** Finishes the login from the query string Spotify sent to the redirect URI. Each state works once. */
  async handleCallback(query: URLSearchParams): Promise<void> {
    const state = query.get("state") ?? "";
    const login = this.pending.get(state);
    this.pending.delete(state);
    if (!login || login.expiresAt <= this.now()) throw new LoginError("This login was not started here or has expired. Start again.");
    if (query.has("error")) throw new LoginError(query.get("error") === "access_denied" ? "Spotify access was not granted" : "Spotify refused the login");
    const generation = this.generation;
    const code = query.get("code");
    if (!code) throw new LoginError("Spotify sent no login code");

    const reply = await this.tokenRequest({ grant_type: "authorization_code", code, redirect_uri: this.options.redirectUri, code_verifier: login.verifier });
    if (oauthError(reply.json) === "invalid_grant") throw new LoginError("The login code was refused. Start again.");
    const grant = readGrant(reply);
    if (!grant.refreshToken) throw new LoginError("Spotify sent no refresh token");
    if (generation !== this.generation) throw new LoginError("Something else happened to the login meanwhile. Start again.");
    await this.adopt({ ...grant, refreshToken: grant.refreshToken, expiresAt: this.now() + grant.lifetimeMs, authorizedAt: this.now() });
  }

  /** Takes over a finished login. */
  async adopt(tokens: StoredTokens): Promise<void> {
    const mine = ++this.generation;
    this.refreshing = null;
    await this.keep(toStored(tokens));
    if (mine !== this.generation) return;
    if (this.unsaved) await this.store(() => this.options.store.save(this.tokens!)); // A login that cannot be saved should fail loudly.
    this.unsaved = false;
  }

  /**
   * A working access token, refreshed when needed. Callers share one refresh.
   * Pass the token Spotify just answered 401 to as `rejected` to force a new one.
   */
  async getAccessToken(rejected?: string): Promise<string> {
    const tokens = await this.current();
    if (!tokens) throw new ReconnectNeededError("not_connected");
    if (this.unsaved && !this.refreshing) await this.keep(tokens);
    const left = tokens.expiresAt - this.now();
    if (tokens.accessToken !== rejected && left > REFRESH_EARLY_MS) return tokens.accessToken;

    if (!this.refreshing) {
      const run: Promise<string> = this.refresh(tokens).finally(() => {
        if (this.refreshing === run) this.refreshing = null;
      });
      this.refreshing = run;
    }
    try {
      return await this.refreshing;
    } catch (error) {
      // Refreshing early is a courtesy: a hiccup must not stop the music while the old token still works.
      if (!(error instanceof ReconnectNeededError) && tokens.accessToken !== rejected && tokens.expiresAt > this.now()) return tokens.accessToken;
      throw error;
    }
  }

  async status(): Promise<ConnectionStatus> {
    const tokens = await this.current();
    return {
      connected: tokens !== null,
      authorizedAt: tokens?.authorizedAt ?? null,
      reconnectBy: tokens ? tokens.authorizedAt + REFRESH_TOKEN_LIFETIME_MS : null,
      saved: !this.unsaved,
    };
  }

  /** Forgets the login on this server. The host can also remove the app at spotify.com/account/apps. */
  async disconnect(): Promise<void> {
    this.generation++;
    this.refreshing = null;
    this.tokens = null;
    this.unsaved = false;
    await this.store(() => this.options.store.clear());
  }
  private store(run: () => Promise<void>): Promise<void> {
    const done = this.storing.then(run);
    this.storing = done.catch(() => {});
    return done;
  }

  private async current(): Promise<StoredTokens | null> {
    if (this.tokens === undefined) {
      const loaded = await this.options.store.load();
      if (this.tokens === undefined) this.tokens = loaded;
    }
    return this.tokens;
  }

  private async refresh(old: StoredTokens): Promise<string> {
    const generation = this.generation;
    const reply = await this.tokenRequest({ grant_type: "refresh_token", refresh_token: old.refreshToken });
    if (generation !== this.generation) return this.getAccessToken();
    if (oauthError(reply.json) === "invalid_grant") {
      await this.disconnect();
      throw new ReconnectNeededError("invalid_grant");
    }
    const grant = readGrant(reply);
    await this.keep(toStored({
      ...grant,
      refreshToken: grant.refreshToken ?? old.refreshToken,
      scope: grant.scope || old.scope,
      expiresAt: this.now() + grant.lifetimeMs,
      authorizedAt: old.authorizedAt,
    }));
    return grant.accessToken;
  }

  /** Memory first: once Spotify rotates a token the old one is dead, so a full disk must not lose the new one. */
  private async keep(tokens: StoredTokens): Promise<void> {
    this.tokens = tokens;
    try {
      await this.store(() => this.options.store.save(tokens));
      this.unsaved = false;
    } catch {
      this.unsaved = true; // Shown by status(); the next getAccessToken() tries again.
    }
  }

  private tokenRequest(form: Record<string, string>) {
    return send(this.fetcher, "https://accounts.spotify.com/api/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ ...form, client_id: this.options.clientId }).toString(),
    }, this.timeoutMs);
  }
}

function oauthError(json: unknown): string | null {
  const error = (json as { error?: unknown } | null)?.error;
  return typeof error === "string" ? error : null;
}

function readGrant(reply: { status: number; headers: Headers; json: unknown }) {
  if (reply.status === 429) throw new RateLimitedError(retryAfterMs(reply.headers), false);
  const body = reply.json as { access_token?: unknown; refresh_token?: unknown; expires_in?: unknown; scope?: unknown } | null;
  if (reply.status !== 200) throw new SpotifyApiError(reply.status, oauthError(reply.json), "token request failed");
  if (typeof body?.access_token !== "string" || typeof body.expires_in !== "number") throw new SpotifyApiError(200, null, "token reply was not understood");
  return {
    accessToken: body.access_token,
    refreshToken: typeof body.refresh_token === "string" && body.refresh_token ? body.refresh_token : null,
    lifetimeMs: body.expires_in * 1000,
    scope: typeof body.scope === "string" ? body.scope : "",
  };
}

const toStored = ({ accessToken, refreshToken, expiresAt, authorizedAt, scope }: StoredTokens): StoredTokens => ({
  accessToken, refreshToken, expiresAt, authorizedAt, scope,
});
