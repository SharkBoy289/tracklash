import type { RoomView } from "@tracklash/protocol";
import { useEffect, useState } from "react";
import { startTheme, startTune, tuneFor } from "./tunes.ts";

export interface GameConfig {
  publicUrl: string | null;
  lanAddress: string | null;
  demo: boolean;
}
let asked: Promise<GameConfig> | null = null;
export const gameConfig = () => (asked ??= fetch("/api/config").then((r) => r.json() as Promise<GameConfig>).catch((e) => {
  asked = null;
  throw e;
}));

export function useDemo(): boolean {
  const [demo, setDemo] = useState(false);
  useEffect(() => {
    gameConfig().then((c) => setDemo(c.demo), () => {});
  }, []);
  return demo;
}

/** The lobby theme, and in the demo also the made-up songs. With real Spotify, only Spotify plays songs. */
export function useTunes(view: RoomView | null, on: boolean) {
  const demo = useDemo();
  const lobby = view?.phase === "lobby";
  useEffect(() => (on && lobby ? startTheme() : undefined), [on, lobby]);
  const song = demo && view?.playing?.stage === "clip" && !view.paused ? `${view.playing.title} ${view.playing.artist}` : null;
  // Not tied to the effects switch: without its songs the demo makes no sense.
  useEffect(() => (song ? startTune(tuneFor(song)) : undefined), [song]);
}
