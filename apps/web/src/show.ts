import { lineFor } from "@tracklash/content/lines";
import { DEFAULT_SETTINGS, type RevealCard, type RoomView } from "@tracklash/protocol";

/** Seconds into the winner screen when the champion lands. Phones keep the secret until then. */
export const CHAMPION_AT = 3;

/** How many names pop up on a card before its points land. */
export const chips = (card: RevealCard) => card.votes.length + (card.fooled?.length ?? 0);

/** Songs without a single point come out together, on one card. */
export const openers = ({ reveal, phase, settings }: RoomView) =>
  settings.mode !== "who" && phase === "reveal" && reveal && reveal.cards.length > 1 && reveal.cards.every((c) => c.points === 0) ? reveal.cards : null;

export const MODE_NAMES = { classic: "Classic", player_prompts: "Your own prompts", who: "Who picked it?", clash: "Head to head" } as const;

export const PACK_NAMES: Record<RoomView["settings"]["pack"], string> = {
  family: "Family", mix: "A bit of everything", movies: "Movie night", throwback: "Throwback", love: "Love and heartbreak", chaos: "Total chaos", spicy: "Spicy (18+)",
};

export function duration(seconds: number): string {
  const min = Math.floor(seconds / 60);
  const rest = seconds % 60;
  return [min && `${min} min`, rest && `${rest} s`].filter(Boolean).join(" ");
}

/** For the TV: only what the VIP changed. */
export function timing(s: RoomView["settings"]): string {
  const parts = [
    s.clipSeconds !== null && `${s.clipSeconds} s songs`,
    s.pickSeconds !== DEFAULT_SETTINGS.pickSeconds && `${duration(s.pickSeconds)} to pick`,
    !s.effects && "no sound effects",
    s.rounds !== null && (s.mode === "classic" || s.mode === "who") && `${s.rounds} rounds`,
  ];
  return parts.filter(Boolean).map((p) => ` · ${p}`).join("");
}

/** What a phone shows while people wait in the lobby. */
export const rules = (settings: RoomView["settings"]): string[] => [...basics(settings), "Done picking early? Answer bonus prompts while you wait. Every like is worth a few points."];
function basics({ mode }: RoomView["settings"]): string[] {
  if (mode === "who") return ["The TV shows a prompt about you, like \"a song you'd defend in court\".", "Secretly pick your song. The TV plays them all.", "Guess who picked each one. Points for being right, and points for fooling people."];
  if (mode === "clash") return ["You get two prompts, and a different rival for each.", "Pick a song for both. Your rivals do the same.", "The TV plays each pair, and everybody else picks the winner. The last round is for everyone, and it counts triple."];
  return mode === "player_prompts"
    ? ["Everyone writes a prompt. The TV shows one each round.", "Secretly pick the song that fits it best. The TV plays them all.", "Vote for your favorite and guess who wrote the prompt. The writer's vote counts double."]
    : ["The TV shows a prompt, like \"a song for a breakup\".", "Secretly pick the song that fits it best. The TV plays them all.", "Vote for your favorite. Every vote is worth points, and the last round counts triple."];
}

/** Round one teaches the game at the moment each rule matters. The jokes start after that. */
function lesson({ phase, round, playing, reveal, settings, duel }: RoomView): string | null {
  if (round?.number !== 1) return null;
  if (settings.mode === "clash" && phase === "prompt") return "Everyone gets two prompts. Somebody here got the same one.";
  if (settings.mode === "clash" && phase === "vote" && duel?.number === 1) return "Two songs, one winner. The two rivals just have to watch.";
  if (settings.mode === "who" && phase === "listen" && playing!.number === 1) return "Every song belongs to somebody in this room. Keep a straight face.";
  if (settings.mode === "who" && phase === "reveal" && reveal?.cards.length === 1 && reveal.kind === "votes") return "100 points for a right guess. 50 for every friend you fool.";
  if (settings.mode === "clash" && (duel?.number ?? 1) > 1) return null;
  if (phase === "prompt") return "Pick a song that fits. Keep it secret.";
  if (phase === "listen" && playing!.number === 1) return "Listen to them all. Don't say which one is yours.";
  if (phase === "reveal" && reveal?.kind === "votes" && reveal.cards.filter((c) => c.points > 0).length === 1) return "Every vote is worth points. Get them all for a bonus.";
  return null;
}

