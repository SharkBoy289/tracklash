import { startOf, sameSong, type Track } from "./music.ts";
import { seededRng, shuffle } from "./rng.ts";
import { addToTally, bonusPoints, scoreRound, validBallot } from "./scoring.ts";
import {
  audience, ballotSize, bonusAnswered, bonusFavorite, canStart, cases, connectedPlayers, currentRound, duelNow, isSoundPause, MAX_AUDIENCE, MAX_PLAYERS, skipVotes, owes, players, AWAY_MS, BACK_MS, LOBBY_HOLD_MS, SEAT_HOLD_MS,
  EMBLEMS, type Emblem, type Game, type Member, type PoolPrompt, type RoomState, type Round, type Settings, type SoundTrouble,
} from "./state.ts";

export type RoomEvent =
  | { type: "join"; id: string; name: string; bot?: true }
  /** The TV or the VIP takes a bot out. The shell checks who asked. */
  | { type: "remove_bot"; id: string }
  | { type: "disconnect"; id: string }
  | { type: "reconnect"; id: string }
  | { type: "settings"; id: string; settings: Settings }
  | { type: "emblem"; id: string; emblem: Emblem }
  | { type: "start"; id: string; seed: number; pool: PoolPrompt[] }
  | { type: "write"; id: string; text: string }
  | { type: "pick"; id: string; track: Track; startMs?: number; duel?: number }
  /** For people who are done picking: a song for a bonus prompt, and likes for the others' songs. */
  | { type: "bonus"; id: string; prompt: number; track: Track }
  | { type: "like"; id: string; answer: number; on: boolean }
  | { type: "suspect"; id: string; song: number; playerId: string }
  | { type: "vote"; id: string; songs: number[] }
  | { type: "guess"; id: string; authorId: string }
  | { type: "play_failed"; uri: string }
  | { type: "next"; id: string }
  /** One vote to skip the song that is playing. */
  | { type: "skip"; id: string }
  | { type: "again"; id: string }
  /** The same from the TV, whose viewers may have no phone left in the game. Only once the winner is known. */
  | { type: "tv_again" }
  /** The song came out of the speakers this long after it was asked for. */
  | { type: "play_started"; uri: string; lateMs: number }
  /** From the server itself, never from a phone. */
  | { type: "sound_lost"; why: SoundTrouble }
  | { type: "sound_back" }
  | { type: "pause"; id: string }
  | { type: "resume"; id: string }
  | { type: "kick"; id: string; targetId: string }
  | { type: "tick" };

export type RoomError =
  | "name_required" | "name_taken" | "emblem_taken" | "room_full" | "not_vip" | "not_enough_players" | "not_found" | "wrong_phase"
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

const GRACE_MS = 1_000;
const SKIP_CLIP_AFTER_MS = 3_000;
const AUTHOR_MS = 2_000;
const MIN_ROUNDS = 3;
const BONUS_PROMPTS = 6;
const FAVORITE_MS = 2_500;
const MAX_LATE_MS = 10_000;

/** Screens to read: normal, and slow. */
const SCREENS = {
  prompt: [4_000, 8_000],
  card: [2_000, 5_000],
  duelCard: [5_000, 9_000],
  reveal: [3_000, 6_000],
  openingActs: [3_500, 7_000],
  lastReveal: [5_000, 10_000],
  scores: [5_000, 12_000],
} as const;
/** Phases that wait for people, as a part of the time the VIP chose. */
const WAITS = {
  write: ["writeSeconds", 1],
  pick: ["pickSeconds", 1],
  finalPick: ["pickSeconds", 1.2],
  duelPick: ["pickSeconds", 1.6],
  vote: ["voteSeconds", 1],
  finalVote: ["voteSeconds", 1.5],
  duelVote: ["voteSeconds", 0.6],
  suspects: ["voteSeconds", 2.25],
} as const;

/** `brief`: the final and duels, where songs come close together. */
export function clipMs(playerCount: number, brief: boolean, seconds: number | null = null): number {
  if (seconds !== null) return Math.round(brief ? (seconds * 2) / 3 : seconds) * 1_000;
  if (brief) return 12_000;
  return playerCount <= 4 ? 20_000 : 15_000;
}

