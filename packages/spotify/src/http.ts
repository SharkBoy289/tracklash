import { SpotifyUnavailableError } from "./errors.ts";

export type Fetch = typeof fetch;

export interface Reply {
  status: number;
  headers: Headers;
  json: unknown;
}

/** One request with a deadline that also covers reading the body. */
export async function send(fetcher: Fetch, url: string, init: RequestInit, timeoutMs: number): Promise<Reply> {
  let text: string;
  let response: Response;
  try {
    response = await fetcher(url, { ...init, redirect: "error", signal: AbortSignal.timeout(timeoutMs) });
    text = await response.text();
  } catch (error) {
    throw new SpotifyUnavailableError(`No answer from ${new URL(url).host}`, { cause: error });
  }
  let json: unknown = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    // Some player endpoints and proxies answer with plain text. The status still tells us what we need.
  }
  return { status: response.status, headers: response.headers, json };
}

/** Retry-After in ms. Spotify sends whole seconds; its own example falls back to one second. */
export function retryAfterMs(headers: Headers): number {
  const value = headers.get("retry-after");
  const seconds = value === null || value.trim() === "" ? NaN : Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : 1000;
}

export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
