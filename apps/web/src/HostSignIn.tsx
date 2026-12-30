import type { HostAccessStatus } from "@tracklash/protocol";
import { useEffect, useState } from "react";
import { getFlag, setFlag } from "./flag.ts";
import { Logo } from "./Logo.tsx";
import { LOGIN } from "./recovery.ts";

const OPEN_KEY = "tracklash:open-room";
/** True once, right after connecting Spotify: whoever did that came to open a room. */
export function justConnected() {
  const yes = getFlag(() => sessionStorage, OPEN_KEY) !== null;
  setFlag(() => sessionStorage, OPEN_KEY, null);
  return yes;
}

/** True when the game is on the internet and this browser hasn't connected a Spotify account yet. */
export function useMustConnect(): boolean {
  const [status, setStatus] = useState<HostAccessStatus | null>(null);
  useEffect(() => {
    fetch("/api/host/session", { cache: "no-store" }).then(async (reply) => reply.ok && setStatus(await reply.json()), () => {});
  }, []);
  return status !== null && status.needed && !status.connected;
}

const PROBLEMS: Record<string, string> = {
  failed: "Spotify didn't connect. Try again.",
  other_account: "A game is still running with another Spotify account. End it first, or connect that one.",
  not_invited: "That Spotify account isn't on this game's guest list. Ask the friend who runs it to add you, then try again.",
};

export function HostSignIn() {
  const problem = PROBLEMS[new URLSearchParams(location.search).get("spotify") ?? ""];
  return (
    <main className="tv center">
      <Logo />
      <div className="sign-in">
        <p className="big">Host with your own Spotify</p>
        <p>The songs play from your Premium account, in your room only. Your friends need nothing but their phones.</p>
        <a className="cta" href={LOGIN} onClick={() => setFlag(() => sessionStorage, OPEN_KEY, "1")}>Connect Spotify</a>
        {problem && <p role="alert" className="error">{problem}</p>}
      </div>
      <p>Here to play? <a href="/">Join with the code on the host's TV</a></p>
    </main>
  );
}