/** How long the songs people are picking right now will play. A shorter song plays to its end. */
export const pickedClipMs = (s: RoomState): number =>
  clipMs(players(s).length, s.game !== null && (currentRound(s.game).final || currentRound(s.game).duels !== undefined), s.settings.clipSeconds);

const phase = (s: RoomState, now: number, name: RoomState["phase"], ms: number | null, game: Partial<Game> = {}): RoomState => ({
  ...s,
  phase: name,
  phaseStartedAt: now,
  deadline: ms === null ? null : now + ms,
  paused: null,
  game: s.game && { ...s.game, ...game },
});
function time(s: RoomState, key: keyof typeof SCREENS | keyof typeof WAITS): number {
  if (key in SCREENS) return SCREENS[key as keyof typeof SCREENS][s.settings.slowScreens ? 1 : 0];
  const [setting, part] = WAITS[key as keyof typeof WAITS];
  return Math.round(s.settings[setting] * part * 1_000);
}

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

/** Everybody meets two rivals each round: the players stand in a ring, and every neighbouring pair shares a prompt. */
function clashRounds(s: RoomState, pool: PoolPrompt[], seed: number): Round[] {
  const ids = players(s).map((p) => p.id);
  const count = ids.length <= 4 ? 2 : 1;
  const prompts = draw(pool.filter((p) => !p.final), ids.length * count, s.usedPrompts, seed);
  return Array.from({ length: count }, (_, r) => {
    const ring = shuffle(ids, seededRng(seed + 10 + r));
    const duels = ring.map((id, i) => {
      const { id: promptId, text } = prompts[r * ids.length + i]!;
      return { promptId, text, players: [id, ring[(i + 1) % ring.length]!] as [string, string] };
    });
    return { promptId: `clash:${r}`, text: "Two prompts each. A new rival for each.", authorId: null, multiplier: r + 1, final: false, duels };
  });
}

const normalRounds = (s: RoomState) => (s.settings.rounds !== null ? s.settings.rounds - 1 : players(s).length <= 5 ? 3 : 2);

