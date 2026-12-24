import { makeRoomCode, type Rng } from "@tracklash/core";
import type { Clock } from "./clock.ts";
import type { Jukebox } from "./jukebox.ts";
import { complain } from "./log.ts";
import { Room, type SavedRoom } from "./room.ts";
import type { SoundWatch } from "./sound-watch.ts";

export const EMPTY_ROOM_MS = 10 * 60_000;
const SWEEP_MS = 60_000;

export class Rooms {
  private rooms = new Map<string, Room>();
  private cancelSweep: () => void;

  constructor(private clock: Clock, private rng: Rng, private jukebox: Jukebox, private sound: SoundWatch, private changed: () => void = () => {}, private maxRooms = 200) {
    this.cancelSweep = clock.after(SWEEP_MS, () => this.sweep());
  }

  create(): Room | null {
    if (this.rooms.size >= this.maxRooms) return null;
    let code: string;
    do code = makeRoomCode(this.rng);
    while (this.rooms.has(code));
    const room = new Room(code, this.clock, this.jukebox, this.sound, this.changed);
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  get size(): number {
    return this.rooms.size;
  }

  save(): SavedRoom[] {
    return [...this.rooms.values()].map((room) => room.save());
  }
  /** Brings back every saved room that still makes sense. Returns true if a song may still be running. */
  restore(saved: SavedRoom[], savedAt: number): boolean {
    let cutOff = false;
    for (const one of saved) {
      try {
        const room = new Room(one.code, this.clock, this.jukebox, this.sound, this.changed);
        room.restore(one, savedAt);
        this.rooms.set(one.code, room);
        // The save can't say whether the last song really stopped, so any game under way counts.
        cutOff ||= one.state.game !== null;
      } catch (e) {
        complain("A saved room can't be reopened", e);
      }
    }
    return cutOff;
  }
  /** True while a game is on, so nobody updates the server under it. */
  get playing(): boolean {
    return [...this.rooms.values()].some((room) => room.playing);
  }
  get inSong(): boolean {
    return [...this.rooms.values()].some((room) => room.inSong);
  }

  close(willReturn = false): void {
    this.cancelSweep();
    for (const room of this.rooms.values()) room.close(willReturn);
    this.rooms.clear();
  }

  private sweep(): void {
    for (const [code, room] of this.rooms) {
      if (room.emptySince !== null && this.clock.now() - room.emptySince >= EMPTY_ROOM_MS) {
        room.close();
        this.rooms.delete(code);
      }
    }
    // Also marks the save as recent while nobody taps anything.
    this.changed();
    this.cancelSweep = this.clock.after(SWEEP_MS, () => this.sweep());
  }
}
