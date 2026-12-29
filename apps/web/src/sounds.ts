import type { RoomView } from "@tracklash/protocol";
import { useCallback, useEffect, useRef, useState } from "react";
import { CHAMPION_AT, chips, soundFor, type Sound } from "./show.ts";

/** Pausing Spotify takes a moment to reach the speaker. Stay quiet until the song is surely over (policy III.7). */
const TAIL_MS = 3_000;
const KEY = "tracklash:effects";
const NOTE = { C4: 262, E4: 330, G4: 392, C5: 523, E5: 659, G5: 784, C6: 1047 };

let context: AudioContext | null = null;
let quietUntil = 0;

/** Something else is about to use the speakers for a while. */
export function hush(ms: number) {
  quietUntil = Math.max(quietUntil, performance.now() + ms);
}
export const isHushed = () => performance.now() < quietUntil;
/** Null until the browser allows sound. */
export const audio = () => (context?.state === "running" ? context : null);
/** Browsers only allow sound after a click, so call this from one. */
export function wakeSounds() {
  context ??= new AudioContext();
  void context.resume();
}

function note(freq: number, at: number, length: number, volume = 0.12, type: OscillatorType = "triangle") {
  const osc = new OscillatorNode(context!, { type, frequency: freq });
  const gain = new GainNode(context!, { gain: 0 });
  const start = context!.currentTime + at;
  gain.gain.setValueAtTime(0, start);
  gain.gain.linearRampToValueAtTime(volume, start + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + length);
  osc.connect(gain).connect(context!.destination);
  osc.start(start);
  osc.stop(start + length);
}

/** Seconds into the reveal when the points land. The page's animation uses the same number. */
export const pointsAt = (votes: number) => 0.3 + votes * 0.15 + 0.2;

export const nameAt = (votes: number) => pointsAt(votes) + 0.35;
export const OPENER_NAMES_AT = 1.3;
export const takeoverAt = (votes: number) => pointsAt(votes) + 0.9;

const LADDER = [0, 2, 4, 7, 9, 12, 14, 16];
const thump = (at: number) => note(131, at, 0.18, 0.2, "sine");

/** `n` is the number of votes on the card, of players done, or of seconds left. */
const effects: Record<Sound | "tick" | "poke", (n: number) => void> = {
  join: () => [NOTE.E4, NOTE.C5].forEach((f, i) => note(f, i * 0.08, 0.2)),
  lock: (done) => note(NOTE.C5 * 2 ** (LADDER[Math.max(0, done - 1) % 8]! / 12), 0, 0.2, 0.1),
  allin: () => [NOTE.C5, NOTE.E5, NOTE.G5].forEach((f) => note(f, 0, 0.4, 0.08)),
  tick: (left) => note(NOTE.C5 * 2 ** ((5 - left) / 12), 0, 0.06, 0.07, "square"),
  prompt: () => [NOTE.C4, NOTE.G4, NOTE.C5].forEach((f, i) => note(f, i * 0.11, 0.35)),
  race: () => Array.from({ length: 8 }, (_, i) => note(NOTE.C4 * 2 ** (i / 6), 0.9 + i * 0.1, 0.1, 0.07)),
  reveal: (votes) => {
    for (let i = 0; i < votes; i++) note(NOTE.C4 * 2 ** (i / 12), 0.3 + i * 0.15, 0.12);
    [NOTE.C5, NOTE.E5].forEach((f) => note(f, pointsAt(votes), 0.5, 0.08));
    thump(nameAt(votes));
  },
  sweep: (votes) => {
    for (let i = 0; i < votes; i++) note(NOTE.C4 * 2 ** (i / 6), 0.3 + i * 0.15, 0.12);
    [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6].forEach((f) => note(f, takeoverAt(votes), 0.9, 0.09, "sawtooth"));
    thump(nameAt(votes));
  },
  // Two steps of the podium, a silence, then the champion.
  win: () => {
    [0.5, 1.3].forEach(thump);
    [NOTE.C4, NOTE.E4, NOTE.G4, NOTE.C5, NOTE.G4, NOTE.C5].forEach((f, i) => note(f, CHAMPION_AT + i * 0.14, i === 5 ? 1.2 : 0.2, 0.12));
  },
  openers: () => [NOTE.G4, NOTE.E4, NOTE.C4].forEach((f, i) => note(f, 0.7 + i * 0.2, 0.18)),
  poke: (seat) => note(NOTE.C5 * 2 ** (LADDER[seat % 8]! / 12), 0, 0.12, 0.05),
};

/** Plays the show's effects for the TV. Returns the on/off switch. */
export function useSounds(view: RoomView | null, endsAt: number | null) {
  const [on, setOn] = useState(() => localStorage.getItem(KEY) !== "off");
  const before = useRef<RoomView | null>(null);
  const live = useRef(on);

  const play = useCallback((sound: Sound | "tick" | "poke", n = 0) => {
    if (!live.current || context?.state !== "running" || performance.now() < quietUntil) return;
    effects[sound](n);
  }, []);

  useEffect(() => {
    if (!view) return;
    if (before.current?.phase === "listen" || view.phase === "listen") hush(TAIL_MS);
    const sound = soundFor(before.current, view);
    before.current = view;
    const last = view.reveal?.cards.at(-1);
    if (sound) play(sound, sound === "lock" ? view.players.filter((p) => p.done).length : last ? chips(last) : 0);
  }, [view, play]);

  const phase = view?.phase;
  const everyoneDone = view?.players.every((p) => p.done || p.removed) ?? false;
  useEffect(() => {
    if (endsAt === null || everyoneDone || !phase || !["write", "pick", "vote"].includes(phase)) return;
    const timers = [5, 4, 3, 2, 1].flatMap((s) => {
      const wait = endsAt - s * 1000 - performance.now();
      return wait > 0 ? [setTimeout(() => play("tick", s), wait)] : [];
    });
    return () => timers.forEach(clearTimeout);
  }, [endsAt, phase, everyoneDone, play]);

  const toggle = () => {
    live.current = !on;
    localStorage.setItem(KEY, on ? "off" : "on");
    setOn(!on);
    wakeSounds();
  };
  return { on, toggle, play };
}
