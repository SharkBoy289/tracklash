import type { MusicProvider, SoundTrouble } from "@tracklash/core";
import type { Clock } from "./clock.ts";
import type { Jukebox } from "./jukebox.ts";

export interface Trouble {
  why: SoundTrouble;
  /** Spotify asked to be left alone for this long. */
  retryAfterMs?: number;
}
/** Music that can tell why nothing comes out of the chosen speaker. Made-up songs never have that problem. */
export interface WatchedMusic extends MusicProvider {
  /** Null when songs can play. With an error: null when that error is the song's own fault. */
  soundTrouble(error?: unknown): Promise<Trouble | null>;
  /** Called when a login, a speaker or a browser tab came or went, so nobody has to ask for that. */
  onSoundChange: () => void;
}
/** The room that is using the speakers. */
export interface SoundListener {
  readonly playing: boolean;
  readonly inSong: boolean;
  soundLost(why: SoundTrouble): void;
  soundBack(): void;
}

/**
 * Why these times: logins and the browser speaker report their own changes, so those cost no Spotify calls at all.
 * Only a Spotify device (a TV, a phone, a speaker) has to be asked about, with one small request, and only when the answer matters:
 * every 5 seconds while a song plays, and while the game waits for the sound to return. A long wait slows down to once a minute,
 * so a game left paused overnight doesn't use up the account's quota. Picking, voting and scores ask nothing.
 */
const LOOK_MS = 5_000;
const SLOWEST_MS = 60_000;
/** A dead connection takes over ten seconds to turn into an error. The game stops waiting sooner: before a vote gets going, or a short clip is over. */
const STOP_WITHIN_MS = 3_000;
const START_WITHIN_MS = 9_000;

const watched = (music: MusicProvider): music is WatchedMusic => "soundTrouble" in music;

/** Tells the room when the sound is gone and when it is back. */
export class SoundWatch {
  private trouble: SoundTrouble | null = null;
  private since = 0;
  private cancelTimer = () => {};
  /** Goes up whenever an answer that is still on its way would come too late to count. */
  private turn = 0;
  private closed = false;

  constructor(private jukebox: Jukebox, private clock: Clock) {
    if (watched(jukebox.provider)) jukebox.provider.onSoundChange = () => void this.look();
  }

  /** Asks once whether songs can play, and keeps asking while they can't or while one is playing. */
  async look(): Promise<void> {
    const mine = this.next();
    const music = this.jukebox.provider;
    const room = this.jukebox.user;
    if (!watched(music) || !room || this.closed) return;
    if (!room.playing) return this.again();
    let found = await music.soundTrouble();
    if (mine !== this.turn) return;
    // The song itself may be fine. If Spotify really is out of reach, stopping the song will show it.
    if (!this.trouble && found?.why === "network") found = null;
    if (!found && this.trouble) {
      // The old song may still be running somewhere. Silence first, and proof that Spotify answers.
      try {
        await this.jukebox.pause();
      } catch (e) {
        found = await this.explain(e) ?? { why: "network" };
      }
      if (mine !== this.turn) return;
    }
    if (found) return this.lost(found);
    if (this.trouble) {
      this.trouble = null;
      room.soundBack();
    }
    this.again();
  }

  /** A song didn't start. True if that is because of the sound and not the song: then the game is on hold now. */
  async playFailed(error: unknown): Promise<boolean> {
    const mine = this.next();
    const found = await this.explain(error);
    if (mine !== this.turn) return found !== null;
    if (found) this.lost(found);
    else this.again();
    return found !== null;
  }

  /** A song may still be running, so the game can't go on over it. */
  async pauseFailed(error: unknown): Promise<void> {
    if (this.trouble || !watched(this.jukebox.provider)) return;
    const mine = this.next();
    const found = await this.explain(error);
    if (mine === this.turn) this.lost(found ?? { why: "network" });
  }

  /** Holds the game when Spotify takes too long to start or stop a song. */
  expect(command: "start" | "stop", done: Promise<void>): void {
    if (!watched(this.jukebox.provider)) return;
    const cancel = this.clock.after(command === "stop" ? STOP_WITHIN_MS : START_WITHIN_MS, () => {
      if (this.trouble || this.closed) return;
      this.next();
      this.lost({ why: "network" });
    });
    done.then(cancel, cancel);
  }

  songStarted(): void {
    if (this.trouble) return;
    this.next();
    this.again();
  }

  /** The VIP decided to go on. If the sound is still gone, the next song will tell. */
  trust(): void {
    this.next();
    this.trouble = null;
  }

  close(): void {
    this.next();
    this.closed = true;
  }

  private lost({ why, retryAfterMs = 0 }: Trouble): void {
    if (!this.trouble) this.since = this.clock.now();
    const changed = this.trouble !== why;
    this.trouble = why;
    this.again(retryAfterMs);
    if (changed) this.jukebox.user?.soundLost(why);
  }
  private next(): number {
    this.cancelTimer();
    return ++this.turn;
  }
  private again(atLeastMs = 0): void {
    this.cancelTimer();
    if (this.closed || !watched(this.jukebox.provider)) return;
    if (!this.trouble && !this.jukebox.user?.inSong) return;
    const wait = this.trouble ? Math.min(SLOWEST_MS, Math.max(LOOK_MS, (this.clock.now() - this.since) / 4)) : LOOK_MS;
    this.cancelTimer = this.clock.after(Math.max(wait, atLeastMs), () => {
      // The song may have ended meanwhile, and then nobody needs the answer.
      if (this.trouble || this.jukebox.user?.inSong) void this.look();
    });
  }
  private async explain(error: unknown): Promise<Trouble | null> {
    const music = this.jukebox.provider;
    return watched(music) ? music.soundTrouble(error) : null;
  }
}
