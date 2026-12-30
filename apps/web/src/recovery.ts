import type { HostMusicStatus, RoomView } from "@tracklash/protocol";

const DAY = 86_400_000;
const WARN_DAYS = 14;

/** Opens in its own tab, so the TV page keeps the game and its speaker. */
export const LOGIN = "/api/host/spotify/login";
export const LOGIN_TAB = `${LOGIN}?tab=1`;

export const soundPaused = (view: RoomView) => view.paused === "speaker" || view.paused === "login" || view.paused === "network";

/** What to tell the host about a login that ends soon, or null while there is time. */
export function loginWarning(status: HostMusicStatus | null, now: number): string | null {
  if (!status || status.mode !== "spotify" || !status.connected || status.reconnectBy === null) return null;
  if (status.reconnectBy - now > WARN_DAYS * DAY) return null;
  const date = new Date(status.reconnectBy).toLocaleDateString("en-US", { month: "long", day: "numeric" });
  return status.reconnectBy <= now ? `Your Spotify login ran out on ${date}.` : `Your Spotify login runs out on ${date}.`;
}

/** One line on every phone while the show is on hold. */
export function pausedText(view: RoomView): string {
  if (view.soundBack) return "We're back! Here we go.";
  switch (view.paused) {
    case "speaker": return "The speaker went away. The game goes on by itself when it's back.";
    case "login": return "Spotify logged out. The host can connect it again on the TV page, and the game goes on by itself.";
    case "network": return "Spotify isn't answering. The game goes on by itself when it does.";
    case "music": return "The music stopped working. Check the sound on the TV.";
    case "restart": return "The game had a hiccup. Nothing is lost.";
    default: return "Paused";
  }
}
