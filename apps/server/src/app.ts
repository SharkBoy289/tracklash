import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import fastifyStatic from "@fastify/static";
import { seededRng, type MusicProvider, type Rng } from "@tracklash/core";
import { joinRequest, resumeRequest, type Ack, type ClientEvents, type ErrorCode, type ServerEvents } from "@tracklash/protocol";
import Fastify from "fastify";
import { Server, type Socket } from "socket.io";
import { realClock, type Clock } from "./clock.ts";
import { TV, type Connection, type Room } from "./room.ts";
import { Rooms } from "./rooms.ts";
import { BoundedRateLimiter, TokenBucket } from "./vendor/matah.ts";

export interface AppOptions {
  music: MusicProvider;
  clock?: Clock;
  rng?: Rng;
  /** Folder with the built web app; omitted in tests and dev. */
  webRoot?: string;
  publicUrl?: string;
}

/** The address phones on the same Wi-Fi can reach. Skips VPN-style ranges. */
export function lanAddress(): string | null {
  const all = Object.values(networkInterfaces()).flat().filter((i) => i && i.family === "IPv4" && !i.internal);
  const find = (re: RegExp) => all.find((i) => re.test(i!.address))?.address;
  return find(/^192\.168\./) ?? find(/^10\./) ?? find(/^172\.(1[6-9]|2\d|3[01])\./) ?? null;
}

export async function createApp(options: AppOptions) {
  const clock = options.clock ?? realClock;
  const rooms = new Rooms(clock, options.rng ?? seededRng(crypto.getRandomValues(new Uint32Array(1))[0]!));
  const app = Fastify({ logger: false });

  app.get("/healthz", async () => ({ ok: true, rooms: rooms.size, music: options.music.name }));
  app.get("/api/config", async () => ({ publicUrl: options.publicUrl ?? null, lanAddress: lanAddress() }));
  if (options.webRoot && existsSync(options.webRoot)) {
    await app.register(fastifyStatic, { root: options.webRoot });
    app.setNotFoundHandler((req, reply) =>
      req.method === "GET" && !req.url.startsWith("/api/")
        ? reply.sendFile("index.html")
        : reply.code(404).send({ error: "not_found" }),
    );
  }

  const io = new Server<ClientEvents, ServerEvents>(app.server, { maxHttpBufferSize: 10_000, pingInterval: 10_000, pingTimeout: 10_000 });
  // Guessing room codes and mass-creating rooms are limited per address. Generous enough for a party behind one router.
  const attempts = new BoundedRateLimiter(40, 1, 10_000, 600_000);

  io.on("connection", (socket: Socket<ClientEvents, ServerEvents>) => {
    let seat: { room: Room; id: string } | null = null;
    const bucket = new TokenBucket(20, 5);
    const connection: Connection = {
      snapshot: (view) => socket.emit("snapshot", view),
      replaced: () => {
        seat = null;
        socket.emit("replaced");
      },
      ended: () => {
        seat = null;
        socket.emit("ended");
      },
    };
    const leave = () => {
      const old = seat;
      seat = null;
      old?.room.drop(old.id, connection);
    };
    const refuse = (ack: Ack<never>, error: ErrorCode) => ack({ ok: false, error });
    /** Clients can send anything, so never assume the ack is really a function. */
    const guarded = (ack: unknown, isAttempt: boolean): boolean => {
      if (typeof ack !== "function") return false;
      if (bucket.take() && (!isAttempt || attempts.take(socket.handshake.address))) return true;
      refuse(ack as Ack<never>, "slow_down");
      return false;
    };

    socket.on("tv:create", (ack) => {
      if (!guarded(ack, true)) return;
      const room = rooms.create();
      if (!room) return refuse(ack, "server_full");
      leave();
      seat = { room, id: TV };
      ack({ ok: true, data: room.openTv(connection) });
    });

    socket.on("player:join", (req, ack) => {
      if (!guarded(ack, true)) return;
      const parsed = joinRequest.safeParse(req);
      if (!parsed.success) return refuse(ack, "bad_request");
      const room = rooms.get(parsed.data.code);
      if (!room) return refuse(ack, "room_not_found");
      if (seat) return refuse(ack, "bad_request");
      const result = room.join(parsed.data.name, connection);
      if ("error" in result) return refuse(ack, result.error);
      seat = { room, id: result.id };
      ack({ ok: true, data: result.session });
    });

    const onResume = (kind: "tv" | "player") => (req: unknown, ack: Ack<{ code: string; token: string }>) => {
      if (!guarded(ack, true)) return;
      const parsed = resumeRequest.safeParse(req);
      if (!parsed.success) return refuse(ack, "bad_request");
      const room = rooms.get(parsed.data.code);
      const id = room?.resume(parsed.data.token, connection, kind);
      if (!room || !id) return refuse(ack, "session_expired");
      if (seat && (seat.room !== room || seat.id !== id)) leave();
      seat = { room, id };
      ack({ ok: true, data: parsed.data });
    };
    socket.on("tv:resume", onResume("tv"));
    socket.on("player:resume", onResume("player"));

    socket.on("player:start", (ack) => {
      if (!guarded(ack, false)) return;
      if (!seat || seat.id === TV) return refuse(ack, "session_expired");
      const error = seat.room.start(seat.id);
      if (error) return refuse(ack, error);
      ack({ ok: true, data: null });
    });

    socket.on("disconnect", leave);
  });

  return {
    app,
    async close() {
      rooms.close();
      await io.close();
      await app.close();
    },
  };
}
