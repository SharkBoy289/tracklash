import { audio, isHushed } from "./sounds.ts";

/** Original music, made note by note in the browser: the lobby theme, and a different little tune for every made-up song. */
interface Tune {
  bpm: number;
  /** Semitones above A2 where each bar's chord starts. */
  roots: number[];
  minor: boolean[];
  /** Sixteenth steps of one bar. */
  bass: string;
  chords: string;
  kick: string;
  snare: string;
  hat: string;
  /** One entry per eighth over the whole loop: a step of the scale, or null for a rest. */
  lead: (number | null)[];
  scale: number[];
  key: number;
  wave: OscillatorType;
  loud: number;
}
const MAJOR = [0, 2, 4, 7, 9];
const MINOR = [0, 3, 5, 7, 10];
const _ = null;

const THEME: Tune = {
  bpm: 112, key: 0, scale: MINOR, wave: "square", loud: 0.5,
  roots: [0, 0, 8, 10, 0, 0, 5, 7], minor: [true, true, false, false, true, true, true, false],
  bass: "x..x..x.x..x.xx.", chords: "..x...x...x...x.", kick: "x...x...x...x...", snare: "....x.......x..x", hat: "x.xxx.xxx.xxx.xx",
  lead: [
    5, _, 5, 4, _, 3, _, 2, 3, _, _, _, _, _, 2, 3, 4, _, 4, 3, _, 2, _, 0, 1, _, _, 2, _, 1, _, _,
    5, _, 5, 4, _, 3, _, 2, 5, _, 7, _, 5, _, _, _, 6, _, 5, 4, _, 3, _, 2, 1, _, 2, _, 4, _, _, _,
  ],
};

function randomFrom(text: string) {
  let h = 2166136261;
  for (const c of text) h = Math.imul(h ^ c.codePointAt(0)!, 16777619);
  return () => {
    h = Math.imul(h ^ (h >>> 15), 2246822507) + 0x9e3779b9;
    return ((h ^ (h >>> 13)) >>> 0) / 2 ** 32;
  };
}

/** The same title always gives the same tune. */
export function tuneFor(title: string): Tune {
  const next = randomFrom(title);
  const pick = <T,>(items: readonly T[]) => items[Math.floor(next() * items.length)]!;
  const sad = next() < 0.45;
  const progress = pick(sad ? [[0, 8, 3, 10], [0, 5, 8, 7], [0, 10, 8, 10]] : [[0, 7, 9, 5], [0, 5, 7, 5], [0, 9, 5, 7]]);
  const style = pick([
    { bpm: [120, 134], bass: "x.x.x.x.x.x.x.x.", chords: "..x...x...x...x.", kick: "x...x...x...x...", snare: "....x.......x...", hat: "..x...x...x...x." },
    { bpm: [84, 98], bass: "x.....x...x.....", chords: "x.......x.......", kick: "x.....x...x.....", snare: "....x.......x...", hat: "x.x.x.x.x.x.x.xx" },
    { bpm: [140, 160], bass: "x.xxx.xxx.xxx.xx", chords: "x...x...x...x...", kick: "x.......x.x.....", snare: "....x.......x...", hat: "x...x...x...x..." },
    { bpm: [96, 108], bass: "x..x..x.x..x..x.", chords: "...x..x....x..x.", kick: "x..x..x.x..x..x.", snare: "...x..x....x..x.", hat: "x.x.x.x.x.x.x.x." },
  ]);
  const phrase = Array.from({ length: 16 }, (_x, i) => (next() < (i % 2 ? 0.45 : 0.8) ? Math.floor(next() * 8) : null));
  const answer = phrase.map((n, i) => (i < 10 ? n : next() < 0.6 ? Math.floor(next() * 6) : null));
  return {
    ...style, bpm: Math.round(style.bpm[0]! + next() * (style.bpm[1]! - style.bpm[0]!)), key: Math.floor(next() * 7) - 3, loud: 1,
    roots: progress, minor: progress.map((r) => (sad ? [0, 5, 7].includes(r) : r === 9)), scale: sad ? MINOR : MAJOR,
    lead: [...phrase, ...answer], wave: pick(["square", "triangle", "sawtooth"] as const),
  };
}

