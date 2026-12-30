import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { clearSearches, loadName, loadSearches, matchingSearches, saveName, saveSearch } from "../src/remember.ts";

const stored = new Map<string, string>();
beforeEach(() => {
  stored.clear();
  vi.stubGlobal("localStorage", { getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => stored.set(k, v) });
});
afterEach(() => vi.unstubAllGlobals());

describe("what the phone remembers", () => {
  it("keeps the last name", () => {
    expect(loadName()).toBe("");
    saveName(" Ana ");
    expect(loadName()).toBe("Ana");
  });

  it("keeps the newest 8 searches, each once", () => {
    for (let i = 1; i <= 9; i++) saveSearch(`song ${i}`);
    expect(saveSearch("SONG 5")).toEqual(["SONG 5", "song 9", "song 8", "song 7", "song 6", "song 4", "song 3", "song 2"]);
    expect(loadSearches()).toHaveLength(8);
    clearSearches();
    expect(loadSearches()).toEqual([]);
  });

  it("shows all for an empty box, and at most 3 other matches while typing", () => {
    const list = ["Abba", "dancing queen", "queen", "queen live", "killer queen"];
    expect(matchingSearches(list, "")).toEqual(list);
    expect(matchingSearches(list, "Queen")).toEqual(["dancing queen", "queen live", "killer queen"]);
    expect(matchingSearches(list, "zz")).toEqual([]);
  });

  it("ignores broken values", () => {
    stored.set("tracklash:name", "{");
    stored.set("tracklash:searches", '{"a":1}');
    expect(loadName()).toBe("");
    expect(loadSearches()).toEqual([]);
  });

  it("survives a browser that blocks storage", () => {
    const refuse = () => { throw new Error("blocked"); };
    vi.stubGlobal("localStorage", { getItem: refuse, setItem: refuse });
    saveName("Ana");
    expect(loadName()).toBe("");
    expect(saveSearch("abba")).toEqual(["abba"]);
    clearSearches();
  });
});