function classicRounds(s: RoomState, pool: PoolPrompt[], seed: number): Round[] {
  // The first half counts once, the rest double.
  const count = normalRounds(s);
  const multipliers = Array.from({ length: count }, (_, i) => (i < Math.max(1, Math.floor(count / 2)) ? 1 : 2));
  const normal = draw(pool.filter((p) => !p.final), multipliers.length, s.usedPrompts, seed);
  const last = draw(pool.filter((p) => p.final), 1, s.usedPrompts, seed + 1);
  const clash = s.settings.mode === "clash" ? clashRounds(s, pool, seed) : null;
  return [
    ...(clash ?? normal.map((p, i) => ({ promptId: p.id, text: p.text, authorId: null, multiplier: multipliers[i]!, final: false }))),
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
  const { pool, rounds, seed } = s.game!;
  const { promptId, duels } = rounds[round]!;
  const taken = new Set(rounds.flatMap((r) => [r.promptId, ...(r.duels ?? []).map((d) => d.promptId)]));
  const bonus = draw(pool.filter((p) => !p.final && !taken.has(p.id)), BONUS_PROMPTS, s.usedPrompts, seed + 500 + round).map(({ id, text }) => ({ id, text }));
  const next = phase(s, now, "prompt", time(s, "prompt"), { round, picks: [], ballots: {}, guesses: {}, suspects: {}, hand: [], duel: -1, bonus: { prompts: bonus, answers: [] }, result: null, shown: 0, spareMs: null });
  return { ...next, usedPrompts: [...s.usedPrompts, ...(duels ? duels.map((d) => d.promptId) : [promptId])] };
}

/** With three players, a duel has a single judge. When that one is gone, there is nothing to wait for. */
function someoneCanVote(s: RoomState, now: number): boolean {
  const duel = duelNow(s.game!);
  // Somebody whose phone just dropped may be back in time.
  const around = (m: Member) => !m.removed && (m.disconnectedAt === null || now - m.disconnectedAt < AWAY_MS);
  return !duel || players(s).some((m) => around(m) && !duel.players.includes(m.id)) || audience(s).some(around);
}

const enterScores = (s: RoomState, now: number) => phase(s, now, "scores", time(s, "scores") + (bonusFavorite(s.game!) ? FAVORITE_MS : 0));

/** The bonus prompts end together with the picking. Nobody sees these points before the next scoreboard. */
function payBonus(s: RoomState): RoomState {
  const tally = { ...s.game!.tally };
  for (const [id, points] of Object.entries(bonusPoints(s.game!))) if (tally[id]) tally[id] = { ...tally[id], score: tally[id].score + points };
  return { ...s, game: { ...s.game!, tally } };
}

/** Moves to the next duel that has a song, or to the scores. */
function enterDuel(s: RoomState, now: number, from: number): RoomState {
  const { hand, seed, round } = s.game!;
  const { duels } = currentRound(s.game!);
  const duel = duels!.findIndex((_, i) => i >= from && hand.some((p) => p.duel === i));
  if (duel < 0) return enterScores(s, now);
  const picks = shuffle(hand.filter((p) => p.duel === duel), seededRng(seed + 1000 * (round + 1) + duel));
  return phase(s, now, "listen", time(s, "duelCard"), { duel, picks, listen: { song: 0, stage: "card" }, ballots: {}, result: null, shown: 0, ...(from > 0 && { spareMs: null }) });
}

/** The last card also shows who wrote the prompt, which needs a moment of its own. */
const lastRevealMs = (s: RoomState) => time(s, "lastReveal") + (currentRound(s.game!).authorId === null ? 0 : AUTHOR_MS);

function enterReveal(s: RoomState, now: number): RoomState {
  const result = scoreRound(s);
  const tally = addToTally(s.game!.tally, result, currentRound(s.game!).final);
  const { picks, round } = s.game!;
  const played = result.entries.map((e) => ({ round: round + 1, track: picks[e.song]!.track, playerId: e.playerId, votes: e.votes.length, points: e.points, failed: picks[e.song]!.failed, fooled: e.fooled?.length ?? 0 }));
  // Songs without a single point share one card. One by one, that gets long and a little cruel.
  const total = result.entries.length;
  const silent = s.settings.mode === "who" ? 0 : result.entries.filter((e) => e.points === 0).length;
  const shown = Math.min(Math.max(1, silent), total);
  const next = phase(s, now, "reveal", null, { result, tally, shown, played: [...s.game!.played, ...played] });
  return { ...next, deadline: now + (shown === total ? lastRevealMs(s) : time(s, silent > 1 ? "openingActs" : "reveal")) };
}

const clipLength = (s: RoomState, song: number) =>
  Math.min(clipMs(players(s).length, duelNow(s.game!) !== undefined || currentRound(s.game!).final, s.settings.clipSeconds), s.game!.picks[song]!.track.durationMs);

function playSong(s: RoomState, song: number, elapsedMs: number): Effect {
  const { track, startMs } = s.game!.picks[song]!;
  return { type: "play", uri: track.uri, positionMs: startOf(track, clipLength(s, song), startMs) + elapsedMs };
}

const inClip = (s: RoomState) => s.phase === "listen" && s.game!.listen.stage === "clip";

/** In the last round, nothing plays after the songs are over. */
const songsAhead = (s: RoomState) => s.game !== null && (!["vote", "reveal", "scores"].includes(s.phase) || s.game.round + 1 < s.game.rounds.length);

function loseSound(s: RoomState, why: SoundTrouble, now: number): Result {
  if (isSoundPause(s.paused)) return { state: { ...s, paused: { ...s.paused!, reason: why, backAt: null } }, effects: [] };
  // A pause for another reason waits for the VIP, whatever the speakers do.
  if (s.deadline === null || (why === "speaker" && !songsAhead(s))) return { state: s, effects: [] };
  // Nobody knows how much of the song was heard, so it gets its whole clip again.
  const paused = inClip(s)
    ? { reason: why, elapsedMs: 0, leftMs: clipLength(s, s.game!.listen.song), backAt: null }
    : { reason: why, elapsedMs: now - s.phaseStartedAt, leftMs: Math.max(0, s.deadline - now), backAt: null };
  return { state: { ...s, deadline: null, paused }, effects: inClip(s) ? [{ type: "pause" }] : [] };
}

/** Ends the song once enough people want that. Every song gets its first seconds. */
function skipIfWanted(s: RoomState, now: number): RoomState {
  if (!inClip(s) || s.deadline === null) return s;
  const { votes, needed } = skipVotes(s);
  return votes < needed ? s : { ...s, deadline: Math.min(s.deadline, Math.max(now, s.phaseStartedAt + SKIP_CLIP_AFTER_MS)) };
}

/** Ends a pause: the clock and the song go on from where they were held. */
function carryOn(s: RoomState, now: number): Result {
  const { elapsedMs, leftMs } = s.paused!;
  // Phases that wait for people get their whole time back; somebody may have returned during the pause.
  const full = waitMs(s);
  const on = settle({ ...s, paused: null, phaseStartedAt: now - elapsedMs, deadline: now + (full === null ? leftMs : Math.max(0, full - elapsedMs)) }, now);
  return { state: skipIfWanted(on, now), effects: inClip(s) ? [playSong(s, s.game!.listen.song, elapsedMs)] : [] };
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
      return ok(phase(s, now, "pick", time(s, pickTime(game))));
    case "pick": {
      const paid = payBonus(s);
      if (currentRound(game).duels && game.hand.length) return ok(enterDuel(paid, now, 0));
      if (!game.picks.length) return ok(enterReveal(paid, now));
      const picks = shuffle(game.picks, seededRng(game.seed + 100 + game.round));
      return ok(phase(paid, now, "listen", time(s, "card"), { picks, listen: { song: 0, stage: "card" } }));
    }
    case "listen": {
      const { song, stage } = game.listen;
      if (stage === "card") {
        return ok(phase(s, now, "listen", clipLength(s, song), { listen: { song, stage: "clip" }, skips: [] }), [playSong(s, song, 0)]);
      }
      const pause: Effect[] = [{ type: "pause" }];
      if (song + 1 < game.picks.length) return ok(phase(s, now, "listen", time(s, "card"), { listen: { song: song + 1, stage: "card" } }), pause);
      if (game.picks.length === 1 || !someoneCanVote(s, now)) return ok(enterReveal(s, now), pause);
      return ok(phase(s, now, "vote", time(s, voteTime(s))), pause);
    }
    case "vote":
      return ok(enterReveal(s, now));
    case "reveal": {
      const total = game.result!.entries.length;
      if (game.shown < total) {
        const shown = game.shown + 1;
        return ok(phase(s, now, "reveal", shown === total ? lastRevealMs(s) : time(s, "reveal"), { shown }));
      }
      if (currentRound(game).duels) return ok(enterDuel(s, now, game.duel + 1));
      return ok(enterScores(s, now));
    }
    case "scores":
      return ok(game.round + 1 < game.rounds.length ? enterRound(s, now, game.round + 1) : phase(s, now, "winner", null));
    default:
      return ok(s);
  }
}

