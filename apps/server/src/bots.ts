import type { ClientEvents, Reply, SearchHit, ServerEvents, Session } from "@tracklash/protocol";
import { io, type Socket } from "socket.io-client";
import { BOT_NAMES, stepOf, takeTurn, thinkingMs } from "./bot-brain.ts";

/** A bot that joins from outside, like a phone does. For testing the connection too. */
function bot(url: string, code: string, name: string) {
  const socket: Socket<ServerEvents, ClientEvents> = io(url, { forceNew: true });
  let last = "";
  let seat: Session | null = null;
  const told = async (reply: Promise<Reply<null>>) => {
    const r = await reply;
    return r.ok ? undefined : r.error;
  };
  const moves = {
    write: (text: string) => told(socket.emitWithAck("player:write", { text })),
    search: async (query: string) => {
      const found = await socket.emitWithAck("player:search", { query });
      return found.ok ? found.data.filter((t) => t.allowed) : [];
    },
    pick: (song: SearchHit, duel: number | undefined) => told(socket.emitWithAck("player:pick", { uri: song.uri, duel })),
    bonus: (song: SearchHit, prompt: number) => told(socket.emitWithAck("player:bonus", { uri: song.uri, prompt })),
    like: (answer: number) => told(socket.emitWithAck("player:like", { answer, on: true })),
    vote: (songs: number[]) => told(socket.emitWithAck("player:vote", { songs })),
    suspect: (song: number, playerId: string) => told(socket.emitWithAck("player:suspect", { song, playerId })),
    guess: (authorId: string) => told(socket.emitWithAck("player:guess", { authorId })),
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
    const step = stepOf(view);
    if (step === last) return;
    last = step;
    setTimeout(() => void takeTurn(view, moves).catch(console.error), thinkingMs());
  });
  socket.on("removed", () => socket.disconnect());
  socket.on("ended", () => socket.disconnect());
}

const [code, count = "3"] = process.argv.slice(2);
const n = Number(count);
if (!/^[a-z]{4}$/i.test(code ?? "") || !Number.isInteger(n) || n < 1 || n > BOT_NAMES.length) {
  console.error("Usage: pnpm bots CODE [1-8]   (join with your phone first, so you're the VIP)");
  process.exit(1);
}
for (const name of BOT_NAMES.slice(0, n)) bot(process.env.TRACKLASH_URL ?? "http://127.0.0.1:3100", code!, name);