let hiss: AudioBuffer | null = null;
function noise(ctx: AudioContext) {
  if (hiss) return hiss;
  hiss = new AudioBuffer({ length: ctx.sampleRate / 4, sampleRate: ctx.sampleRate });
  const data = hiss.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  return hiss;
}

/** Plays until the returned function is called. Goes quiet by itself whenever something else needs the speakers. */
export function startTune(tune: Tune): () => void {
  const out = { node: null as GainNode | null };
  let step = 0;
  let at = 0;
  const sixteenth = 60 / tune.bpm / 4;
  const hz = (semitones: number) => 110 * 2 ** ((semitones + tune.key) / 12);

  const drop = () => {
    const { node } = out;
    if (!node) return;
    out.node = null;
    node.gain.cancelScheduledValues(0);
    node.gain.setTargetAtTime(0, node.context.currentTime, 0.04);
    setTimeout(() => node.disconnect(), 400);
  };
  const tone = (ctx: AudioContext, node: GainNode, freq: number, when: number, length: number, volume: number, type: OscillatorType, slideTo?: number) => {
    const osc = new OscillatorNode(ctx, { type, frequency: freq });
    const gain = new GainNode(ctx, { gain: 0 });
    gain.gain.setValueAtTime(0.0001, when);
    gain.gain.exponentialRampToValueAtTime(volume, when + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + length);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, when + length);
    osc.connect(gain).connect(node);
    osc.start(when);
    osc.stop(when + length);
  };
  const hit = (ctx: AudioContext, node: GainNode, when: number, length: number, volume: number, above: number) => {
    const source = new AudioBufferSourceNode(ctx, { buffer: noise(ctx) });
    const filter = new BiquadFilterNode(ctx, { type: "highpass", frequency: above });
    const gain = new GainNode(ctx, { gain: volume });
    gain.gain.setValueAtTime(volume, when);
    gain.gain.exponentialRampToValueAtTime(0.0001, when + length);
    source.connect(filter).connect(gain).connect(node);
    source.start(when);
    source.stop(when + length);
  };
  const play = (ctx: AudioContext, node: GainNode, when: number) => {
    const bars = tune.roots.length;
    const bar = Math.floor(step / 16) % bars;
    const i = step % 16;
    const on = (pattern: string) => pattern[i] === "x";
    const root = tune.roots[bar]!;
    if (on(tune.kick)) tone(ctx, node, 150, when, 0.16, 0.5, "sine", 45);
    if (on(tune.snare)) hit(ctx, node, when, 0.14, 0.16, 1_500);
    if (on(tune.hat)) hit(ctx, node, when, 0.04, 0.05, 7_000);
    if (on(tune.bass)) tone(ctx, node, hz(root - (root > 6 ? 12 : 0)), when, sixteenth * 1.8, 0.24, "triangle");
    if (on(tune.chords)) for (const n of [0, tune.minor[bar] ? 3 : 4, 7]) tone(ctx, node, hz(root + 12 + n), when, sixteenth * 1.6, 0.045, "sawtooth");
    const n = i % 2 === 0 ? tune.lead[Math.floor(step / 2) % tune.lead.length] : null;
    if (n != null) tone(ctx, node, hz(24 + tune.scale[n % 5]! + 12 * Math.floor(n / 5)), when, sixteenth * 2.6, tune.wave === "triangle" ? 0.13 : 0.06, tune.wave);
  };
  const tick = () => {
    const ctx = audio();
    if (!ctx || isHushed()) return drop();
    if (!out.node) {
      out.node = new GainNode(ctx, { gain: 0.6 * tune.loud });
      out.node.connect(ctx.destination);
      at = ctx.currentTime + 0.06;
      step = 0;
    }
    // A tab in the background gets its timers late. Skip what was missed instead of playing it all at once.
    if (at < ctx.currentTime) at = ctx.currentTime + 0.02;
    for (; at < ctx.currentTime + 0.35; at += sixteenth, step++) play(ctx, out.node, at);
  };
  const timer = setInterval(tick, 60);
  tick();
  return () => {
    clearInterval(timer);
    drop();
  };
}
export const startTheme = () => startTune(THEME);
