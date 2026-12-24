import { TrackLinkError } from "./errors.ts";
import type { Fetch } from "./http.ts";

export interface TrackRef {
  id: string;
  uri: string;
}

const SHORT_HOSTS = new Set(["spotify.link", "spotify.app.link"]);
const MAX_REDIRECTS = 5;
const MAX_PAGE_BYTES = 512 * 1024;
const TRACK_PATH = /^\/(?:intl-[a-z]{2,3}(?:-[a-z]{2,4})?\/)?(?:embed\/)?track\/([A-Za-z0-9]{22})\/?$/i;

const ref = (id: string): TrackRef => ({ id, uri: `spotify:track:${id}` });
const wrongKind = () => new TrackLinkError("not_a_track", "That link is not a song. Share a single song from Spotify.");

/**
 * Turns what a player pasted into a track. Only spotify.link short links touch the network, and only
 * allowlisted hosts are ever requested: open.spotify.com is where we stop reading, not something we fetch.
 */
export async function parseTrackLink(input: string, options: { fetch?: Fetch; timeoutMs?: number } = {}): Promise<TrackRef> {
  const text = input.trim();
  if (/^spotify:/i.test(text)) {
    const id = /^spotify:track:([A-Za-z0-9]{22})$/i.exec(text)?.[1];
    if (!id) throw wrongKind();
    return ref(id);
  }
  const url = toUrl(text);
  if (!SHORT_HOSTS.has(url.hostname)) return fromTrackUrl(url);
  return resolveShortLink(url, options.fetch ?? fetch, AbortSignal.timeout(options.timeoutMs ?? 8000));
}

function toUrl(text: string, base?: URL): URL {
  let url: URL;
  try {
    url = new URL(text, base);
  } catch {
    throw new TrackLinkError("not_a_link", "That is not a Spotify link");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new TrackLinkError("not_a_link", "That is not a Spotify link");
  if (url.username || url.password || url.port) throw new TrackLinkError("unsupported_host", "That is not a Spotify link");
  return url;
}

function fromTrackUrl(url: URL): TrackRef {
  if (url.hostname !== "open.spotify.com") throw new TrackLinkError("unsupported_host", "Only Spotify links work here");
  const id = TRACK_PATH.exec(url.pathname)?.[1];
  if (!id) throw wrongKind();
  return ref(id);
}

async function resolveShortLink(start: URL, fetcher: Fetch, signal: AbortSignal): Promise<TrackRef> {
  const unresolved = () =>
    new TrackLinkError("unresolved", "That short link could not be opened. Paste the full open.spotify.com link or search instead.");
  let url = start;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!SHORT_HOSTS.has(url.hostname)) return fromTrackUrl(url);
    url.protocol = "https:";
    let response: Response;
    let page = "";
    try {
      response = await fetcher(url.toString(), { redirect: "manual", signal, headers: { accept: "text/html" } });
      if (response.status === 200) page = await readCapped(response);
      else await response.body?.cancel();
    } catch {
      throw unresolved();
    }
    const location = response.headers.get("location");
    if (response.status >= 300 && response.status < 400 && location) {
      url = toUrl(location, url);
      continue;
    }
    // Forum reports say these pages often redirect with script instead of a Location header.
    const ids = trackIdsIn(page);
    if (ids.size === 1) return ref([...ids][0]!);
    throw unresolved();
  }
  throw unresolved();
}

/** Track ids linked from the page. More than one means we would be guessing, so the caller gives up. */
function trackIdsIn(page: string): Set<string> {
  const text = page.replace(/\\u002f/gi, "/").replaceAll("\\/", "/");
  const ids = new Set<string>();
  for (const match of text.matchAll(/https:\/\/open\.spotify\.com(\/[^\s"'<>?#\\&]*)/gi)) {
    const id = TRACK_PATH.exec(match[1]!)?.[1];
    if (id) ids.add(id);
  }
  return ids;
}

async function readCapped(response: Response): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) return "";
  const decoder = new TextDecoder();
  let text = "";
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return text + decoder.decode();
    size += value.byteLength;
    text += decoder.decode(value, { stream: true });
    if (size >= MAX_PAGE_BYTES) {
      await reader.cancel();
      return text;
    }
  }
}
