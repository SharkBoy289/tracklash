import { clipStartMs, sameSong, type Track } from "./music.ts";
import { seededRng, shuffle } from "./rng.ts";
import { addToTally, scoreRound, validBallot } from "./scoring.ts";
import {
  audience, ballotSize, canStart, connectedPlayers, currentRound, MAX_AUDIENCE, MAX_PLAYERS, players, SEAT_HOLD_MS,
  type Game, type Member, type PoolPrompt, type RoomState, type Round, type Settings,
} from "./state.ts";

export type RoomEvent =
  | { type: "join"; id: string; name: string }
  | { type: "disconnect"; id: string }
  | { type: "reconnect"; id: string }
  | { type: "settings"; id: string; settings: Settings }
  | { type: "start"; id: string; seed: number; pool: PoolPrompt[] }
  | { type: "write"; id: string; text: string }
  | { type: "pick"; id: string; track: Track }
  | { type: "vote"; id: string; songs: number[] }
  | { type: "guess"; id: string; authorId: string }
  | { type: "play_failed"; uri: string }
  | { type: "next"; id: string }
  | { type: "again"; id: string }
  | { type: "tick" };

export type RoomError =
  | "name_required" | "name_taken" | "room_full" | "not_vip" | "not_enough_players" | "not_found" | "wrong_phase"
  | "players_only" | "prompt_required" | "already_picked" | "jinx" | "explicit" | "bad_vote" | "bad_guess" | "too_soon";

export type Effect =
  | { type: "member_removed"; id: string }
  | { type: "play"; uri: string; positionMs: number }
  | { type: "pause" };

export interface Result {
  state: RoomState;
  effects: Effect[];
  error?: RoomError;
}

const GRACE_MS = 2_000;
const SKIP_CLIP_AFTER_MS = 10_000;
const MIN_ROUNDS = 3;

const TIMES = {
  write: [90_000, 150_000],
  prompt: [5_000, 8_000],
  pick: [75_000, 120_000],
  finalPick: [90_000, 135_000],
  card: [3_000, 5_000],
  vote: [20_000, 40_000],
  finalVote: [30_000, 60_000],
  reveal: [4_000, 6_000],
  lastReveal: [7_000, 10_000],
  scores: [8_000, 12_000],
} as const;

export function clipMs(playerCount: number, final: boolean): number {
  if (final) return 15_000;
  return playerCount <= 4 ? 35_000 : playerCount <= 6 ? 25_000 : 20_000;
}

const phase = (s: RoomState, now: number, name: RoomState["phase"], ms: number | null, game: Partial<Game> = {}): RoomState => ({
  ...s,
  phase: name,
  phaseStartedAt: now,
  deadline: ms === null ? null : now + ms,
  game: s.game && { ...s.game, ...game },
});
const time = (s: RoomState, key: keyof typeof TIMES) => TIMES[key][s.settings.extendedTimers ? 1 : 0];

/** Unseen prompts first, never the same type twice running, at most one constraint a game. */
function draw(pool: PoolPrompt[], count: number, used: string[], seed: number): PoolPrompt[] {
  const seen = new Set(used);
  const mixed = shuffle(pool, seededRng(seed)).sort((a, b) => Number(seen.has(a.id)) - Number(seen.has(b.id)));
  const out: PoolPrompt[] = [];
  while (out.length < count && mixed.length) {
    const fits = (p: PoolPrompt) => p.type !== out.at(-1)?.type && !(p.type === "constraint" && out.some((o) => o.type === "constraint"));
    const at = mixed.findIndex(fits);
    out.push(...mixed.splice(Math.max(at, 0), 1));
  }
  return out;
}

function classicRounds(s: RoomState, pool: PoolPrompt[], seed: number): Round[] {
  const multipliers = players(s).length <= 5 ? [1, 2, 2] : [1, 2];
  const normal = draw(pool.filter((p) => !p.final), multipliers.length, s.usedPrompts, seed);
  const last = draw(pool.filter((p) => p.final), 1, s.usedPrompts, seed + 1);
  return [
    ...normal.map((p, i) => ({ promptId: p.id, text: p.text, authorId: null, multiplier: multipliers[i]!, final: false })),
    ...last.map((p) => ({ promptId: p.id, text: p.text, authorId: null, multiplier: 3, final: true })),
  ];
}

