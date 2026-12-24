import type { ErrorCode } from "@tracklash/protocol";
import { TrackLinkError } from "@tracklash/spotify";

/** A pasted link that can't become a song, with the reason a phone can show. */
export class LinkProblem extends Error {
  constructor(readonly code: Extract<ErrorCode, "not_a_song" | "not_spotify_link" | "link_failed" | "song_not_found">) {
    super(code);
  }
}

/** Finds the link in what was pasted. Android shares a whole message with the link inside it. */
export function findLink(text: string): string | null {
  const links = text.match(/https?:\/\/[^\s"'<>]+|\bspotify:[a-z]+:[A-Za-z0-9]+/gi);
  if (!links) return null;
  const best = links.find((l) => /^spotify:|spotify\.(com|link)|spotify\.app\.link/i.test(l)) ?? links[0]!;
  return best.replace(/[.,!?)\]]+$/, "");
}

export function linkProblem(e: unknown): unknown {
  if (!(e instanceof TrackLinkError)) return e;
  return new LinkProblem(e.reason === "not_a_track" ? "not_a_song" : e.reason === "unresolved" ? "link_failed" : "not_spotify_link");
}
