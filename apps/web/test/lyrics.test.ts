import { expect, it } from "vitest";
import { matchLines } from "../src/lyrics.ts";

const lines = ["Don't lose your socks", "The robot forgot", "his shoes tonight", "Shoes for the robot"].map((text, i) => ({ atMs: i * 1000, text }));
it.each([
  ["", [0, 1, 2, 3]],
  ["dont LOSE", [0]],
  ["forgot his shoes", [1]],
  ["robot shoes", [3]],
  ["banana", []],
])("finds %j", (typed, found) => expect(matchLines(lines, typed).map((l) => l.atMs / 1000)).toEqual(found));
