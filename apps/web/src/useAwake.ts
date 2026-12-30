import { useEffect } from "react";

/**
 * Keeps this screen on. Nobody touches the TV's computer during a game, so its screen would go dark.
 * Browsers only allow it on HTTPS or on the computer running the game, so phones on home Wi-Fi quietly do without.
 */
export function useAwake(active = true) {
  useEffect(() => {
    if (!active || !navigator.wakeLock) return;
    let lock: WakeLockSentinel | null = null;
    let stopped = false;
    // The browser lets go whenever the page is hidden, so ask again when it is back.
    const acquire = async () => {
      if (document.visibilityState !== "visible") return;
      const next = await navigator.wakeLock.request("screen").catch(() => null);
      if (stopped) void next?.release();
      else lock = next;
    };
    void acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release();
    };
  }, [active]);
}
