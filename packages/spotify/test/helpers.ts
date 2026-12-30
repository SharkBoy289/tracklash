import { MemoryTokenStore, SpotifyAuth, SpotifyMusic, type StoredTokens, type WrongPlace } from "../src/index.ts";

export const ID = "11dFghVXANMlKmJXsNCbNl";
export const URI = `spotify:track:${ID}`;
export const OTHER = "spotify:track:4uLU6hMCjMI75M1A2tKUQC";
export const START = 1_800_000_000_000;

export interface Call {
  method: string;
  url: URL;
  headers: Headers;
  body: string;
}
type Handler = (call: Call) => Response | Promise<Response>;

/** Stands in for the network. Anything a test did not expect fails that test. */
export function fakeFetch(handler: Handler) {
  const calls: Call[] = [];
  const fetcher = (async (input: string, init: RequestInit = {}) => {
    const call = { method: init.method ?? "GET", url: new URL(input), headers: new Headers(init.headers), body: String(init.body ?? "") };
    calls.push(call);
    return handler(call);
  }) as typeof fetch;
  return { fetcher, calls };
}

export const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
export const empty = (status = 204) => new Response(null, { status });
export const apiError = (status: number, reason?: string, headers: Record<string, string> = {}) =>
  json({ error: { status, message: "nope", ...(reason ? { reason } : {}) } }, status, headers);

export const tokens = (over: Partial<StoredTokens> = {}): StoredTokens => ({
  accessToken: "access-1", refreshToken: "refresh-1", expiresAt: START + 3_600_000, authorizedAt: START, scope: "a b", ...over,
});

export async function setup(handler: Handler, stored: StoredTokens | null = tokens()) {
  const clock = { now: START, slept: [] as number[] };
  const store = new MemoryTokenStore();
  if (stored) await store.save(stored);
  const { fetcher, calls } = fakeFetch(handler);
  const now = () => clock.now;
  const sleep = async (ms: number) => {
    clock.slept.push(ms);
    clock.now += ms;
  };
  const auth = new SpotifyAuth({ clientId: "client", redirectUri: "http://127.0.0.1:8888/callback", store, fetch: fetcher, now });
  const wrong: WrongPlace[] = [];
  const music = new SpotifyMusic({ auth, fetch: fetcher, now, sleep, onWrongPlace: (report) => wrong.push(report) });
  return { auth, music, wrong, store, calls, clock };
}
