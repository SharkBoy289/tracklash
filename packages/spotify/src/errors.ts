/** Every error this package throws on purpose. Messages never contain tokens, codes or verifiers. */
export class SpotifyError extends Error {
  override name = "SpotifyError";
}

/** The host has to log in again. Retrying cannot help. */
export class ReconnectNeededError extends SpotifyError {
  override name = "ReconnectNeededError";
  readonly reason: "not_connected" | "invalid_grant" | "rejected";
  constructor(reason: ReconnectNeededError["reason"]) {
    super(`Spotify needs to be reconnected (${reason})`);
    this.reason = reason;
  }
}

/** The login round trip failed: the user said no, or the callback did not match a login we started. */
export class LoginError extends SpotifyError {
  override name = "LoginError";
}

export class TokenStoreError extends SpotifyError {
  override name = "TokenStoreError";
}

/** No answer: network failure or timeout. */
export class SpotifyUnavailableError extends SpotifyError {
  override name = "SpotifyUnavailableError";
}

export class SpotifyApiError extends SpotifyError {
  override name = "SpotifyApiError";
  readonly status: number;
  readonly reason: string | null;
  constructor(status: number, reason: string | null, message: string) {
    super(`Spotify answered ${status}${reason ? ` ${reason}` : ""}: ${message}`);
    this.status = status;
    this.reason = reason;
  }
}

export class RateLimitedError extends SpotifyError {
  override name = "RateLimitedError";
  readonly retryAfterMs: number;
  /** True for the pooled account quota, which Spotify says must not be retried automatically. */
  readonly quotaExceeded: boolean;
  constructor(retryAfterMs: number, quotaExceeded: boolean) {
    super(`Spotify ${quotaExceeded ? "quota used up" : "rate limit hit"}; try again in ${Math.ceil(retryAfterMs / 1000)} s`);
    this.retryAfterMs = retryAfterMs;
    this.quotaExceeded = quotaExceeded;
  }
}

/** Nothing to play on: no device is selected, or the selected one has gone. */
export class NoDeviceError extends SpotifyError {
  override name = "NoDeviceError";
}

/** Spotify accepted the command, but the player state never showed it. */
export class PlaybackNotConfirmedError extends SpotifyError {
  override name = "PlaybackNotConfirmedError";
}

export class TrackLinkError extends SpotifyError {
  override name = "TrackLinkError";
  readonly reason: "not_a_link" | "unsupported_host" | "not_a_track" | "unresolved";
  constructor(reason: TrackLinkError["reason"], message: string) {
    super(message);
    this.reason = reason;
  }
}
