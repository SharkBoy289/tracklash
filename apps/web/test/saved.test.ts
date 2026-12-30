import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const song = (n: number) => ({ uri: `u${n}`, title: `Song ${n}`, artist: "Someone", artUrl: null });
const store = new Map<string, string>();
const storage = (over: Partial<Storage> = {}) => vi.stubGlobal("localStorage", {
  getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), ...over,
});
const refuse = () => { throw new Error("blocked"); };
/** Loading the file again is what a new visit does. */
const visit = () => {
  vi.resetModules();
  return import("../src/saved.ts");
};

beforeEach(() => {
  store.clear();
  storage();
});
afterEach(() => vi.unstubAllGlobals());

describe("saved songs", () => {
  it("are still there on the next visit, newest first, and can be removed", async () => {
    const first = await visit();
    first.saveSong(song(1), true);
    first.saveSong(song(2), true);
    const next = await visit();
    expect(next.savedSongs()).toEqual([song(2), song(1)]);
    next.saveSong(song(2), false);
    expect(next.isSaved(song(2))).toBe(false);
    expect(next.savedSongs()).toEqual([song(1)]);
  });

  it("never holds a song twice, not even under another address", async () => {
    const s = await visit();
    s.saveSong(song(1), true);
    s.saveSong(song(1), true);
    s.saveSong({ ...song(1), uri: "other" }, true);
    expect(s.savedSongs()).toHaveLength(1);
    expect(s.isSaved(song(1))).toBe(true);
  });

  it("stops growing, and drops the oldest", async () => {
    const s = await visit();
    for (let i = 0; i <= s.MAX_SAVED; i++) s.saveSong(song(i), true);
    expect(s.savedSongs()).toHaveLength(s.MAX_SAVED);
    expect(s.isSaved(song(0))).toBe(false);
    expect(s.isSaved(song(s.MAX_SAVED))).toBe(true);
  });

  it("keeps nothing about who picked it", async () => {
    const s = await visit();
    s.saveSong({ ...song(1), pickedBy: "Ana" } as ReturnType<typeof song>, true);
    expect([...store.values()].join()).not.toContain("Ana");
  });

  it.each([["everything", { getItem: refuse, setItem: refuse }], ["writing", { setItem: refuse }]])("works until the page closes when the browser blocks %s", async (_what, over) => {
    storage(over);
    const s = await visit();
    expect(s.savedSongs()).toEqual([]);
    s.saveSong(song(1), true);
    expect(s.isSaved(song(1))).toBe(true);
    s.saveSong(song(1), false);
    expect(s.savedSongs()).toEqual([]);
  });

  it.each(["{", "null", "{\"a\":1}", "[null, 3, {\"uri\":1}]"])("ignores a broken list: %s", async (broken) => {
    store.set("tracklash:saved", broken);
    expect((await visit()).savedSongs()).toEqual([]);
  });
});
