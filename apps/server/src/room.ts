import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import { initialRoom, nextDeadline, pickedClipMs, players, wake, reduce, type RoomError, type RoomEvent, type RoomState, type SoundTrouble, type Track } from "@tracklash/core";
import { MAX_NAME_LENGTH, type Reaction, type RoomView, type Session } from "@tracklash/protocol";
import { BOT_NAMES, stepOf, takeTurn, thinkingMs, type Moves } from "./bot-brain.ts";
import type { Clock } from "./clock.ts";
import type { Host } from "./hosts.ts";
import { complain } from "./log.ts";
import { sanitizeUserText } from "./vendor/matah.ts";
import { viewFor } from "./view.ts";

export const TV = "tv";

/** How the room reaches a connected screen. */
export interface Connection {
  snapshot(view: RoomView): void;
  reaction?(reaction: Reaction): void;
  replaced(): void;
  removed(): void;
  ended(): void;
}

/** A room on disk. Seats are kept only as hashes, so the file can't be used to take one. */
export interface SavedRoom {
  code: string;
  host: string;
  state: RoomState;
  seats: [id: string, tokenHash: string][];
}

const hash = (token: string) => createHash("sha256").update(token).digest();

/** Imperative shell around the pure rules: seats, tokens, timers and broadcasting for one room. */
export class Room {
  private state: RoomState = initialRoom();
  private connections = new Map<string, Connection>();
  /** Seats played by the server, each with a way to cancel what it was about to do. */
  private bots = new Map<string, () => void>();
  /** Only hashes are kept. Tokens last as long as the seat, so a lost reply can't lock a phone out. */
  private tokens = new Map<string, Buffer>();
  private cancelTimer: (() => void) | null = null;
  private closed = false;
  /** Counts songs and stops, so the outcome of an earlier song is never taken for the current one. */
  private command = 0;
  /** When the last screen left, or null while anyone is connected. */
  emptySince: number | null;

  constructor(readonly code: string, private clock: Clock, readonly host: Host, private changed: () => void = () => {}) {
    this.emptySince = clock.now();
  }