/** Has this player finished what the phase asks of them? */
export function acted(s: RoomState, id: string): boolean {
  const game = s.game!;
  if (s.phase === "write") return game.written[id] !== undefined;
  if (s.phase === "pick") return currentRound(game).duels ? !owes(game, id).length : game.picks.some((x) => x.playerId === id);
  if (s.phase !== "vote") return false;
  if (s.settings.mode === "who") return cases(game, id).every((song) => game.suspects[id]?.[song] !== undefined);
  const { authorId } = currentRound(game);
  return (game.ballots[id]?.length ?? 0) >= ballotSize(game, id) && (authorId === null || authorId === id || game.guesses[id] !== undefined);
}

function everyoneActed(s: RoomState): boolean {
  const here = connectedPlayers(s);
  return s.game !== null && here.length > 0 && here.every((p) => acted(s, p.id));
}

/** The VIP may stop waiting once at least half the connected players are done. */
export function canHurry(s: RoomState): boolean {
  if (!s.game || s.paused) return false;
  // The rivals in a duel have nothing to do, so they don't count.
  const rivals = s.phase === "vote" ? duelNow(s.game)?.players : undefined;
  const here = connectedPlayers(s).filter((p) => !rivals?.includes(p.id));
  const done = here.filter((p) => acted(s, p.id)).length;
  return done > 0 && done * 2 >= here.length;
}