/** The host's caption for this moment. The same view always gives the same line, so a reload changes nothing. */
export function captionFor(view: RoomView): string | null {
  const { code, phase, round, playing, reveal } = view;
  const n = round?.number ?? 0;
  const taught = lesson(view);
  if (taught) return taught;
  if (phase === "prompt") return lineFor(round!.final ? "final" : "prompt", code, n);
  if (phase === "vote") {
    const artists = view.songs!.map((s) => s.artist.toLowerCase());
    return new Set(artists).size < artists.length ? "Two for the same artist. Get a room." : null;
  }
  if (phase === "listen" && playing!.number === 1 && (view.spareMs ?? 0) >= 40_000) return `${Math.floor(view.spareMs! / 1000)} seconds to spare. Nobody thought about this.`;
  if (phase === "listen") return lineFor("listen", code, n * 3 + playing!.number);
  if (phase === "scores") {
    const [first, second] = view.players.map((p) => p.score ?? 0).sort((a, b) => b - a);
    return first! > 0 && first! - second! <= 100 ? "Close enough to be rude about it." : lineFor("scores", code, n);
  }
  if (phase === "winner") return view.champions?.length ? lineFor("winner", code, 0) : null;
  if (phase !== "reveal" || !reveal?.cards.length || reveal.author) return null;
  if (openers(view)) return reveal.hidden ? "No votes. Great stage presence." : "Not one vote. The songs would like a word.";
  const card = reveal.cards.at(-1)!;
  const step = n * 3 + reveal.cards.length;
  if (card.fooled) {
    if (card.sweep) return "Nobody had a clue. Who are you, really?";
    if (card.votes.length && !card.fooled.length) return "Everybody knew. You contain exactly one multitude.";
    return card.fooled.length > card.votes.length ? "That one worked." : lineFor("guesses", code, step);
  }
  if (card.sweep) return lineFor("sweep", code, step);
  if (reveal.kind === "votes" && card.points === 0) return lineFor("silence", code, step);
  if (reveal.kind === "votes" && reveal.hidden === 0 && reveal.cards.at(-2)?.points === card.points) return "A tie. Awkward for everyone.";
  if (reveal.kind === "votes" && card.votes.length === 1) return "One vote. That's a fan club.";
  return lineFor("reveal", code, step);
}

export type Sound = "join" | "lock" | "prompt" | "reveal" | "sweep" | "win" | "allin" | "race" | "openers";

/** Everybody has done what this phase asks of them, so it is about to end. */
export const everyoneIn = ({ phase, players }: RoomView) => ["write", "pick", "vote"].includes(phase) && players.every((p) => p.done || p.removed);

/** Which sound a change on the TV deserves, if any. The speaker itself refuses to play near a song. */
export function soundFor(before: RoomView | null, now: RoomView): Sound | null {
  if (!before || before.code !== now.code || now.phase === "listen") return null;
  if (now.phase !== before.phase) {
    if (now.phase === "prompt") return "prompt";
    if (now.phase === "winner") return "win";
    if (now.phase === "scores") return "race";
  }
  if (now.phase === "reveal" && now.reveal!.cards.length > (before.reveal?.cards.length ?? 0)) return openers(now) ? "openers" : now.reveal!.cards.at(-1)!.sweep ? "sweep" : "reveal";
  if (now.phase !== before.phase) return null;
  if (now.phase === "lobby") return now.players.length > before.players.length ? "join" : null;
  const done = (v: RoomView) => v.players.filter((p) => p.done).length;
  if (done(now) <= done(before)) return null;
  return everyoneIn(now) ? "allin" : "lock";
}
