import {
  acted, audience, ballotSize, canHurry, canStart, cases, champions, currentRound, duelNow, MAX_PLAYERS, MIN_PLAYERS, players, promptNow, skipVotes, type Game, type RoomState, type Track,
} from "@tracklash/core";
import type { RevealCard, RoomView, SongCard, You } from "@tracklash/protocol";

const card = ({ title, artist, artUrl }: Track): SongCard => ({ title, artist, artUrl });

function you(s: RoomState, id: string): You | null {
  const me = s.members.find((m) => m.id === id);
  if (!me) return null;
  const g = s.game;
  const mine = g?.picks.findIndex((p) => p.playerId === id) ?? -1;
  const voting = g !== null && s.phase === "vote";
  const authorId = g && s.phase !== "write" ? currentRound(g).authorId : null;
  return {
    id, name: me.name, role: me.role, isVip: id === s.vipId,
    skipped: s.phase === "listen" && g !== null && g.listen.stage === "clip" && g.skips.includes(id),
    locked: g && mine >= 0 ? card(g.picks[mine]!.track) : null,
    wrote: g?.written[id] ?? null,
    mySong: voting && mine >= 0 ? mine : null,
    tasks: g && s.phase === "pick" && currentRound(g).duels ? currentRound(g).duels!.flatMap((d, duel) => {
      const done = g.hand.find((p) => p.playerId === id && p.duel === duel);
      return d.players.includes(id) ? [{ duel, text: d.text, locked: done ? card(done.track) : null }] : [];
    }) : null,
    cases: voting && s.settings.mode === "who" && me.role === "player" ? cases(g, id) : [],
    suspects: voting ? (g.suspects[id] ?? {}) : {},
    ballot: g?.ballots[id] ?? [],
    ballotSize: voting && s.settings.mode !== "who" ? ballotSize(g, id) : 0,
    canGuess: voting && me.role === "player" && authorId !== null && authorId !== id,
    guess: g?.guesses[id] ?? null,
    canHurry: id === s.vipId && canHurry(s),
    audience: id === s.vipId ? audience(s).map((m) => ({ id: m.id, name: m.name })) : [],
  };
}

function reveal(s: RoomState, g: Game): RoomView["reveal"] {
  const result = g.result;
  if (!result) return null;
  const name = (id: string) => s.members.find((m) => m.id === id)?.name ?? "?";
  const { authorId } = currentRound(g);
  const hidden = result.entries.length - g.shown;
  return {
    kind: result.kind,
    hidden,
    cards: result.entries.slice(0, g.shown).map((e): RevealCard => {
      const pick = g.picks[e.song]!;
      // The double vote would name the author, so it is only marked once the author is out.
      return {
        ...card(pick.track), failed: pick.failed, pickedBy: name(e.playerId), audienceRank: e.audienceRank, fooled: e.fooled?.map(name) ?? null, sweep: e.sweep, points: e.points,
        votes: e.votes.map((v) => ({ name: name(v.voterId), rank: v.rank, double: hidden === 0 && v.voterId === authorId })),
      };
    }),
    author: authorId !== null && hidden === 0 ? { name: name(authorId), guessedBy: result.guessedRight.map(name) } : null,
  };
}

/**
 * What one screen is allowed to know. Anything secret (who picked a song, who wrote the prompt,
 * running scores mid-reveal) must be left out here, not just hidden by the page.
 */
export function viewFor(s: RoomState, code: string, id: string, now: number): RoomView {
  const g = s.game;
  const started = g !== null && s.phase !== "write" && s.phase !== "lobby";
  const showScores = s.phase === "scores" || s.phase === "winner";
  const round = started ? currentRound(g) : null;
  // The two rivals never vote. Ticks for single players would tell everybody who they are, so all ticks come at once.
  const judging = g !== null && s.phase === "vote" && duelNow(g) !== undefined;
  const judged = judging && players(s).every((m) => m.removed || acted(s, m.id));
  const winners = g && s.phase === "winner" ? champions(g) : null;
  return {
    code,
    phase: s.phase,
    endsInMs: s.deadline === null ? null : Math.max(0, s.deadline - now),
    phaseMs: s.deadline === null ? null : s.deadline - s.phaseStartedAt,
    paused: s.paused?.reason ?? null,
    soundBack: s.paused?.backAt != null,
    settings: s.settings,
    players: players(s).map((m) => ({
      id: m.id, name: m.name, isVip: m.id === s.vipId, connected: m.disconnectedAt === null, removed: m.removed === true, bot: m.bot === true, done: judging ? judged : g !== null && acted(s, m.id),
      score: showScores ? (g?.tally[m.id]?.score ?? 0) : null,
    })),
    audienceCount: audience(s).length,
    minPlayers: MIN_PLAYERS,
    maxPlayers: MAX_PLAYERS,
    canStart: canStart(s),
    round: round && { number: g!.round + 1, total: g!.rounds.length, text: promptNow(g!), multiplier: round.multiplier, final: round.final, byPlayer: round.authorId !== null },
    playing: g && s.phase === "listen" ? { ...card(g.picks[g.listen.song]!.track), number: g.listen.song + 1, total: g.picks.length, stage: g.listen.stage, skip: skipVotes(s) } : null,
    songs: g && s.phase === "vote" ? g.picks.map((p) => card(p.track)) : null,
    reveal: g && s.phase === "reveal" ? reveal(s, g) : null,
    tonight: g && s.phase === "winner" ? g.played.map((p) => ({ ...card(p.track), uri: p.track.uri, round: p.round, pickedBy: s.members.find((m) => m.id === p.playerId)?.name ?? "?", votes: p.votes, points: p.points, failed: p.failed, fooled: p.fooled })) : null,
    duel: g && duelNow(g) && ["listen", "vote", "reveal"].includes(s.phase) ? { number: g.duel + 1, total: currentRound(g).duels!.length } : null,
    spareMs: g && s.phase === "listen" && g.listen.song === 0 ? g.spareMs : null,
    champions: winners && winners.map((w) => s.members.find((m) => m.id === w)?.name ?? "?"),
    you: you(s, id),
  };
}