const pickTime = (g: Game) => (currentRound(g).duels ? "duelPick" : currentRound(g).final ? "finalPick" : "pick");
const voteTime = (s: RoomState) => (s.settings.mode === "who" ? "suspects" : duelNow(s.game!) ? "duelVote" : currentRound(s.game!).final ? "finalVote" : "vote");

/** How long the phases that wait for people last, or null for the others. */
function waitMs(s: RoomState): number | null {
  if (!s.game) return null;
  if (s.phase === "write") return time(s, "write");
  if (s.phase === "pick") return time(s, pickTime(s.game));
  if (s.phase === "vote") return time(s, voteTime(s));
  return null;
}

/** Ends a phase early, with a short beat, once every connected player is done and nobody is only briefly away. */
function settle(s: RoomState, now: number): RoomState {
  if (s.deadline === null || !everyoneActed(s)) return s;
  const back = players(s).filter((m) => !m.removed && m.disconnectedAt !== null && !acted(s, m.id)).map((m) => m.disconnectedAt! + AWAY_MS);
  const spareMs = s.phase === "pick" && !back.length ? s.deadline - now : null;
  return { ...s, deadline: Math.min(s.deadline, Math.max(now, ...back) + GRACE_MS), game: { ...s.game!, spareMs: s.game!.spareMs ?? spareMs } };
}
/** Somebody who still has something to do came back, so nobody rushes them. */
function unhurry(s: RoomState, id: string): RoomState {
  const ms = waitMs(s);
  if (s.deadline === null || ms === null || acted(s, id) || !players(s).some((p) => p.id === id)) return s;
  return { ...s, deadline: s.phaseStartedAt + ms };
}

const inGame = (s: RoomState) => s.phase !== "lobby";
const awayFor = (m: Member, now: number, ms: number) => m.disconnectedAt !== null && now - m.disconnectedAt >= ms;
const heirTo = (s: RoomState, members: Member[]) => connectedPlayers({ ...s, members }).find((m) => m.id !== s.vipId && !m.bot);

/** When the shell must send the next `tick`, or null if nothing is pending. */
export function nextDeadline(s: RoomState): number | null {
  const times = [s.deadline, s.paused?.backAt ?? null].filter((t) => t !== null);
  for (const m of s.members) {
    if (m.disconnectedAt === null) continue;
    // Mid-game nobody loses a seat; only the VIP role moves on.
    if (m.id === s.vipId && heirTo(s, s.members)) times.push(m.disconnectedAt + SEAT_HOLD_MS);
    if (!inGame(s)) times.push(m.disconnectedAt + LOBBY_HOLD_MS);
  }
  return times.length ? Math.min(...times) : null;
}

function tick(s: RoomState, now: number): Result {
  const effects: Effect[] = [];
  let state = s;
  const gone = inGame(s) ? [] : s.members.filter((m) => awayFor(m, now, LOBBY_HOLD_MS));
  const members = s.members.filter((m) => !gone.includes(m));
  const vip = s.members.find((m) => m.id === s.vipId);
  if (vip && awayFor(vip, now, SEAT_HOLD_MS)) {
    const heir = heirTo(s, members) ?? (gone.includes(vip) ? members.find((m) => m.role === "player" && !m.bot) : vip);
    state = { ...s, vipId: heir?.id ?? null };
  }
  if (gone.length) {
    state = { ...state, members };
    effects.push(...gone.map((m): Effect => ({ type: "member_removed", id: m.id })));
  }
  if (state.paused?.backAt != null && now >= state.paused.backAt) {
    const on = carryOn(state, now);
    return { state: on.state, effects: [...effects, ...on.effects] };
  }
  if (state.deadline === null || now < state.deadline) return { state, effects };
  const moved = advance(state, now);
  return { state: moved.state, effects: [...effects, ...moved.effects] };
}

