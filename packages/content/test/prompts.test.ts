import { describe, expect, it } from "vitest";
import { prompts, type Prompt } from "../src/index.ts";

const MAX_LENGTH = 90;
const TYPES: Prompt["type"][] = ["scenario", "character", "mismatch", "personal", "constraint", "mood"];
const MINIMUMS = {
  family: { total: 145, final: 25, perType: 12 },
  spicy: { total: 70, final: 15, perType: 7 },
  movies: { total: 36, final: 8, perType: 6 },
  throwback: { total: 36, final: 8, perType: 6 },
  love: { total: 36, final: 8, perType: 6 },
  chaos: { total: 36, final: 8, perType: 6 },
} as const;

// Words that carry the prompt format rather than the joke.
const FILLER = new Set(
  ("a an and are as at be but by for from has have if in is it its it's of on or so that the this to was who while " +
    "with you you're your song songs music title play plays playing").split(" "),
);
const words = (text: string) =>
  new Set((text.toLowerCase().match(/[a-z0-9']+/g) ?? []).filter((word) => !FILLER.has(word)));
const similarity = (a: Set<string>, b: Set<string>) => {
  const shared = [...a].filter((word) => b.has(word)).length;
  return shared / Math.max(1, a.size + b.size - shared);
};

describe("prompt packs", () => {
  it("has unique ids that name their pack", () => {
    expect(new Set(prompts.map((p) => p.id)).size).toBe(prompts.length);
    expect(prompts.filter((p) => !new RegExp(`^${p.pack}-\\d{3}$`).test(p.id))).toEqual([]);
  });

  it("keeps ids attached to their prompts", () => {
    const text = (id: string) => prompts.find((p) => p.id === id)?.text;
    expect(text("family-002")).toBe("The song playing as you walk into your own funeral");
    expect(text("family-150")).toBe("If this room had a heartbeat, it would sound like this");
    expect(text("spicy-004")).toBe("Your browser history is being read out in court");
    expect(text("spicy-075")).toBe("A song that feels like texting back way too fast");
  });

  it("has no near-duplicate text across packs", () => {
    const seen = prompts.map((p) => ({ text: p.text, words: words(p.text) }));
    const pairs = seen.flatMap((a, i) =>
      seen.slice(i + 1).filter((b) => similarity(a.words, b.words) >= 0.5).map((b) => [a.text, b.text]));
    expect(pairs).toEqual([]);
  });

  it("is short, trimmed, single-spaced text", () => {
    expect(prompts.filter(({ text }) => text.length === 0 || text.length > MAX_LENGTH)).toEqual([]);
    expect(prompts.filter(({ text }) => text !== text.trim().replace(/\s+/g, " "))).toEqual([]);
  });

  describe.each(["family", "spicy", "movies", "throwback", "love", "chaos"] as const)("%s", (name) => {
    const pack = prompts.filter((p) => p.pack === name);
    const min = MINIMUMS[name];

    it("is big enough, including final-round prompts", () => {
      expect(pack.length).toBeGreaterThanOrEqual(min.total);
      expect(pack.filter((p) => p.final).length).toBeGreaterThanOrEqual(min.final);
    });

    it.each(TYPES)("has enough %s prompts", (type) => {
      expect(pack.filter((p) => p.type === type).length).toBeGreaterThanOrEqual(min.perType);
    });
  });
});