/** Every written prompt gets a round. House prompts fill in if too few were written. */
function writtenRounds(s: RoomState, game: Game): Round[] {
  const written = Object.entries(game.written).map(([authorId, text]) => ({ promptId: `by:${authorId}`, text, authorId, multiplier: 1, final: false }));
  const house = draw(game.pool, Math.max(0, MIN_ROUNDS - written.length), s.usedPrompts, game.seed);
  return shuffle([...written, ...house.map((p) => ({ promptId: p.id, text: p.text, authorId: null, multiplier: 1, final: false }))], seededRng(game.seed + 2));
}

function enterRound(s: RoomState, now: number, round: number): RoomState {
  const promptId = s.game!.rounds[round]!.promptId;
  const next = phase(s, now, "prompt", time(s, "prompt"), { round, picks: [], ballots: {}, guesses: {}, result: null, shown: 0 });
  return { ...next, usedPrompts: [...s.usedPrompts, promptId] };
}

function enterReveal(s: RoomState, now: number): RoomState {
  const result = scoreRound(s);
  const tally = addToTally(s.game!.tally, result, currentRound(s.game!).final);
  const next = phase(s, now, "reveal", null, { result, tally, shown: Math.min(1, result.entries.length) });
  return { ...next, deadline: now + time(s, result.entries.length > 1 ? "reveal" : "lastReveal") };
}

/** Moves the show on by one step. Used by the clock and by the VIP's "next". */
function advance(s: RoomState, now: number): Result {
  const ok = (state: RoomState, effects: Effect[] = []): Result => ({ state, effects });
  const game = s.game;
  if (!game) return ok(s);
  switch (s.phase) {
    case "write":
      return ok(enterRound({ ...s, game: { ...game, rounds: writtenRounds(s, game) } }, now, 0));
    case "prompt":
      return ok(phase(s, now, "pick", time(s, currentRound(game).final ? "finalPick" : "pick")));
    case "pick": {
      if (!game.picks.length) return ok(enterReveal(s, now));
      const picks = shuffle(game.picks, seededRng(game.seed + 100 + game.round));
      return ok(phase(s, now, "listen", time(s, "card"), { picks, listen: { song: 0, stage: "card" } }));
    }
    case "listen": {
      const { song, stage } = game.listen;
      if (stage === "card") {
        const { track } = game.picks[song]!;
        const length = Math.min(clipMs(players(s).length, currentRound(game).final), track.durationMs);
        return ok(phase(s, now, "listen", length, { listen: { song, stage: "clip" } }), [
          { type: "play", uri: track.uri, positionMs: clipStartMs(track.durationMs, length) },
        ]);
      }
      const pause: Effect[] = [{ type: "pause" }];
      if (song + 1 < game.picks.length) return ok(phase(s, now, "listen", time(s, "card"), { listen: { song: song + 1, stage: "card" } }), pause);
      if (game.picks.length === 1) return ok(enterReveal(s, now), pause);
      return ok(phase(s, now, "vote", time(s, currentRound(game).final ? "finalVote" : "vote")), pause);
    }
    case "vote":
      return ok(enterReveal(s, now));
    case "reveal": {
      const total = game.result!.entries.length;
      if (game.shown < total) {
        const shown = game.shown + 1;
        return ok(phase(s, now, "reveal", time(s, shown === total ? "lastReveal" : "reveal"), { shown }));
      }
      return ok(phase(s, now, "scores", time(s, "scores")));
    }
    case "scores":
      return ok(game.round + 1 < game.rounds.length ? enterRound(s, now, game.round + 1) : phase(s, now, "winner", null));
    default:
      return ok(s);
  }
}

