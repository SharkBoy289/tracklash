import { lineFor } from "@tracklash/content/lines";
import type { RoomView } from "@tracklash/protocol";

/** The host's caption for this moment. The same view always gives the same line, so a reload changes nothing. */
export function captionFor(view: RoomView): string | null {
  const { code, phase, round, playing, reveal } = view;
  const n = round?.number ?? 0;
  if (phase === "prompt") return lineFor(round!.final ? "final" : "prompt", code, n);
  if (phase === "listen") return lineFor("listen", code, n * 3 + playing!.number);
  if (phase === "scores") return lineFor("scores", code, n);
  if (phase === "winner") return view.champions?.length ? lineFor("winner", code, 0) : null;
  if (phase !== "reveal" || !reveal?.cards.length || reveal.author) return null;
  const card = reveal.cards.at(-1)!;
  const step = n * 3 + reveal.cards.length;
  if (card.sweep) return lineFor("sweep", code, step);
  if (reveal.kind === "votes" && card.points === 0) return lineFor("silence", code, step);
  return lineFor("reveal", code, step);
}

export type Sound = "join" | "lock" | "prompt" | "reveal" | "sweep" | "win";

/** Which sound a change on the TV deserves, if any. The speaker itself refuses to play near a song. */
export function soundFor(before: RoomView | null, now: RoomView): Sound | null {
  if (!before || before.code !== now.code || now.phase === "listen") return null;
  if (now.phase !== before.phase) {
    if (now.phase === "prompt") return "prompt";
    if (now.phase === "winner") return "win";
  }
  if (now.phase === "reveal" && now.reveal!.cards.length > (before.reveal?.cards.length ?? 0)) return now.reveal!.cards.at(-1)!.sweep ? "sweep" : "reveal";
  if (now.phase !== before.phase) return null;
  if (now.phase === "lobby") return now.players.length > before.players.length ? "join" : null;
  const done = (v: RoomView) => v.players.filter((p) => p.done).length;
  return done(now) > done(before) ? "lock" : null;
}
