import { describe, expect, it } from "vitest";
import { findLink } from "../src/links.ts";

describe("finding the link in what was pasted", () => {
  it.each([
    ["https://open.spotify.com/track/abc?si=1", "https://open.spotify.com/track/abc?si=1"],
    ["Listen to this! https://spotify.link/xYz.", "https://spotify.link/xYz"],
    ["see https://example.com and https://open.spotify.com/track/abc", "https://open.spotify.com/track/abc"],
    ["spotify:track:abc", "spotify:track:abc"],
    ["https://music.apple.com/x", "https://music.apple.com/x"],
    ["Spotify: the musical", null],
    ["dancing queen", null],
  ])("%s", (text, link) => expect(findLink(text)).toBe(link));
});
