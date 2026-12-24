import type { ClientEvents, Reply, RoomView, ServerEvents, Session } from "@tracklash/protocol";
import { io, type Socket } from "socket.io-client";

const NAMES = ["Biscuit", "Moxie", "Turbo", "Pickle", "Gizmo", "Waffles", "Nacho", "Disco"];
const TUNES = ["midnight fries", "dance", "thunder", "slow goodbye", "summer", "robot heart", "grandma", "revenge", "banana", "highway", "midnight train", "sugar", "rain", "monster", "hometown", "elevator", "karate", "moonlight", "disaster", "champion",
  "lonely", "pirate", "coffee", "volcano", "tiny", "wedding", "dinosaur", "traffic", "sunrise", "wolf", "vacation", "broken", "party", "space"];
const LINES = ["The elevator stops between floors", "Your boss finds the group chat", "A pigeon steals your lunch", "The last slice of cake", "You wave back at the wrong person"];
const any = <T>(items: readonly T[]): T => items[Math.floor(Math.random() * items.length)]!;

/** A player that behaves like a slightly distracted person, for testing alone. */
function bot(url: string, code: string, name: string) {
  const socket: Socket<ServerEvents, ClientEvents> = io(url, { forceNew: true });
  let last = "";
  let seat: Session | null = null;
  const retry = async (send: () => Promise<unknown>) => {
    for (let i = 0; i < 5; i++) {
      const reply = (await send()) as Reply<unknown>;
      if (reply.ok || reply.error === "already_picked" || reply.error === "wrong_phase") return;
    }
  };
  const act = async (view: RoomView) => {
    const you = view.you!;
    if (view.phase === "write" && you.role === "player") await retry(() => socket.emitWithAck("player:write", { text: any(LINES) }));
    if (view.phase === "pick" && you.role === "player" && !you.locked) for (const duel of you.tasks ? you.tasks.filter((t) => !t.locked).map((t) => t.duel) : [undefined]) {
      await retry(async () => {
        const found = await socket.emitWithAck("player:search", { query: any(TUNES) });
        const options = found.ok ? found.data.filter((t) => t.allowed) : [];
        return options.length ? socket.emitWithAck("player:pick", { uri: any(options).uri, duel }) : found;
      });
    }
    if (view.phase === "vote") {
      const songs = view.songs!.map((_, i) => i).filter((i) => i !== you.mySong).sort(() => Math.random() - 0.5);
      if (you.ballotSize) await retry(() => socket.emitWithAck("player:vote", { songs: songs.slice(0, you.ballotSize) }));
      for (const song of you.cases) await retry(() => socket.emitWithAck("player:suspect", { song, playerId: any(view.players.filter((p) => p.id !== you.id)).id }));
      if (you.canGuess) await retry(() => socket.emitWithAck("player:guess", { authorId: any(view.players.filter((p) => p.id !== you.id)).id }));
    }
  };
  socket.on("connect", async () => {
    last = "";
    // After a dropped connection or a server restart, take the same seat again.
    const reply = seat ? await socket.emitWithAck("player:resume", seat) : await socket.emitWithAck("player:join", { code, name });
    console.log(reply.ok ? `${name} ${seat ? "is back" : "joined"}` : `${name} couldn't join: ${reply.error}`);
    if (reply.ok) seat = reply.data;
    else socket.disconnect();
  });
  socket.on("snapshot", (view) => {
    const step = `${view.phase}:${view.round?.number}:${view.duel?.number}`;
    if (step === last) return;
    last = step;
    setTimeout(() => void act(view).catch(console.error), 800 + Math.random() * 2500);
  });
  socket.on("ended", () => socket.disconnect());
}

const [code, count = "3"] = process.argv.slice(2);
const n = Number(count);
if (!/^[a-z]{4}$/i.test(code ?? "") || !Number.isInteger(n) || n < 1 || n > NAMES.length) {
  console.error("Usage: pnpm bots CODE [1-8]   (join with your phone first, so you're the VIP)");
  process.exit(1);
}
for (const name of NAMES.slice(0, n)) bot(process.env.TRACKLASH_URL ?? "http://127.0.0.1:3100", code!, name);
