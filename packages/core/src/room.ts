export const MIN_PLAYERS = 3;
export const MAX_PLAYERS = 8;
export const MAX_AUDIENCE = 50;
export const SEAT_HOLD_MS = 120_000;

export type Role = "player" | "audience";
export type Phase = "lobby" | "started";

export interface Member {
  id: string;
  name: string;
  role: Role;
  /** null while connected; otherwise when the phone dropped. */
  disconnectedAt: number | null;
}

export interface RoomState {
  phase: Phase;
  /** Join order. */
  members: Member[];
  vipId: string | null;
}

export type RoomEvent =
  | { type: "join"; id: string; name: string }
  | { type: "disconnect"; id: string }
  | { type: "reconnect"; id: string }
  | { type: "start"; id: string }
  | { type: "tick" };

export type RoomError = "name_required" | "name_taken" | "room_full" | "not_vip" | "not_enough_players" | "already_started" | "not_found";

export type Effect = { type: "member_removed"; id: string };

export interface Result {
  state: RoomState;
  effects: Effect[];
  error?: RoomError;
}

export const initialRoom = (): RoomState => ({ phase: "lobby", members: [], vipId: null });

export const players = (s: RoomState) => s.members.filter((m) => m.role === "player");
export const audience = (s: RoomState) => s.members.filter((m) => m.role === "audience");
const connectedPlayers = (s: RoomState) => players(s).filter((m) => m.disconnectedAt === null);
export const canStart = (s: RoomState) => s.phase === "lobby" && connectedPlayers(s).length >= MIN_PLAYERS;

/** When the shell must send the next `tick`, or null if nothing is pending. */
export function nextDeadline(s: RoomState): number | null {
  const times = s.members.flatMap((m) => (m.disconnectedAt === null ? [] : [m.disconnectedAt + SEAT_HOLD_MS]));
  return times.length ? Math.min(...times) : null;
}

/** All game rules live here. Pure: no clock, no randomness, no I/O. */
export function reduce(state: RoomState, event: RoomEvent, now: number): Result {
  const fail = (error: RoomError): Result => ({ state, effects: [], error });
  const ok = (next: RoomState, effects: Effect[] = []): Result => ({ state: next, effects });
  const patch = (id: string, change: Partial<Member>) =>
    state.members.map((m) => (m.id === id ? { ...m, ...change } : m));

  switch (event.type) {
    case "join": {
      if (!event.name) return fail("name_required");
      const wanted = event.name.toLocaleLowerCase();
      if (state.members.some((m) => m.name.toLocaleLowerCase() === wanted)) return fail("name_taken");
      const seated = state.phase === "lobby" && players(state).length < MAX_PLAYERS;
      if (!seated && audience(state).length >= MAX_AUDIENCE) return fail("room_full");
      const member: Member = { id: event.id, name: event.name, role: seated ? "player" : "audience", disconnectedAt: null };
      return ok({ ...state, members: [...state.members, member], vipId: state.vipId ?? (seated ? event.id : null) });
    }
    case "disconnect": {
      const m = state.members.find((x) => x.id === event.id);
      if (!m) return fail("not_found");
      if (m.disconnectedAt !== null) return ok(state);
      return ok({ ...state, members: patch(event.id, { disconnectedAt: now }) });
    }
    case "reconnect": {
      if (!state.members.some((x) => x.id === event.id)) return fail("not_found");
      return ok({ ...state, members: patch(event.id, { disconnectedAt: null }) });
    }
    case "start": {
      if (state.phase !== "lobby") return fail("already_started");
      if (state.vipId !== event.id) return fail("not_vip");
      if (!canStart(state)) return fail("not_enough_players");
      return ok({ ...state, phase: "started" });
    }
    case "tick": {
      const expired = state.members.filter((m) => m.disconnectedAt !== null && now - m.disconnectedAt >= SEAT_HOLD_MS);
      if (!expired.length) return ok(state);
      const members = state.members.filter((m) => !expired.includes(m));
      const next = { ...state, members };
      const vipStays = members.some((m) => m.id === state.vipId);
      const heir = connectedPlayers(next)[0] ?? players(next)[0];
      return ok(
        { ...next, vipId: vipStays ? state.vipId : (heir?.id ?? null) },
        expired.map((m) => ({ type: "member_removed", id: m.id })),
      );
    }
  }
}
