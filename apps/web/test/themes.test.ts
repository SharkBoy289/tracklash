import { readFileSync } from "node:fs";
import { THEMES } from "@tracklash/protocol";
import { describe, expect, it } from "vitest";

const css = (file: string) => readFileSync(new URL(`../src/${file}`, import.meta.url), "utf8");
const colors = (block: string) => Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6})/g)].map((m) => [m[1]!, m[2]!]));
const players = [...css("styles.css").matchAll(/\.c\d \{ --me: (#[0-9a-f]{6})/g)].map((m) => m[1]!);

/** WCAG contrast between two colors, from 1 to 21. */
function contrast(a: string, b: string): number {
  const light = (hex: string) => {
    const [r, g, bl] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

describe.each(THEMES)("the %s colors", (theme) => {
  const line = css("themes.css").split("\n").find((l) => l.includes(`[data-theme="${theme}"]`)) ?? "";
  const c = colors(line);

  it("are all there", () => {
    expect(Object.keys(c)).toEqual(["ink", "paper", "hot", "sun", "sun-deep", "deep", "panel", "glow"]);
    expect(players).toHaveLength(8);
  });
  it("keep text readable", () => {
    for (const back of ["ink", "deep", "panel"]) expect(contrast(c.paper!, c[back]!), `paper on ${back}`).toBeGreaterThan(7);
    for (const name of ["sun", "hot"]) expect(contrast(c[name]!, c.ink!), `${name} on ink`).toBeGreaterThan(4.5);
    expect(contrast(c.sun!, c.glow!), "the last round's title").toBeGreaterThan(4.5);
  });
  it("keep every player's name readable", () => {
    for (const p of players) expect(contrast(p, c.ink!), p).toBeGreaterThan(4.5);
  });
});
