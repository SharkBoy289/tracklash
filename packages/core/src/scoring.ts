import { AUTHOR_VOTE_WEIGHT, ballotSize, currentRound, players, type Game, type ResultEntry, type RoomState, type RoundResult, type Tally } from "./state.ts";

export const POINTS_PER_VOTE = 100;
export const SWEEP_BONUS = 250;
export const GUESS_BONUS = 50;
export const FOOLED_POINTS = 50;
export const LIKE_POINTS = 10;
/** Per round. Less than one vote, so nobody loses the game for picking slowly. */
export const MAX_BONUS_POINTS = 50;

const rankValue = (rank: number, final: boolean) => (final ? 4 - rank : 1);

/** The whole audience is one extra voter: their favourites, in order. Ties go to the song that played first. */
function audienceBallot(game: Game, audienceIds: Set<string>): number[] {
  const final = currentRound(game).final;
  const totals = game.picks.map(() => 0);
  for (const [voterId, songs] of Object.entries(game.ballots)) {
    if (audienceIds.has(voterId)) songs.forEach((song, i) => (totals[song]! += rankValue(i + 1, final)));
  }
  return totals
    .map((value, song) => ({ value, song }))
    .filter((t) => t.value > 0)
    .sort((a, b) => b.value - a.value || a.song - b.song)
    .slice(0, final ? 3 : 1)
    .map((t) => t.song);
}

export function scoreRound(s: RoomState): RoundResult {
  const game = s.game!;
  const round = currentRound(game);
  const { picks } = game;
  const guessedRight = round.authorId === null ? [] : Object.keys(game.guesses).filter((id) => game.guesses[id] === round.authorId);
  if (picks.length === 0) return { kind: "no_picks", entries: [], guessedRight };
  if (picks.length === 1) {
    const entry: ResultEntry = { song: 0, playerId: picks[0]!.playerId, votes: [], audienceRank: null, sweep: false, points: POINTS_PER_VOTE * round.multiplier };
    return { kind: "walkover", entries: [entry], guessedRight };
  }

  if (s.settings.mode === "who") {
    const detective: Record<string, number> = {};
    const entries = picks.map((pick, song): ResultEntry => {
      const said = Object.entries(game.suspects).flatMap(([id, by]) => (id !== pick.playerId && by[song] !== undefined ? [{ id, right: by[song] === pick.playerId }] : []));
      const votes = said.filter((g) => g.right).map((g) => ({ voterId: g.id, rank: 1 }));
      const fooled = said.filter((g) => !g.right).map((g) => g.id);
      for (const v of votes) detective[v.voterId] = (detective[v.voterId] ?? 0) + POINTS_PER_VOTE * round.multiplier;
      return { song, playerId: pick.playerId, votes, audienceRank: null, sweep: fooled.length >= 2 && !votes.length, points: FOOLED_POINTS * fooled.length * round.multiplier, fooled };
    });
    // The best disguise comes last.
    entries.sort((a, b) => a.points - b.points || a.song - b.song);
    return { kind: "votes", entries, guessedRight, detective };
  }

  const playerIds = new Set(players(s).map((p) => p.id));
  const crowd = audienceBallot(game, new Set(s.members.filter((m) => m.role === "audience").map((m) => m.id)));
  const ballots = Object.entries(game.ballots).filter(([id, songs]) => playerIds.has(id) && songs.length > 0);

  const entries = picks.map((pick, song): ResultEntry => {
    const votes = ballots.flatMap(([voterId, songs]) => (songs.includes(song) ? [{ voterId, rank: songs.indexOf(song) + 1 }] : []));
    const others = ballots.filter(([id]) => id !== pick.playerId);
    const sweep = others.length >= 2 && votes.filter((v) => v.rank === 1).length === others.length;
    const audienceRank = crowd.includes(song) ? crowd.indexOf(song) + 1 : null;
    let value = audienceRank === null ? 0 : rankValue(audienceRank, round.final);
    for (const v of votes) value += rankValue(v.rank, round.final) * (v.voterId === round.authorId ? AUTHOR_VOTE_WEIGHT : 1);
    return { song, playerId: pick.playerId, votes, audienceRank, sweep, points: round.multiplier * (value * POINTS_PER_VOTE + (sweep ? SWEEP_BONUS : 0)) };
  });
  entries.sort((a, b) => a.points - b.points || a.song - b.song);
  return { kind: "votes", entries, guessedRight };
}

export function addToTally(tally: Record<string, Tally>, result: RoundResult, final: boolean): Record<string, Tally> {
  const next = Object.fromEntries(Object.entries(tally).map(([id, t]) => [id, { ...t }]));
  const row = (id: string) => (next[id] ??= { score: 0, finalPoints: 0, votes: 0, sweeps: 0 });
  for (const e of result.entries) {
    const t = row(e.playerId);
    t.score += e.points;
    if (final) t.finalPoints += e.points;
    t.votes += e.votes.length;
    if (e.sweep) t.sweeps += 1;
  }
  for (const [id, points] of Object.entries(result.detective ?? {})) {
    row(id).score += points;
    if (final) row(id).finalPoints += points;
  }
  for (const id of result.guessedRight) row(id).score += GUESS_BONUS;
  return next;
}

/** What this round's likes are worth, for everybody who got any. */
export function bonusPoints(game: Game): Record<string, number> {
  const points: Record<string, number> = {};
  for (const a of game.bonus.answers) if (a.likes.length) points[a.playerId] = Math.min(MAX_BONUS_POINTS, (points[a.playerId] ?? 0) + LIKE_POINTS * a.likes.length);
  return points;
}

/** Score, then final-round points, then votes, then sweeps. Still level means they share the win. */
export function champions(game: Game): string[] {
  const rows = Object.entries(game.tally);
  const compare = (a: Tally, b: Tally) => b.score - a.score || b.finalPoints - a.finalPoints || b.votes - a.votes || b.sweeps - a.sweeps;
  rows.sort(([, a], [, b]) => compare(a, b));
  const best = rows[0];
  return best && best[1].score > 0 ? rows.filter(([, t]) => compare(t, best[1]) === 0).map(([id]) => id) : [];
}

export function validBallot(game: Game, voterId: string, songs: number[]): boolean {
  return (
    songs.length > 0 &&
    songs.length <= ballotSize(game, voterId) &&
    new Set(songs).size === songs.length &&
    songs.every((i) => Number.isInteger(i) && game.picks[i] !== undefined && game.picks[i].playerId !== voterId)
  );
}
