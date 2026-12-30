import type { ErrorCode } from "@tracklash/protocol";
import { TrackLinkError } from "@tracklash/spotify";

// Shared with the phone page, which finds the link in what Android shares.
export { findLink } from "@tracklash/protocol/links";

/** A pasted link that can't become a song, with the reason a phone can show. */
export class LinkProblem extends Error {
  constructor(readonly code: Extract<ErrorCode, "not_a_song" | "not_spotify_link" | "link_failed" | "song_not_found">) {
    super(code);
  }
}

export function linkProblem(e: unknown): unknown {
  if (!(e instanceof TrackLinkError)) return e;
  return new LinkProblem(e.reason === "not_a_track" ? "not_a_song" : e.reason === "unresolved" ? "link_failed" : "not_spotify_link");
}
