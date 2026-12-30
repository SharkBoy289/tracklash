import type { Session } from "@tracklash/protocol";

/** localStorage, not sessionStorage: a phone that killed the tab must still find its seat. */
export function loadSession(key: string): Session | null {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? "null");
    return typeof value?.code === "string" && typeof value?.token === "string" ? value : null;
  } catch {
    return null;
  }
}

export function saveSession(key: string, session: Session | null): void {
  try {
    if (session) localStorage.setItem(key, JSON.stringify(session));
    else localStorage.removeItem(key);
  } catch {
    // Private browsing can refuse storage. The game still works; only rejoining is lost.
  }
}