/** Everybody at the table gets an emblem. Where the search starts depends on the person, so rooms don't all look the same. */
function dealEmblems(members: Member[]): Member[] {
  const taken = new Set(members.map((m) => m.emblem));
  return members.map((m) => {
    if (m.role !== "player" || m.emblem) return m;
    const start = [...m.id].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
    const emblem = EMBLEMS.map((_, i) => EMBLEMS[(start + i) % EMBLEMS.length]!).find((e) => !taken.has(e))!;
    taken.add(emblem);
    return { ...m, emblem };
  });
}

/** Same room, fresh scores. Audience members move up into free seats. */
function backToLobby(s: RoomState, now: number): RoomState {
  const staying = s.members.filter((m) => !m.removed);
  const seats = MAX_PLAYERS - staying.filter((m) => m.role === "player").length;
  // People looking at their phone go first, but a locked phone is no reason to miss the next game.
  const watching = staying.filter((m) => m.role === "audience").sort((a, b) => Number(a.disconnectedAt !== null) - Number(b.disconnectedAt !== null));
  const upNext = new Set(watching.slice(0, seats));
  const members = dealEmblems(staying.map((m) => (upNext.has(m) ? { ...m, role: "player" as const } : m)));
  return { ...s, phase: "lobby", phaseStartedAt: now, deadline: null, paused: null, game: null, members };
}

