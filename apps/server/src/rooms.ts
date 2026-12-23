import { makeRoomCode, type Rng } from "@tracklash/core";
import type { Clock } from "./clock.ts";
import type { Jukebox } from "./jukebox.ts";
import { Room } from "./room.ts";

const EMPTY_ROOM_MS = 10 * 60_000;
const SWEEP_MS = 60_000;

export class Rooms {
  private rooms = new Map<string, Room>();
  private cancelSweep: () => void;

  constructor(private clock: Clock, private rng: Rng, private jukebox: Jukebox, private maxRooms = 200) {
    this.cancelSweep = clock.after(SWEEP_MS, () => this.sweep());
  }

  create(): Room | null {
    if (this.rooms.size >= this.maxRooms) return null;
    let code: string;
    do code = makeRoomCode(this.rng);
    while (this.rooms.has(code));
    const room = new Room(code, this.clock, this.jukebox);
    this.rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.rooms.get(code);
  }

  get size(): number {
    return this.rooms.size;
  }

  close(): void {
    this.cancelSweep();
    for (const room of this.rooms.values()) room.close();
    this.rooms.clear();
  }

  private sweep(): void {
    for (const [code, room] of this.rooms) {
      if (room.emptySince !== null && this.clock.now() - room.emptySince >= EMPTY_ROOM_MS) {
        room.close();
        this.rooms.delete(code);
      }
    }
    this.cancelSweep = this.clock.after(SWEEP_MS, () => this.sweep());
  }
}
