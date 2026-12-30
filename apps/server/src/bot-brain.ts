import type { ErrorCode, RoomView } from "@tracklash/protocol";

export const BOT_NAMES = ["Biscuit", "Moxie", "Turbo", "Pickle", "Gizmo", "Waffles", "Nacho", "Disco"];
const TUNES = ["midnight fries", "dance", "thunder", "slow goodbye", "summer", "robot heart", "grandma", "revenge", "banana", "highway", "midnight train", "sugar", "rain", "monster", "hometown", "elevator", "karate", "moonlight", "disaster", "champion",
  "lonely", "pirate", "coffee", "volcano", "tiny", "wedding", "dinosaur", "traffic", "sunrise", "wolf", "vacation", "broken", "party", "space"];
const LINES = ["The elevator stops between floors", "Your boss finds the group chat", "A pigeon steals your lunch", "The last slice of cake", "You wave back at the wrong person"];
const any = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]!;

type Outcome = Promise<ErrorCode | undefined>;
/** What a bot can do. Each move says what went wrong, if anything. */
export interface Moves<Song> {
  write(text: string): Outcome;
  /** Only songs this room allows. */
  search(query: string): Promise<Song[]>;
  pick(song: Song, duel: number | undefined): Outcome;
  bonus(song: Song, prompt: number): Outcome;
  like(answer: number): Outcome;
  vote(songs: number[]): Outcome;
  suspect(song: number, playerId: string): Outcome;
  guess(authorId: string): Outcome;
}

/** Slightly distracted, like a person. */
export const thinkingMs = () => 800 + Math.random() * 2500;
/** Changes whenever there may be something new to do. */
export const stepOf = (view: RoomView) => `${view.phase}:${view.round?.number}:${view.duel?.number}:${view.you?.bonus?.feed.length}`;
/** Enough to give people something to like, without flooding them. */
const BOT_BONUS_ANSWERS = 2;

/** Does everything the current phase asks of this player. */
export async function takeTurn<Song>(view: RoomView, moves: Moves<Song>): Promise<void> {
  const you = view.you;
  if (!you) return;
  const retry = async (move: () => Outcome) => {
    for (let i = 0; i < 5; i++) {
      const error = await move();
      if (!error || error === "already_picked" || error === "wrong_phase") return;
    }
  };
  const somebody = () => any(view.players.filter((p) => p.id !== you.id)).id;
  if (view.phase === "write" && you.role === "player") await retry(() => moves.write(any(LINES)));
  if (view.phase === "pick" && you.role === "player" && !you.locked) {
    for (const duel of you.tasks ? you.tasks.filter((t) => !t.locked).map((t) => t.duel) : [undefined]) {
      await retry(async () => {
        const songs = await moves.search(any(TUNES));
        return songs.length ? moves.pick(any(songs), duel) : "song_not_found";
      });
    }
  }
  if (you.bonus) {
    const newest = you.bonus.feed[0];
    if (newest && !newest.mine && !newest.liked && Math.random() < 0.4) await moves.like(newest.answer);
    if (you.bonus.text !== null && you.bonus.prompt < BOT_BONUS_ANSWERS) {
      const songs = await moves.search(any(TUNES));
      if (songs.length) await moves.bonus(any(songs), you.bonus.prompt);
    }
  }
  if (view.phase === "vote") {
    const songs = view.songs!.map((_, i) => i).filter((i) => i !== you.mySong).sort(() => Math.random() - 0.5);
    if (you.ballotSize) await retry(() => moves.vote(songs.slice(0, you.ballotSize)));
    for (const song of you.cases) await retry(() => moves.suspect(song, somebody()));
    if (you.canGuess) await retry(() => moves.guess(somebody()));
  }
}