function everyoneActed(s: RoomState): boolean {
  const here = connectedPlayers(s);
  const game = s.game;
  if (!game || !here.length) return false;
  if (s.phase === "write") return here.every((p) => game.written[p.id] !== undefined);
  if (s.phase === "pick") return here.every((p) => game.picks.some((x) => x.playerId === p.id));
  if (s.phase === "vote") {
    const { authorId } = currentRound(game);
    return here.every(
      (p) =>
        (game.ballots[p.id]?.length ?? 0) >= ballotSize(game, p.id) &&
        (authorId === null || authorId === p.id || game.guesses[p.id] !== undefined),
    );
  }
  return false;
}

/** Ends a phase early, with a short beat, once every connected player is done. */
const settle = (s: RoomState, now: number): RoomState =>
  s.deadline !== null && everyoneActed(s) ? { ...s, deadline: Math.min(s.deadline, now + GRACE_MS) } : s;

const inGame = (s: RoomState) => s.phase !== "lobby";
const expiredSeat = (m: Member, now: number) => m.disconnectedAt !== null && now - m.disconnectedAt >= SEAT_HOLD_MS;
const heirTo = (s: RoomState, members: Member[]) => connectedPlayers({ ...s, members }).find((m) => m.id !== s.vipId);

/** When the shell must send the next `tick`, or null if nothing is pending. */
export function nextDeadline(s: RoomState): number | null {
  const times = s.deadline === null ? [] : [s.deadline];
  for (const m of s.members) {
    if (m.disconnectedAt === null) continue;
    // Mid-game nobody loses a seat; only the VIP role moves on.
    if (!inGame(s) || (m.id === s.vipId && heirTo(s, s.members))) times.push(m.disconnectedAt + SEAT_HOLD_MS);
  }
  return times.length ? Math.min(...times) : null;
}

function tick(s: RoomState, now: number): Result {
  const effects: Effect[] = [];
  let state = s;
  const gone = s.members.filter((m) => expiredSeat(m, now));
  if (gone.length) {
    const members = inGame(s) ? s.members : s.members.filter((m) => !gone.includes(m));
    const vipLeft = gone.some((m) => m.id === s.vipId);
    const heir = heirTo(s, members) ?? members.find((m) => m.role === "player");
    if (!inGame(s) || (vipLeft && heir)) state = { ...s, members, vipId: vipLeft ? (heir?.id ?? null) : s.vipId };
    if (!inGame(s)) effects.push(...gone.map((m): Effect => ({ type: "member_removed", id: m.id })));
  }
  if (state.deadline === null || now < state.deadline) return { state, effects };
  const moved = advance(state, now);
  return { state: moved.state, effects: [...effects, ...moved.effects] };
}

/** Same room, fresh scores. Audience members move up into free seats. */
function backToLobby(s: RoomState, now: number): RoomState {
  let seats = MAX_PLAYERS - players(s).length;
  const members = s.members.map((m) => (m.role === "audience" && m.disconnectedAt === null && seats-- > 0 ? { ...m, role: "player" as const } : m));
  return { ...s, phase: "lobby", phaseStartedAt: now, deadline: null, game: null, members };
}

