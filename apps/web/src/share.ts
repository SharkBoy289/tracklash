import { findLink } from "@tracklash/protocol/links";

const KEY = "tracklash:shared";
/** Long enough for a game night, short enough that last week's song doesn't turn up. */
const KEEP_MS = 3 * 3_600_000;

/** What Android's share sheet passed along. Apps disagree about which field holds the link, so look in all of them. */
export function linkFromShare(search: string): string | null {
  const given = new URLSearchParams(search);
  return findLink(["url", "text", "title"].map((name) => given.get(name) ?? "").join("\n"));
}

/** Runs once when the page opens. The link waits in storage, because the phone may still have to join or wait for its turn. */
export function catchShare(now = Date.now()): void {
  if (!/^\/share\/?$/.test(location.pathname)) return;
  const link = linkFromShare(location.search);
  try {
    // Without a link the page can still say what went wrong.
    localStorage.setItem(KEY, JSON.stringify({ link, at: now }));
  } catch {
    // Private browsing can refuse storage. Pasting the link still works.
  }
  // A reload must not share the same song again.
  history.replaceState(null, "", "/");
}

function read(now: number): { link: string | null } | null {
  try {
    const value = JSON.parse(localStorage.getItem(KEY) ?? "null");
    return value && now - value.at < KEEP_MS && (value.link === null || typeof value.link === "string") ? value : null;
  } catch {
    return null;
  }
}

export const sharedLink = (now = Date.now()): string | null => read(now)?.link ?? null;
/** True when the last thing shared had no link in it. */
export const sharedNothing = (now = Date.now()): boolean => read(now)?.link === null;

export function forgetShare(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing was stored then either.
  }
}