  save(): SavedRoom {
    return { code: this.code, host: this.host.id, state: this.state, seats: [...this.tokens].map(([id, h]) => [id, h.toString("hex")]) };
  }
  /** Puts a saved game back. Throws if the save doesn't make sense, before anything has happened. */
  restore(saved: SavedRoom, savedAt: number): void {
    const state = wake(saved.state, savedAt, this.clock.now());
    for (const key of Object.keys(initialRoom())) if (!(key in saved.state)) throw new Error(`missing ${key}`);
    viewFor(state, this.code, TV, this.clock.now());
    this.state = state;
    this.tokens = new Map(saved.seats.map(([id, h]) => [id, Buffer.from(h, "hex")]));
    this.schedule();
    for (const m of state.members) if (m.bot && !m.removed) this.seatBot(m.id);
  }
  /** True while a song is, or should be, coming out of the speakers. */
  get inSong(): boolean {
    return this.state.phase === "listen" && this.state.game?.listen.stage === "clip" && this.state.paused === null;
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

  /** Visitors who only want a look shouldn't wait through half-minute songs. */
  shortClips(): void {
    this.state = { ...this.state, settings: { ...this.state.settings, clipSeconds: 15 } };
  }

  mayManageBots(id: string): boolean {
    return id === TV || id === this.state.vipId;
  }
  addBots(count: number): RoomError | undefined {
    for (let i = 0; i < count; i++) {
      const taken = new Set(this.state.members.map((m) => m.name.toLocaleLowerCase()));
      const name = BOT_NAMES.find((n) => !taken.has(n.toLocaleLowerCase())) ?? `Bot ${this.state.members.length + 1}`;
      const id = randomUUID();
      const error = this.apply({ type: "join", id, name, bot: true });
      if (error) return i ? undefined : error;
      this.seatBot(id);
    }
    return undefined;
  }
  /** Bots see exactly what a phone in their seat would see. */
  private seatBot(id: string): void {
    let last = "";
    const act = async (event: RoomEvent) => this.act(event);
    const moves: Moves<Track> = {
      write: (text) => act({ type: "write", id, text }),
      search: async (query) => (await this.host.jukebox.search(query)).filter((t) => !t.explicit || this.allowsExplicit),
      pick: (track, duel) => act({ type: "pick", id, track, duel }),
      bonus: (track, prompt) => act({ type: "bonus", id, prompt, track }),
      like: (answer) => act({ type: "like", id, answer, on: true }),
      vote: (songs) => act({ type: "vote", id, songs }),
      suspect: (song, playerId) => act({ type: "suspect", id, song, playerId }),
      guess: (authorId) => act({ type: "guess", id, authorId }),
    };
    const stop = () => {
      this.bots.get(id)?.();
      this.bots.delete(id);
    };
    this.bots.set(id, () => {});
    this.apply({ type: "reconnect", id });
    this.attach(id, {
      snapshot: (view) => {
        const step = stepOf(view);
        if (step === last || !this.bots.has(id)) return;
        last = step;
        this.bots.get(id)!();
        this.bots.set(id, this.clock.after(thinkingMs(), () => void takeTurn(view, moves).catch((e) => complain("a bot got stuck", e))));
      },
      replaced: stop, removed: stop, ended: stop,
    });
  }

  /** Passes a tap on to the TV. It is no part of the game, so nothing is saved and nobody else hears about it. */
  react(id: string, kind: Reaction["kind"]): void {
    const poke = kind === "poke";
    const seat = players(this.state).findIndex((p) => p.id === id);
    if (poke ? this.state.phase !== "lobby" || seat < 0 : !this.inSong) return;
    this.connections.get(TV)?.reaction?.({ kind, seat: poke ? seat : null });
  }

  /** True while a game with somebody watching needs the speakers. */
  get playing(): boolean {
    return !["lobby", "winner"].includes(this.state.phase) && this.emptySince === null && !this.closed;
  }

  soundLost(why: SoundTrouble): void {
    this.act({ type: "sound_lost", why });
  }
  soundBack(): void {
    this.act({ type: "sound_back" });
  }

  get allowsExplicit(): boolean {
    return this.state.settings.explicit;
  }
  get pickedClipMs(): number {
    return pickedClipMs(this.state);
  }
  /** Phones can only search while picking, so an idle room can't use up the music service's quota. */
  canSearch(id: string): boolean {
    return this.state.phase === "pick" && this.state.members.some((m) => m.id === id && m.role === "player");
  }

  /** Ignores a stale connection that has already been replaced. */
  drop(id: string, connection: Connection): void {
    if (this.connections.get(id) !== connection) return;
    this.connections.delete(id);
    if (this.connections.size === this.bots.size) this.emptySince = this.clock.now();
    if (id !== TV) this.apply({ type: "disconnect", id });
    this.broadcast();
  }

  /** "ended" makes every screen forget its seat, so it is not sent when the room will be back. */
  close(willReturn = false): void {
    this.closed = true;
    this.cancelTimer?.();
    for (const cancel of this.bots.values()) cancel();
    this.bots.clear();
    if (!willReturn) for (const c of this.connections.values()) c.ended();
    this.connections.clear();
  }

  private issue(id: string): Session {
    const token = randomBytes(32).toString("base64url");
    this.tokens.set(id, hash(token));
    this.changed();
    return { code: this.code, token };
  }

  private attach(id: string, connection: Connection): void {
    this.connections.set(id, connection);
    // A room with only bots in it is an empty room.
    if (!this.bots.has(id)) this.emptySince = null;
    this.broadcast();
  }

  private apply(event: RoomEvent): RoomError | undefined {
    const { state, effects, error } = reduce(this.state, event, this.clock.now());
    if (error) return error;
    if (this.closed) return undefined;
    this.state = state;
    if (["start", "resume", "next", "again"].includes(event.type) && this.host.jukebox.belongsTo(this)) this.host.sound.trust();
    for (const effect of effects) {
      if (effect.type === "member_removed") {
        this.tokens.delete(effect.id);
        const connection = this.connections.get(effect.id);
        this.connections.delete(effect.id);
        connection?.removed();
      }
      // Another game has the speakers. Stopping would stop its song.
      else if (!this.host.jukebox.belongsTo(this)) {
        if (effect.type === "play") queueMicrotask(() => this.soundLost("speaker"));
      }
      else if (effect.type === "pause") {
        this.command++;
        const stopped = this.host.jukebox.pause();
        this.host.sound.expect("stop", stopped);
        stopped.catch((e) => {
          complain("pause failed", e);
          void this.host.sound.pauseFailed(e);
        });
      }
      else {
        const askedAt = this.clock.now();
        const mine = ++this.command;
        const started = this.host.jukebox.play(effect.uri, effect.positionMs);
        this.host.sound.expect("start", started);
        started.then(() => {
          if (mine !== this.command) return;
          this.host.sound.songStarted();
          const lateMs = this.clock.now() - askedAt;
          if (lateMs > 100) this.act({ type: "play_started", uri: effect.uri, lateMs });
        }, async (e) => {
          complain("play failed", e);
          if (mine !== this.command || (await this.host.sound.playFailed(e)) || mine !== this.command) return;
          this.act({ type: "play_failed", uri: effect.uri });
        });
      }
    }
    this.changed();
    this.schedule();
    // Better to hear about a missing speaker now than after everyone has picked.
    if (event.type === "start") void this.host.sound.look();
    return undefined;
  }

  private schedule(): void {
    this.cancelTimer?.();
    this.cancelTimer = null;
    const deadline = nextDeadline(this.state);
    if (deadline !== null) {
      this.cancelTimer = this.clock.after(Math.max(0, deadline - this.clock.now()), () => {
        this.apply({ type: "tick" });
        this.broadcast();
      });
    }
  }

  private broadcast(): void {
    const now = this.clock.now();
    for (const [id, connection] of this.connections) connection.snapshot(viewFor(this.state, this.code, id, now));
  }
}
