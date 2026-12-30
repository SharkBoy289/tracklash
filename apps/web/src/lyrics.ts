import type { LyricLine } from "@tracklash/protocol";

const plain = (s: string) => s.toLowerCase().normalize("NFKD").replace(/\p{M}|['’]/gu, "").replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Exact words first. Then words that run on into the next line, then lines that have all the words in any order. */
export function matchLines(lines: LyricLine[], typed: string): LyricLine[] {
  const q = plain(typed);
  if (!q) return lines;
  const texts = lines.map((l) => plain(l.text));
  const words = q.split(" ");
  const tests = [
    (i: number) => texts[i]!.includes(q),
    (i: number) => `${texts[i]} ${texts[i + 1] ?? ""}`.includes(q),
    (i: number) => words.every((w) => texts[i]!.includes(w)),
  ];
  for (const test of tests) {
    const found = lines.filter((_, i) => test(i));
    if (found.length) return found;
  }
  return [];
}
