import { lineFor } from "@tracklash/content/lines";
import type { RoomView } from "@tracklash/protocol";

/** What a phone shows while people wait in the lobby. */
export function rules({ mode }: RoomView["settings"]): string[] {
  return mode === "player_prompts"
    ? ["Everyone writes a prompt. The TV shows one each round.", "Secretly pick the song that fits it best. The TV plays them all.", "Vote for your favorite and guess who wrote the prompt. The writer's vote counts double."]
    : ["The TV shows a prompt, like \"a song for a breakup\".", "Secretly pick the song that fits it best. The TV plays them all.", "Vote for your favorite. Every vote is worth points, and the last round counts triple."];
}

/** Round one teaches the game at the moment each rule matters. The jokes start after that. */
function lesson({ phase, round, playing, reveal }: RoomView): string | null {
  if (round?.number !== 1) return null;
  if (phase === "prompt") return "Pick a song that fits. Keep it secret.";
  if (phase === "listen" && playing!.number === 1) return "Listen to them all. Don't say which one is yours.";
  if (phase === "reveal" && reveal?.cards.length === 1 && reveal.kind === "votes") return "Every vote is worth points. Get them all for a bonus.";
  return null;
}

/** The host's caption for this moment. The same view always gives the same line, so a reload changes nothing. */
export function captionFor(view: RoomView): string | null {
  const { code, phase, round, playing, reveal } = view;
  const n = round?.number ?? 0;
  const taught = lesson(view);
  if (taught) return taught;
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
