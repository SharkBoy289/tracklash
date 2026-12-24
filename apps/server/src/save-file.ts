import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import type { Speaker } from "@tracklash/protocol";
import type { SavedRoom } from "./room.ts";

/** Raise this whenever the shape of a room changes, so an old save is ignored instead of misread. */
const VERSION = 3;

export interface Saved {
  savedAt: number;
  rooms: SavedRoom[];
  /** Where the music was playing. */
  output: Speaker | null;
}

/** Keeps the open rooms in one private file, so a crash or restart doesn't end the game. */
export class SaveFile {
  private pending: NodeJS.Immediate | null = null;

  constructor(private path: string, private collect: () => Saved) {}

  static read(path: string): Saved | null {
    try {
      const { version, ...saved } = JSON.parse(readFileSync(path, "utf8")) as Saved & { version: number };
      return version === VERSION ? saved : null;
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") console.error("The saved game can't be read, so starting fresh:", (e as Error).message);
      return null;
    }
  }

  /** Saves once per burst of changes, before the server handles anything else. Nobody hears "locked in" for a pick a crash could lose. */
  changed(): void {
    this.pending ??= setImmediate(() => this.flush());
  }

  /** Writes a copy and swaps it in, so a crash halfway never leaves half a file. */
  flush(): void {
    if (this.pending) clearImmediate(this.pending);
    this.pending = null;
    try {
      mkdirSync(dirname(this.path), { recursive: true, mode: 0o700 });
      writeFileSync(`${this.path}.new`, JSON.stringify({ version: VERSION, ...this.collect() }), { mode: 0o600 });
      renameSync(`${this.path}.new`, this.path);
    } catch (e) {
      console.error("The game couldn't be saved:", (e as Error).message);
    }
  }
}