function takeOut(s: RoomState, target: Member, now: number): Result {
  const effects: Effect[] = [{ type: "member_removed", id: target.id }];
  // Mid-game their song and votes still count, so nobody else's round changes under them.
  if (inGame(s) && target.role === "player") {
    const members = s.members.map((m) => (m === target ? { ...m, disconnectedAt: m.disconnectedAt ?? now, removed: true as const } : m));
    return { state: skipIfWanted(settle({ ...s, members }, now), now), effects };
  }
  const ballots = Object.fromEntries(Object.entries(s.game?.ballots ?? {}).filter(([id]) => id !== target.id));
  return { state: skipIfWanted({ ...s, members: s.members.filter((m) => m !== target), game: s.game && { ...s.game, ballots } }, now), effects };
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
    const full = players(state).length >= MAX_PLAYERS;
    if (event.bot && (state.phase !== "lobby" || full)) return fail(full ? "room_full" : "wrong_phase");
    // A person always gets a bot's seat.
    const giveWay = state.phase === "lobby" && full ? players(state).findLast((m) => m.bot) : undefined;
    const seated = state.phase === "lobby" && (!full || giveWay !== undefined);
    if (!seated && audience(state).length >= MAX_AUDIENCE) return fail("room_full");
    const joined: Member = { id: event.id, name: event.name, role: seated ? "player" : "audience", disconnectedAt: null, ...(event.bot && { bot: true }) };
    const members = dealEmblems(giveWay ? state.members.map((m) => (m === giveWay ? joined : m)) : [...state.members, joined]);
    return ok({ ...state, members, vipId: state.vipId ?? (seated && !event.bot ? event.id : null) }, giveWay ? [{ type: "member_removed", id: giveWay.id }] : []);
  }
  if (event.type === "tick") return tick(state, now);
  if (event.type === "sound_lost") return loseSound(state, event.why, now);
  if (event.type === "sound_back") return isSoundPause(state.paused) ? ok({ ...state, paused: { ...state.paused!, backAt: now + BACK_MS } }) : ok(state);
  if (event.type === "tv_again") return state.phase === "winner" ? ok(backToLobby(state, now)) : fail("wrong_phase");
  if (event.type === "play_started") {
    if (!game || !inClip(state) || state.deadline === null || game.picks[game.listen.song]!.track.uri !== event.uri) return ok(state);
    // Spotify's delay must not eat into the clip.
    const late = Math.min(event.lateMs, MAX_LATE_MS);
    return ok({ ...state, phaseStartedAt: state.phaseStartedAt + late, deadline: state.deadline + late });
  }
  if (event.type === "play_failed") {
    if (!game || !inClip(state) || state.paused || game.picks[game.listen.song]!.track.uri !== event.uri) return ok(state);
    // One dead song is bad luck and gets skipped. Two in a row means the speakers are the problem, so wait for a human.
    if (game.picks[game.listen.song - 1]?.failed) {
      return ok({ ...state, deadline: null, paused: { reason: "music", elapsedMs: 0, leftMs: clipLength(state, game.listen.song), backAt: null } });
    }
    const picks = game.picks.map((p, i) => (i === game.listen.song ? { ...p, failed: true } : p));
    return advance({ ...state, game: { ...game, picks } }, now);
  }
  if (!member) return fail("not_found");
  const isVip = member.id === state.vipId;

  switch (event.type) {
    case "disconnect":
      return member.disconnectedAt === null ? ok(skipIfWanted(settle({ ...state, members: patch(now) }, now), now)) : ok(state);
    case "reconnect":
      return ok(unhurry({ ...state, members: patch(null) }, member.id));
    case "settings":
      if (!isVip) return fail("not_vip");
      if (state.phase !== "lobby") return fail("wrong_phase");
      return ok({ ...state, settings: event.settings });
    case "emblem": {
      if (state.phase !== "lobby") return fail("wrong_phase");
      if (member.role !== "player") return fail("players_only");
      const owner = players(state).find((m) => m.emblem === event.emblem && m !== member);
      if (owner && !owner.bot) return fail("emblem_taken");
      // A bot never minds trading.
      return ok({ ...state, members: state.members.map((m) => (m === member ? { ...m, emblem: event.emblem } : m === owner ? { ...m, emblem: member.emblem } : m)) });
    }
    case "start": {
      if (state.phase !== "lobby") return fail("wrong_phase");
      if (!isVip) return fail("not_vip");
      if (!canStart(state)) return fail("not_enough_players");
      const inPack = event.pool.filter((p) => (state.settings.pack === "mix" ? p.pack !== "spicy" : p.pack === state.settings.pack));
      // Guessing who picked a song is only fun when the song says something about them.
      const personal = inPack.filter((p) => p.type === "personal");
      const unseen = personal.filter((p) => !state.usedPrompts.includes(p.id));
      const enough = unseen.some((p) => p.final) && unseen.filter((p) => !p.final).length >= Math.max(MIN_ROUNDS, normalRounds(state));
      const pool = state.settings.mode === "who" && enough ? personal : inPack;
      const fresh: Game = {
        seed: event.seed, pool, written: {}, rounds: [], round: 0, picks: [], listen: { song: 0, stage: "card" }, skips: [], ballots: {}, guesses: {}, suspects: {}, hand: [], duel: -1, bonus: { prompts: [], answers: [] },
        result: null, shown: 0, played: [], spareMs: null,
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
      const { duels } = currentRound(game);
      const duel = duels && (event.duel ?? owes(game, member.id)[0] ?? -1);
      if (duel === undefined ? game.picks.some((p) => p.playerId === member.id) : !owes(game, member.id).includes(duel)) return fail("already_picked");
      const rivals = duels ? game.hand.filter((p) => p.duel === duel) : game.picks;
      if (!state.settings.explicit && event.track.explicit) return fail("explicit");
      if (rivals.some((p) => sameSong(p.track, event.track))) return fail("jinx");
      const pick = { playerId: member.id, track: event.track, startMs: event.startMs, failed: false, duel };
      if (duels) return ok(settle({ ...state, game: { ...game, hand: [...game.hand, pick] } }, now));
      return ok(settle({ ...state, game: { ...game, picks: [...game.picks, pick] } }, now));
    }
    case "vote":
      if (!game || state.phase !== "vote" || state.settings.mode === "who") return fail("wrong_phase");
      if (!validBallot(game, member.id, event.songs)) return fail("bad_vote");
      return ok(settle({ ...state, game: { ...game, ballots: { ...game.ballots, [member.id]: event.songs } } }, now));
    case "bonus": {
      if (!game || state.phase !== "pick") return fail("wrong_phase");
      if (member.role !== "player") return fail("players_only");
      // The real song comes first.
      if (!acted(state, member.id)) return fail("too_soon");
      const next = bonusAnswered(game, member.id);
      if (event.prompt < next) return fail("already_picked");
      if (event.prompt !== next || !game.bonus.prompts[next]) return fail("not_found");
      if (!state.settings.explicit && event.track.explicit) return fail("explicit");
      const { id } = game.bonus.prompts[next];
      const usedPrompts = state.usedPrompts.includes(id) ? state.usedPrompts : [...state.usedPrompts, id];
      const answer = { playerId: member.id, prompt: next, track: event.track, likes: [] };
      return ok({ ...state, usedPrompts, game: { ...game, bonus: { ...game.bonus, answers: [...game.bonus.answers, answer] } } });
    }
    case "like": {
      if (!game || state.phase !== "pick") return fail("wrong_phase");
      if (member.role !== "player") return fail("players_only");
      if (!acted(state, member.id)) return fail("too_soon");
      const liked = game.bonus.answers[event.answer];
      if (!liked) return fail("not_found");
      if (liked.playerId === member.id) return fail("bad_vote");
      const others = liked.likes.filter((l) => l !== member.id);
      const answers = game.bonus.answers.map((a) => (a === liked ? { ...a, likes: event.on ? [...others, member.id] : others } : a));
      return ok({ ...state, game: { ...game, bonus: { ...game.bonus, answers } } });
    }
    case "suspect": {
      if (!game || state.phase !== "vote" || state.settings.mode !== "who") return fail("wrong_phase");
      if (member.role !== "player") return fail("players_only");
      if (!cases(game, member.id).includes(event.song) || event.playerId === member.id || !players(state).some((p) => p.id === event.playerId)) return fail("bad_guess");
      const mine = { ...game.suspects[member.id], [event.song]: event.playerId };
      return ok(settle({ ...state, game: { ...game, suspects: { ...game.suspects, [member.id]: mine } } }, now));
    }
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
      if (state.paused) {
        if (!inClip(state)) return fail("wrong_phase");
        const picks = game!.picks.map((p, i) => (i === game!.listen.song && state.paused!.reason === "music" ? { ...p, failed: true } : p));
        return advance({ ...state, game: { ...game!, picks } }, now);
      }
      if (["write", "pick", "vote"].includes(state.phase)) return canHurry(state) ? advance(state, now) : fail("too_soon");
      if (!["prompt", "listen", "reveal", "scores"].includes(state.phase)) return fail("wrong_phase");
      if (state.phase === "listen" && (game!.listen.stage === "card" || now - state.phaseStartedAt < SKIP_CLIP_AFTER_MS)) return fail("too_soon");
      return advance(state, now);
    case "skip":
      if (!game || !inClip(state) || state.paused) return fail("wrong_phase");
      if (game.skips.includes(member.id)) return ok(state);
      return ok(skipIfWanted({ ...state, game: { ...game, skips: [...game.skips, member.id] } }, now));
    case "again":
      if (!isVip) return fail("not_vip");
      if (state.phase === "lobby") return fail("wrong_phase");
      return ok(backToLobby(state, now), inClip(state) && !state.paused ? [{ type: "pause" }] : []);
    case "pause":
      if (!isVip) return fail("not_vip");
      // Now it waits for the VIP, even when the sound comes back.
      if (isSoundPause(state.paused)) return ok({ ...state, paused: { ...state.paused!, reason: "vip", backAt: null } });
      if (state.deadline === null) return fail("wrong_phase");
      return ok(
        { ...state, deadline: null, paused: { reason: "vip", elapsedMs: now - state.phaseStartedAt, leftMs: Math.max(0, state.deadline - now), backAt: null } },
        inClip(state) ? [{ type: "pause" }] : [],
      );
    case "resume":
      if (!isVip) return fail("not_vip");
      return state.paused ? carryOn(state, now) : fail("wrong_phase");
    case "kick": {
      if (!isVip) return fail("not_vip");
      const target = state.members.find((m) => m.id === event.targetId);
      if (!target || target === member || target.removed) return fail("not_found");
      return takeOut(state, target, now);
    }
    case "remove_bot":
      return member.bot && !member.removed ? takeOut(state, member, now) : fail("not_found");
  }
}
