import type { SpotifyAuth } from "./auth.ts";
import { RateLimitedError, ReconnectNeededError, SpotifyApiError, SpotifyUnavailableError } from "./errors.ts";
import { retryAfterMs, send, type Fetch, type Reply } from "./http.ts";

const MAX_RATE_RETRIES = 3;

export interface ApiOptions {
  auth: SpotifyAuth;
  fetch: Fetch;
  now: () => number;
  sleep: (ms: number) => Promise<void>;
  timeoutMs: number;
  /** Longest Retry-After we sit out. Anything longer fails at once so the game can react. */
  maxRetryWaitMs: number;
}

/** Web API calls with auth, deadlines and Spotify's two kinds of 429. Every call made here is safe to repeat. */
export class SpotifyApi {
  private readonly options: ApiOptions;
  /** "*" is the app-wide rate limit; the other keys are quota blocks for one area such as "search". */
  private readonly blocked = new Map<string, { until: number; quota: boolean }>();

  constructor(options: ApiOptions) {
    this.options = options;
  }

  async call(method: "GET" | "PUT", path: string, extra: { query?: Record<string, string>; body?: unknown } = {}): Promise<unknown> {
    const { auth, now, sleep, maxRetryWaitMs } = this.options;
    const area = path.split("/")[1]!;
    const url = new URL(`https://api.spotify.com/v1${path}`);
    url.search = new URLSearchParams(extra.query).toString();

    let token = await auth.getAccessToken();
    let refreshed = false;
    let hiccups = 0;
    let rateRetries = 0;
    for (;;) {
      for (const key of [area, "*"]) {
        const block = this.blocked.get(key);
        const left = (block?.until ?? 0) - now();
        if (left <= 0) continue;
        if (block!.quota || left > maxRetryWaitMs) throw new RateLimitedError(left, block!.quota);
        await sleep(left);
      }

      let reply: Reply;
      try {
        reply = await send(this.options.fetch, url.toString(), {
          method,
          headers: { authorization: `Bearer ${token}`, ...(extra.body === undefined ? {} : { "content-type": "application/json" }) },
          ...(extra.body === undefined ? {} : { body: JSON.stringify(extra.body) }),
        }, this.options.timeoutMs);
      } catch (error) {
        if (!(error instanceof SpotifyUnavailableError) || hiccups++ >= 1) throw error;
        // Wi-Fi that just dropped needs a moment, or the second try fails like the first.
        await sleep(1000);
        continue;
      }

      if (reply.status >= 200 && reply.status < 300) return reply.json;
      if (reply.status === 401) {
        if (refreshed) throw new ReconnectNeededError("rejected");
        refreshed = true;
        token = await auth.getAccessToken(token);
        continue;
      }
      const error = (reply.json as { error?: { message?: unknown; reason?: unknown } } | null)?.error;
      const reason = typeof error?.reason === "string" ? error.reason : null;
      if (reply.status === 429) {
        const quota = reason === "QUOTA_EXCEEDED";
        const delay = retryAfterMs(reply.headers);
        this.blocked.set(quota ? area : "*", { until: now() + delay, quota });
        if (quota || delay > maxRetryWaitMs || rateRetries++ >= MAX_RATE_RETRIES) throw new RateLimitedError(delay, quota);
        continue;
      }
      if (reply.status >= 500 && hiccups++ < 1) {
        await sleep(300);
        continue;
      }
      throw new SpotifyApiError(reply.status, reason, typeof error?.message === "string" ? error.message : "no details");
    }
  }
}
