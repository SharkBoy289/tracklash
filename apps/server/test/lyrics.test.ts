import type { Track } from "@tracklash/core";
import { describe, expect, it } from "vitest";
import { lrclib, readTimes } from "../src/lyrics.ts";

const song = (over: Partial<Track> = {}): Track => ({ uri: "u1", title: "Socks - 2011 Remaster", artist: "Robot, Friend", durationMs: 200_000, explicit: false, artUrl: null, isrc: null, ...over });
const service = (answer: () => Response) => {
  const asked: { url: URL; agent: string | null }[] = [];
  const find = lrclib((async (url: string, init: RequestInit) => {
    asked.push({ url: new URL(url), agent: new Headers(init.headers).get("user-agent") });
    return answer();
  }) as typeof fetch);
  return { find, asked };
};
const reply = (...songs: object[]) => () => new Response(JSON.stringify(songs));

describe("lyrics", () => {
  it("reads the time of every line, and leaves pauses out", () => {
    expect(readTimes("[ar:Robot]\n[01:02.50] The  socks\n[00:05.1][01:10] Oh\n[00:20.00] \nno time")).toEqual([{ atMs: 5_100, text: "Oh" }, { atMs: 62_500, text: "The socks" }, { atMs: 70_000, text: "Oh" }]);
  });

  it("takes the version that is as long as the song, and asks once", async () => {
    const { find, asked } = service(reply({ duration: 260, syncedLyrics: "[00:01.00] long one" }, { duration: 199, syncedLyrics: null }, { duration: 202, syncedLyrics: "[00:01.00] close" }, { duration: 200.4, syncedLyrics: "[00:02.00] right\n[05:00.00] after the end" }));
    expect(await find(song())).toEqual([{ atMs: 2_000, text: "right" }]);
    await find(song());
    expect(asked).toHaveLength(1);
    expect(Object.fromEntries(asked[0]!.url.searchParams)).toEqual({ track_name: "Socks", artist_name: "Robot" });
    expect(asked[0]!.agent).toBe("song-game/1.0");
  });

  it("has none when only other versions exist, and asks again after a failure", async () => {
    expect(await service(reply({ duration: 260, syncedLyrics: "[00:01.00] x" })).find(song())).toEqual([]);
    let down = true;
    const { find } = service(() => (down ? new Response("", { status: 503 }) : reply({ duration: 200, syncedLyrics: "[00:01.00] back" })()));
    await expect(find(song())).rejects.toThrow("503");
    down = false;
    expect(await find(song())).toHaveLength(1);
  });
});
