import type { RoomView } from "@tracklash/protocol";
import { getFlag, setFlag } from "./flag.ts";
import { useEffect, useState } from "react";
import { wakeSounds } from "./sounds.ts";
import { startTheme, startTune, tuneFor } from "./tunes.ts";

export interface GameConfig {
  publicUrl: string | null;
  lanAddress: string | null;
  demo: boolean;
  lyrics: boolean;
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

/** Never in the demo. */
export function useLyrics(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    gameConfig().then((c) => setOn(c.lyrics), () => {});
  }, []);
  return on;
}

const KEY = "tracklash:lobby-music";

/** The lobby theme, and in the demo also the made-up songs. With real Spotify, only Spotify plays songs. */
export function useTunes(view: RoomView | null) {
  const [on, setOn] = useState(() => getFlag(() => localStorage, KEY) !== "off");
  const demo = useDemo();
  const lobby = view?.phase === "lobby";
  useEffect(() => (on && lobby ? startTheme() : undefined), [on, lobby]);
  const song = demo && view?.playing?.stage === "clip" && !view.paused ? `${view.playing.title} ${view.playing.artist}` : null;
  // Not tied to the switch: without its songs the demo makes no sense.
  useEffect(() => (song ? startTune(tuneFor(song)) : undefined), [song]);
  return {
    on,
    toggle: () => {
      setFlag(() => localStorage, KEY, on ? "off" : "on");
      setOn(!on);
      wakeSounds();
    },
  };
}
