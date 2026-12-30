import { describe, expect, it } from "vitest";
import { linkFromShare } from "../src/share.ts";

const track = "https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl?si=1";
const share = (fields: Record<string, string>) => `?${new URLSearchParams(fields)}`;
describe("the song in what Android shares", () => {
  it.each([
    ["the link alone, as text", { text: track }, track],
    ["in the url field", { title: "A song", url: track }, track],
    ["inside a sentence", { text: `Here's a song for you… A Song by Someone\n${track}` }, track],
    ["next to another link", { url: "https://example.com", text: `${track}.` }, track],
    ["a very long message", { text: `${"la ".repeat(400)}${track}` }, track],
    ["a short link", { text: "Listen! https://spotify.link/abc" }, "https://spotify.link/abc"],
    ["no link", { text: "dancing queen" }, null],
    ["nothing", {}, null],
  ])("%s", (_name, fields, link) => expect(linkFromShare(share(fields as Record<string, string>))).toBe(link));
});
