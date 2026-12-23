import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { initialRoom, nextDeadline, reduce, type RoomError, type RoomEvent, type RoomState } from "@tracklash/core";
import { MAX_NAME_LENGTH, type RoomView, type Session } from "@tracklash/protocol";
import type { Clock } from "./clock.ts";
import type { Jukebox } from "./jukebox.ts";
import { sanitizeUserText } from "./vendor/matah.ts";
import { viewFor } from "./view.ts";

export const TV = "tv";

/** How the room reaches a connected screen. */
export interface Connection {
  snapshot(view: RoomView): void;
  replaced(): void;
  removed(): void;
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
  private closed = false;
  /** When the last screen left, or null while anyone is connected. */
  emptySince: number | null;

  constructor(readonly code: string, private clock: Clock, private jukebox: Jukebox) {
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

  act(event: RoomEvent): RoomError | undefined {
    const error = this.apply(event);
    if (!error) this.broadcast();
    return error;
  }

  /** True while a game with somebody watching needs the speakers. */
  get playing(): boolean {
    return !["lobby", "winner"].includes(this.state.phase) && this.emptySince === null && !this.closed;
  }

  get allowsExplicit(): boolean {
    return this.state.settings.pack === "spicy";
  }
  /** Phones can only search while picking, so an idle room can't use up the music service's quota. */
  canSearch(id: string): boolean {
    return this.state.phase === "pick" && this.state.members.some((m) => m.id === id && m.role === "player");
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
    this.closed = true;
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
    if (this.closed) return undefined;
    this.state = state;
    for (const effect of effects) {
      if (effect.type === "member_removed") {
        this.tokens.delete(effect.id);
        const connection = this.connections.get(effect.id);
        this.connections.delete(effect.id);
        connection?.removed();
      }
      else if (effect.type === "pause") this.jukebox.pause().catch((e) => console.error("pause failed", e));
      else {
        this.jukebox.play(effect.uri, effect.positionMs).catch((e) => {
          console.error("play failed", e);
          this.act({ type: "play_failed", uri: effect.uri });
        });
      }
    }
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
    const now = this.clock.now();
    for (const [id, connection] of this.connections) connection.snapshot(viewFor(this.state, this.code, id, now));
  }
}
