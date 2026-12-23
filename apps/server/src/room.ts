import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  audience, canStart, initialRoom, MAX_PLAYERS, MIN_PLAYERS, nextDeadline, players, reduce,
  type RoomError, type RoomEvent, type RoomState,
} from "@tracklash/core";
import { MAX_NAME_LENGTH, type RoomView, type Session } from "@tracklash/protocol";
import type { Clock } from "./clock.ts";
import { sanitizeUserText } from "./vendor/matah.ts";

export const TV = "tv";

/** How the room reaches a connected screen. */
export interface Connection {
  snapshot(view: RoomView): void;
  replaced(): void;
  ended(): void;
}

const hash = (token: string) => createHash("sha256").update(token).digest();

/** Imperative shell around the pure rules: seats, tokens, timers and broadcasting for one room. */
export class Room {
  private state: RoomState = initialRoom();
  private connections = new Map<string, Connection>();
  /** Only hashes are kept. Tokens last as long as the seat, so a lost reply can't lock a phone out. */
  private tokens = new Map<string, Buffer>();
  private cancelTimer: (() => void) | null = null;
  /** When the last screen left, or null while anyone is connected. */
  emptySince: number | null;

  constructor(readonly code: string, private clock: Clock) {
    this.emptySince = clock.now();
  }

  openTv(connection: Connection): Session {
    const session = this.issue(TV);
    this.attach(TV, connection);
    return session;
  }

  join(rawName: string, connection: Connection): { id: string; session: Session } | { error: RoomError } {
    const id = randomUUID();
    const error = this.apply({ type: "join", id, name: sanitizeUserText(rawName, MAX_NAME_LENGTH) });
    if (error) return { error };
    const session = this.issue(id);
    this.attach(id, connection);
    return { id, session };
  }

  /** Returns the seat id the token belongs to, or null. */
  resume(token: string, connection: Connection, kind: "tv" | "player"): string | null {
    const candidate = hash(token);
    for (const [id, expected] of this.tokens) {
      if ((id === TV) !== (kind === "tv") || !timingSafeEqual(candidate, expected)) continue;
      const previous = this.connections.get(id);
      if (previous && previous !== connection) previous.replaced();
      if (id !== TV) this.apply({ type: "reconnect", id });
      this.attach(id, connection);
      return id;
    }
    return null;
  }

  start(id: string): RoomError | undefined {
    const error = this.apply({ type: "start", id });
    if (!error) this.broadcast();
    return error;
  }

  /** Ignores a stale connection that has already been replaced. */
  drop(id: string, connection: Connection): void {
    if (this.connections.get(id) !== connection) return;
    this.connections.delete(id);
    if (this.connections.size === 0) this.emptySince = this.clock.now();
    if (id !== TV) this.apply({ type: "disconnect", id });
    this.broadcast();
  }

  close(): void {
    this.cancelTimer?.();
    for (const c of this.connections.values()) c.ended();
    this.connections.clear();
  }

  private issue(id: string): Session {
    const token = randomBytes(32).toString("base64url");
    this.tokens.set(id, hash(token));
    return { code: this.code, token };
  }

  private attach(id: string, connection: Connection): void {
    this.connections.set(id, connection);
    this.emptySince = null;
    this.broadcast();
  }

  private apply(event: RoomEvent): RoomError | undefined {
    const { state, effects, error } = reduce(this.state, event, this.clock.now());
    if (error) return error;
    this.state = state;
    for (const effect of effects) this.tokens.delete(effect.id);
    this.cancelTimer?.();
    this.cancelTimer = null;
    const deadline = nextDeadline(state);
    if (deadline !== null) {
      this.cancelTimer = this.clock.after(Math.max(0, deadline - this.clock.now()), () => {
        this.apply({ type: "tick" });
        this.broadcast();
      });
    }
    return undefined;
  }

  private broadcast(): void {
    const s = this.state;
    const view: RoomView = {
      code: this.code,
      phase: s.phase,
      players: players(s).map((m) => ({ id: m.id, name: m.name, isVip: m.id === s.vipId, connected: m.disconnectedAt === null })),
      audienceCount: audience(s).length,
      minPlayers: MIN_PLAYERS,
      maxPlayers: MAX_PLAYERS,
      canStart: canStart(s),
    };
    for (const [id, connection] of this.connections) {
      const me = s.members.find((m) => m.id === id);
      connection.snapshot(me ? { ...view, you: { id, name: me.name, role: me.role, isVip: id === s.vipId } } : view);
    }
  }
}
