import { describe, expect, it } from "vitest";
import { lineFor, lines, type Moment } from "../src/lines.ts";

describe("host lines", () => {
  const all = Object.entries(lines) as [Moment, readonly string[]][];
  it("are short, unique and use plain punctuation", () => {
    const flat = all.flatMap(([, pool]) => pool);
    expect(new Set(flat).size).toBe(flat.length);
    for (const line of flat) {
      expect(line.length, line).toBeLessThanOrEqual(70);
      expect(line).toMatch(/^[A-Z][A-Za-z0-9 ,.:']+[.]$/);
    }
  });
  it("don't repeat until the pool runs out", () => {
    for (const [moment, pool] of all) {
      for (const room of ["ABCD", "ZZZZ", "QKTP"]) {
        expect(new Set(pool.map((_, step) => lineFor(moment, room, step))).size).toBe(pool.length);
      }
    }
  });
});
