import { describe, expect, it } from "vitest";
import { parseTrackLink } from "../src/index.ts";
import { empty, fakeFetch, ID, URI } from "./helpers.ts";

const offline = fakeFetch(() => {
  throw new Error("no network expected");
});
const redirect = (location: string, status = 302) => new Response(null, { status, headers: { location } });
const page = (html: string) => new Response(html, { status: 200, headers: { "content-type": "text/html" } });

describe("direct links", () => {
  it.each([
    URI,
    `https://open.spotify.com/track/${ID}`,
    `  https://open.spotify.com/track/${ID}?si=abc&utm_source=copy-link \n`,
    `https://open.spotify.com/intl-de/track/${ID}?si=1`,
    `https://open.spotify.com/intl-pt/track/${ID}/`,
  ])("accepts %s", async (link) => {
    expect(await parseTrackLink(link, { fetch: offline.fetcher })).toEqual({ id: ID, uri: URI });
  });

  it.each([
    [`https://open.spotify.com/episode/${ID}`, "not_a_track"],
    [`https://open.spotify.com/album/${ID}?highlight=${URI}`, "not_a_track"],
    [`https://open.spotify.com/track/short`, "not_a_track"],
    [`spotify:album:${ID}`, "not_a_track"],
    [`spotify:episode:${ID}`, "not_a_track"],
    [`https://music.apple.com/track/${ID}`, "unsupported_host"],
    [`https://open.spotify.com.evil.example/track/${ID}`, "unsupported_host"],
    [`https://open.spotify.com@evil.example/track/${ID}`, "unsupported_host"],
    [`https://spotify.link:8443/abc`, "unsupported_host"],
    ["mr brightside", "not_a_link"],
    ["javascript:alert(1)", "not_a_link"],
    ["", "not_a_link"],
  ])("rejects %s", async (link, reason) => {
    await expect(parseTrackLink(link, { fetch: offline.fetcher })).rejects.toMatchObject({ name: "TrackLinkError", reason });
  });
});

describe("short links", () => {
  it("follows allowlisted hops and never requests the final page", async () => {
    const { fetcher, calls } = fakeFetch((c) => (c.url.hostname === "spotify.link" ? redirect("https://spotify.app.link/x?_p=1") : redirect(`https://open.spotify.com/track/${ID}?si=1`)));
    expect(await parseTrackLink("http://spotify.link/abc", { fetch: fetcher })).toEqual({ id: ID, uri: URI });
    expect(calls.map((c) => c.url.origin)).toEqual(["https://spotify.link", "https://spotify.app.link"]);
  });

  it.each(["https://evil.example/x", "http://127.0.0.1:3100/admin", "http://169.254.169.254/latest", "file:///etc/passwd"])("never requests %s", async (target) => {
    const { fetcher, calls } = fakeFetch(() => redirect(target));
    await expect(parseTrackLink("https://spotify.link/abc", { fetch: fetcher })).rejects.toMatchObject({ name: "TrackLinkError" });
    expect(calls).toHaveLength(1);
  });

  it("gives up on redirect loops", async () => {
    const { fetcher, calls } = fakeFetch(() => redirect("https://spotify.link/abc"));
    await expect(parseTrackLink("https://spotify.link/abc", { fetch: fetcher })).rejects.toMatchObject({ reason: "unresolved" });
    expect(calls).toHaveLength(6);
  });

  it("reads the song from a page that redirects with script", async () => {
    const { fetcher } = fakeFetch(() => page(`<script>window.top.location.replace("https:\\/\\/open.spotify.com\\/track\\/${ID}?si=1")</script><a href="https://open.spotify.com/track/${ID}?x=1&amp;y=2">`));
    expect(await parseTrackLink("https://spotify.link/abc", { fetch: fetcher })).toEqual({ id: ID, uri: URI });
  });

  it("does not guess between two songs, and reports dead links", async () => {
    const two = fakeFetch(() => page(`https://open.spotify.com/track/${ID} https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC`));
    await expect(parseTrackLink("https://spotify.link/abc", { fetch: two.fetcher })).rejects.toMatchObject({ reason: "unresolved" });
    const dead = fakeFetch(() => empty(404));
    await expect(parseTrackLink("https://spotify.link/abc", { fetch: dead.fetcher })).rejects.toMatchObject({ reason: "unresolved" });
    const album = fakeFetch(() => redirect(`https://open.spotify.com/album/${ID}`));
    await expect(parseTrackLink("https://spotify.link/abc", { fetch: album.fetcher })).rejects.toMatchObject({ reason: "not_a_track" });
  });
});