/** All game rules live here. Pure: no clock, no randomness, no I/O. */
export function reduce(state: RoomState, event: RoomEvent, now: number): Result {
  const fail = (error: RoomError): Result => ({ state, effects: [], error });
  const ok = (next: RoomState, effects: Effect[] = []): Result => ({ state: next, effects });
  const member = "id" in event ? state.members.find((m) => m.id === event.id) : undefined;
  const { game } = state;
  const patch = (disconnectedAt: number | null) => state.members.map((m) => (m === member ? { ...m, disconnectedAt } : m));

  if (event.type === "join") {
    if (!event.name) return fail("name_required");
    const wanted = event.name.toLocaleLowerCase();
    if (state.members.some((m) => m.name.toLocaleLowerCase() === wanted)) return fail("name_taken");
    const seated = state.phase === "lobby" && players(state).length < MAX_PLAYERS;
    if (!seated && audience(state).length >= MAX_AUDIENCE) return fail("room_full");
    const joined: Member = { id: event.id, name: event.name, role: seated ? "player" : "audience", disconnectedAt: null };
    return ok({ ...state, members: [...state.members, joined], vipId: state.vipId ?? (seated ? event.id : null) });
  }
  if (event.type === "tick") return tick(state, now);
  if (event.type === "play_failed") {
    if (!game || state.phase !== "listen" || game.listen.stage !== "clip" || game.picks[game.listen.song]!.track.uri !== event.uri) return ok(state);
    const picks = game.picks.map((p, i) => (i === game.listen.song ? { ...p, failed: true } : p));
    return advance({ ...state, game: { ...game, picks } }, now);
  }
  if (!member) return fail("not_found");
  const isVip = member.id === state.vipId;

  switch (event.type) {
    case "disconnect":
      return member.disconnectedAt === null ? ok(settle({ ...state, members: patch(now) }, now)) : ok(state);
    case "reconnect":
      return ok({ ...state, members: patch(null) });
    case "settings":
      if (!isVip) return fail("not_vip");
      if (state.phase !== "lobby") return fail("wrong_phase");
      return ok({ ...state, settings: event.settings });
    case "start": {
      if (state.phase !== "lobby") return fail("wrong_phase");
      if (!isVip) return fail("not_vip");
      if (!canStart(state)) return fail("not_enough_players");
      const pool = event.pool.filter((p) => p.pack === state.settings.pack);
      const fresh: Game = {
        seed: event.seed, pool, written: {}, rounds: [], round: 0, picks: [], listen: { song: 0, stage: "card" }, ballots: {}, guesses: {},
        result: null, shown: 0,
        tally: Object.fromEntries(players(state).map((p) => [p.id, { score: 0, finalPoints: 0, votes: 0, sweeps: 0 }])),
      };
      const started = { ...state, game: fresh };
      if (state.settings.mode === "player_prompts") return ok(phase(started, now, "write", time(state, "write")));
      return ok(enterRound({ ...started, game: { ...fresh, rounds: classicRounds(state, pool, event.seed) } }, now, 0));
    }
    case "write":
      if (!game || state.phase !== "write") return fail("wrong_phase");
      if (member.role !== "player") return fail("players_only");
      if (!event.text) return fail("prompt_required");
      return ok(settle({ ...state, game: { ...game, written: { ...game.written, [member.id]: event.text } } }, now));
    case "pick": {
      if (!game || state.phase !== "pick") return fail("wrong_phase");
      if (member.role !== "player") return fail("players_only");
      if (game.picks.some((p) => p.playerId === member.id)) return fail("already_picked");
      if (state.settings.pack === "family" && event.track.explicit) return fail("explicit");
      if (game.picks.some((p) => sameSong(p.track, event.track))) return fail("jinx");
      return ok(settle({ ...state, game: { ...game, picks: [...game.picks, { playerId: member.id, track: event.track, failed: false }] } }, now));
    }
    case "vote":
      if (!game || state.phase !== "vote") return fail("wrong_phase");
      if (!validBallot(game, member.id, event.songs)) return fail("bad_vote");
      return ok(settle({ ...state, game: { ...game, ballots: { ...game.ballots, [member.id]: event.songs } } }, now));
    case "guess": {
      if (!game || state.phase !== "vote") return fail("wrong_phase");
      if (member.role !== "player") return fail("players_only");
      const { authorId } = currentRound(game);
      const suspect = players(state).some((p) => p.id === event.authorId);
      if (authorId === null || authorId === member.id || event.authorId === member.id || !suspect) return fail("bad_guess");
      return ok(settle({ ...state, game: { ...game, guesses: { ...game.guesses, [member.id]: event.authorId } } }, now));
    }
    case "next":
      if (!isVip) return fail("not_vip");
      if (!["prompt", "listen", "reveal", "scores"].includes(state.phase)) return fail("wrong_phase");
      if (state.phase === "listen" && (game!.listen.stage === "card" || now - state.phaseStartedAt < SKIP_CLIP_AFTER_MS)) return fail("too_soon");
      return advance(state, now);
    case "again":
      if (!isVip) return fail("not_vip");
      if (state.phase !== "winner") return fail("wrong_phase");
      return ok(backToLobby(state, now));
  }
}
