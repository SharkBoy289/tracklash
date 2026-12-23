/** Seeded RNG (mulberry32). Same seed, same game: bots and bug reports can be replayed. */
export type Rng = () => number;

export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// No vowels, so codes can't spell words. The blocklist covers abbreviations that still read badly.
const LETTERS = "BCDFGHJKLMNPQRSTVWXZ";
const BLOCKED = ["FCK", "FKN", "FGT", "KKK", "NGR", "NGG", "CNT", "SHT", "DCK", "CCK", "BTCH", "SLT", "WHR", "TWT", "PSS", "RPST"];

export function isCleanCode(code: string): boolean {
  return !BLOCKED.some((bad) => code.includes(bad));
}

export function makeRoomCode(rng: Rng): string {
  for (;;) {
    let code = "";
    for (let i = 0; i < 4; i++) code += LETTERS[Math.floor(rng() * LETTERS.length)];
    if (isCleanCode(code)) return code;
  }
}

export function shuffle<T>(items: readonly T[], rng: Rng): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j]!, out[i]!];
  }
  return out;
}
