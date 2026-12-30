import { existsSync } from "node:fs";
import { networkInterfaces } from "node:os";
import fastifyStatic from "@fastify/static";
import { clipStartMs, latestStart, seededRng, type MusicProvider, type PoolPrompt, type Rng, type RoomEvent, type Track } from "@tracklash/core";
import {
  addBotsRequest, bonusRequest, emblemRequest, guessRequest, joinRequest, kickRequest, likeRequest, lyricsRequest, seatHello, MAX_PROMPT_LENGTH, pickRequest, reactRequest, removeBotRequest, resumeRequest, searchRequest, settingsRequest, speakerReport, suspectRequest, voteRequest, writeRequest,
  type Ack, type ClientEvents, type ErrorCode, type LyricLine, type SearchHit, type ServerEvents,
} from "@tracklash/protocol";
import Fastify from "fastify";
import type { FindLyrics } from "./lyrics.ts";
import { Server, type Socket } from "socket.io";
import type { z } from "zod";
import { realClock, type Clock } from "./clock.ts";
import { HostMusic } from "./host-music.ts";
import { HostAccess } from "./host-access.ts";
import { hostRoutes, sessionRoutes } from "./host-routes.ts";
import { Hosts, type OnlineSpotify } from "./hosts.ts";
import { LinkProblem } from "./links.ts";
import { limitKey } from "./address.ts";
import { complain, note } from "./log.ts";
import { TV, type Connection, type Room } from "./room.ts";
import { EMPTY_ROOM_MS, Rooms } from "./rooms.ts";
import { SaveFile } from "./save-file.ts";
import { BoundedRateLimiter, sanitizeUserText, TokenBucket } from "./vendor/matah.ts";

export interface AppOptions {
  /** The one host's music. Not used with `online`, where everybody who hosts brings their own. */
  music: MusicProvider;
  /** Needs `publicUrl`. */
  online?: OnlineSpotify | null;
  prompts: readonly PoolPrompt[];
  clock?: Clock;
  rng?: Rng;
  /** Folder with the built web app; omitted in tests and dev. */
  webRoot?: string;
  /** The game's address on the internet. Without it the game is at home, where this computer is the host. */
  publicUrl?: string | null;
  /** Running on Fly.io, whose proxy says who is really asking. */
  behindFly?: boolean;
  /** A public try-out: every room starts with bots, and songs are made up. */
  demo?: boolean;
  /** Lets players start their song at a lyric. Omitted: no lyrics. Never in the public demo. */
  lyrics?: FindLyrics;
  /** Where open rooms are kept so a restart doesn't end them. Omitted: rooms live in memory only. */
  savePath?: string;
}

const DEMO_BOTS = 3;

/** The address phones on the same Wi-Fi can reach. Skips VPN-style ranges. */
export function lanAddress(cards = networkInterfaces()): string | null {
  // Virtual machines and internet sharing add networks that no phone is on, so real network cards go first.
  const real = (name: string) => /^(en|eth|wl|wi-?fi|ethernet)/i.test(name);
  const pick = (names: string[]) => {
    const all = names.flatMap((name) => cards[name] ?? []).filter((i) => i.family === "IPv4" && !i.internal);
    const find = (re: RegExp) => all.find((i) => re.test(i.address))?.address;
    return find(/^192\.168\./) ?? find(/^10\./) ?? find(/^172\.(1[6-9]|2\d|3[01])\./) ?? null;
  };
  const names = Object.keys(cards);
  return pick(names.filter(real)) ?? pick(names);
}

export async function createApp(options: AppOptions) {
  const clock = options.clock ?? realClock;
  const rng = options.rng ?? seededRng(crypto.getRandomValues(new Uint32Array(1))[0]!);
  const online = options.online ?? null;
  if (online && !options.publicUrl) throw new Error("Hosts can only bring their own Spotify to a game on the internet.");
  // Everybody may open a room there, so nobody's account can be behind it.
  if ((options.demo || (options.publicUrl && !online)) && (online || options.music.name !== "fake")) throw new Error("A game that is open to everybody can't use a real Spotify account.");
  const access = new HostAccess({ ...options, key: online?.key, now: () => clock.now() });
  const hosts = await Hosts.open(options.music, clock, access, online);
  // No trustProxy: it reads X-Forwarded-For, which visitors can write into. HostAccess.address() finds the real address.
  const app = Fastify({ logger: false });
  // The route's pattern, never the address itself: that can hold a login code or a shared song.
  app.addHook("onResponse", async (req, reply) => {
    if (reply.statusCode >= 400) note("request refused", { method: req.method, route: req.routeOptions.url ?? "unknown", status: reply.statusCode });
  });
  // Rooms can only be opened on the game's one address. Every other name that leads here, Fly's own included, forwards its pages to it.
  if (options.behindFly && access.origin) {
    const home = access.origin;
    app.addHook("onRequest", async (req, reply) => {
      if (req.hostname !== new URL(home).hostname && req.method === "GET" && req.url !== "/healthz" && !req.url.startsWith("/api/")) return reply.redirect(home + req.url);
    });
  }
  app.addHook("onError", async (_req, reply, e) => {
    if (reply.statusCode >= 500) complain("request failed", e);
  });
  const file: SaveFile | null = options.savePath
    ? new SaveFile(options.savePath, () => ({ savedAt: clock.now(), rooms: rooms.save(), speakers: hosts.speakers() }))
    : null;
  const rooms: Rooms = new Rooms(clock, rng, () => file?.changed());
  hosts.inUse = (host) => rooms.uses(host);
  const saved = options.savePath ? SaveFile.read(options.savePath) : null;
  if (saved && clock.now() - saved.savedAt < EMPTY_ROOM_MS) {
    const cutOff = await rooms.restore(saved.rooms, saved.savedAt, (id) => hosts.start(id));
    hosts.restoreSpeakers(saved.speakers);
    // The speaker doesn't know the server went away, so it may still be playing. Only once this server really runs:
    // a second copy started by mistake must not silence the first.
    app.addHook("onListen", async () => {
      for (const { jukebox } of cutOff) void jukebox.pause().catch((e) => complain("pause failed", e));
    });
  }

  // Always 200 while the server works. Strangers on the internet learn whether it is busy and whether Spotify needs care, nothing else.
  app.get("/healthz", async (req) => {
    const music = access.refusal(req.raw) ? undefined : hosts.of(req.raw)?.music;
    return {
      ok: true, busy: rooms.playing, spotify: await hosts.health(),
      ...(access.origin ? {} : { rooms: rooms.size, music: options.music.name }),
      ...(music ? { daysLeft: music instanceof HostMusic ? (await music.health()).daysLeft : null } : {}),
    };
  });
  const lyrics = options.demo ? undefined : options.lyrics;
  app.get("/api/config", async () => ({ publicUrl: access.origin, lanAddress: access.origin ? null : lanAddress(), music: online ? "spotify" : options.music.name, demo: options.demo === true, lyrics: lyrics !== undefined }));
  // Codes from the QR go to the phone page. A plain visit gets the demo.
  if (options.demo) app.addHook("onRequest", async (req, reply) => (req.url === "/" ? reply.redirect("/demo") : undefined));
  sessionRoutes(app, hosts, access, online !== null);
  if (online || options.music instanceof HostMusic) hostRoutes(app, hosts, access);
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
    // Undefined for everybody who only plays. Another website can't borrow a host's browser either.
    const mayHost = !access.origin || socket.request.headers.origin === access.origin;
    const host = () => (mayHost ? hosts.of(socket.request) : undefined);
    const tab = () => {
      const music = host()?.music;
      return music instanceof HostMusic ? music : null;
    };
    let seat: { room: Room; id: string } | null = null;
    const bucket = new TokenBucket(40, 10);
    /** Taps have their own limit, so an excited thumb can't block somebody's vote. */
    const taps = new TokenBucket(4, 4);
    const connection: Connection = {
      snapshot: (view) => socket.emit("snapshot", view),
      reaction: (reaction) => void socket.volatile.emit("reaction", reaction),
      replaced: () => {
        seat = null;
        socket.emit("replaced");
      },
      removed: () => {
        seat = null;
        socket.emit("removed");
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
      if (bucket.take() && (!isAttempt || attempts.take(limitKey(access.address(socket.request))))) return true;
      refuse(ack as Ack<never>, "slow_down");
      return false;
    };

    /** Whoever connected another account since wants a room with that one, not the old lobby that waits for the first. */
    const tvRoom = (code: string) => {
      const room = rooms.get(code);
      const mine = online ? host() : undefined;
      return room && mine && room.host !== mine && !room.playing ? undefined : room;
    };
    // The seat comes with the connection. Phones send whatever was tapped while offline before anything else,
    // so asking for the seat in a separate message would come too late.
    const hello = seatHello.safeParse(socket.handshake.auth);
    if (hello.success) {
      const { kind, code, token } = hello.data;
      const room = kind === "tv" ? tvRoom(code) : rooms.get(code);
      const id = room?.resume(token, connection, kind);
      if (room && id) seat = { room, id };
    }

    socket.on("tv:create", (ack) => {
      if (!guarded(ack, true)) return;
      const mine = host();
      if (!mine || !hosts.connected(mine)) return refuse(ack, "host_only");
      const room = rooms.create(mine);
      if (!room) return refuse(ack, "server_full");
      leave();
      seat = { room, id: TV };
      ack({ ok: true, data: room.openTv(connection) });
      if (options.demo) {
        room.shortClips();
        room.addBots(DEMO_BOTS);
      }
    });

    socket.on("player:join", (req, ack) => {
      if (!guarded(ack, true)) return;
      const request = joinRequest.safeParse(req);
      if (!request.success) return refuse(ack, "bad_request");
      const room = rooms.get(request.data.code);
      if (!room) return refuse(ack, "room_not_found");
      if (seat) return refuse(ack, "bad_request");
      const result = room.join(request.data.name, connection);
      if ("error" in result) return refuse(ack, result.error);
      seat = { room, id: result.id };
      ack({ ok: true, data: result.session });
    });

    const onResume = (kind: "tv" | "player") => (req: unknown, ack: Ack<{ code: string; token: string }>) => {
      if (!guarded(ack, true)) return;
      const request = resumeRequest.safeParse(req);
      if (!request.success) return refuse(ack, "bad_request");
      const room = kind === "tv" ? tvRoom(request.data.code) : rooms.get(request.data.code);
      const id = room?.resume(request.data.token, connection, kind);
      if (!room || !id) return refuse(ack, "session_expired");
      if (seat && (seat.room !== room || seat.id !== id)) leave();
      seat = { room, id };
      ack({ ok: true, data: request.data });
    };
    socket.on("tv:resume", onResume("tv"));
    socket.on("player:resume", onResume("player"));

    const act = (ack: Ack<null>, build: (id: string) => RoomEvent) => {
      if (!seat || seat.id === TV) return refuse(ack, "session_expired");
      const error = seat.room.act(build(seat.id));
      if (error) return refuse(ack, error);
      ack({ ok: true, data: null });
    };
    const parsed = <S extends z.ZodType, T>(schema: S, run: (req: z.output<S>, ack: Ack<T>) => unknown) => (req: unknown, ack: Ack<T>) => {
      if (!guarded(ack, false)) return;
      const result = schema.safeParse(req);
      if (!result.success) return refuse(ack, "bad_request");
      run(result.data, ack);
    };

    const seed = () => Math.floor(rng() * 2 ** 32);
    socket.on("player:start", (ack) => {
      if (!guarded(ack, false)) return;
      if (seat && !seat.room.host.jukebox.claim(seat.room)) return refuse(ack, "music_busy");
      act(ack, (id) => ({ type: "start", id, seed: seed(), pool: [...options.prompts] }));
    });
    socket.on("player:next", (ack) => {
      if (!guarded(ack, false)) return;
      // After a restart this can be the button that starts the show again.
      if (seat && !seat.room.host.jukebox.claim(seat.room)) return refuse(ack, "music_busy");
      act(ack, (id) => ({ type: "next", id }));
    });
    socket.on("player:skip", (ack) => guarded(ack, false) && act(ack, (id) => ({ type: "skip", id })));
    socket.on("player:again", (ack) => guarded(ack, false) && act(ack, (id) => ({ type: "again", id })));
    socket.on("tv:again", (ack) => {
      if (!guarded(ack, false)) return;
      if (seat?.id !== TV) return refuse(ack, "session_expired");
      const error = seat.room.act({ type: "tv_again" });
      if (error) return refuse(ack, error);
      ack({ ok: true, data: null });
    });
    socket.on("player:pause", (ack) => guarded(ack, false) && act(ack, (id) => ({ type: "pause", id })));
    socket.on("player:resume_show", (ack) => {
      if (!guarded(ack, false)) return;
      if (seat && !seat.room.host.jukebox.claim(seat.room)) return refuse(ack, "music_busy");
      act(ack, (id) => ({ type: "resume", id }));
    });
    socket.on("player:kick", parsed(kickRequest, (req, ack: Ack<null>) => act(ack, (id) => ({ type: "kick", id, targetId: req.id }))));
    const manageBots = (ack: Ack<null>, run: (room: Room) => ErrorCode | undefined) => {
      if (!seat?.room.mayManageBots(seat.id)) return refuse(ack, "not_vip");
      const error = run(seat.room);
      if (error) return refuse(ack, error);
      ack({ ok: true, data: null });
    };
    socket.on("bots:add", parsed(addBotsRequest, ({ count }, ack: Ack<null>) => manageBots(ack, (room) => room.addBots(count))));
    socket.on("bots:remove", parsed(removeBotRequest, ({ id }, ack: Ack<null>) => manageBots(ack, (room) => room.act({ type: "remove_bot", id }))));
    socket.on("player:settings", parsed(settingsRequest, (settings, ack: Ack<null>) => act(ack, (id) => ({ type: "settings", id, settings }))));
    socket.on("player:emblem", parsed(emblemRequest, ({ emblem }, ack: Ack<null>) => act(ack, (id) => ({ type: "emblem", id, emblem }))));
    socket.on("player:vote", parsed(voteRequest, ({ songs }, ack: Ack<null>) => act(ack, (id) => ({ type: "vote", id, songs }))));
    socket.on("player:suspect", parsed(suspectRequest, (req, ack: Ack<null>) => act(ack, (id) => ({ type: "suspect", id, ...req }))));
    socket.on("player:guess", parsed(guessRequest, ({ authorId }, ack: Ack<null>) => act(ack, (id) => ({ type: "guess", id, authorId }))));
    socket.on("player:write", parsed(writeRequest, ({ text }, ack: Ack<null>) =>
      act(ack, (id) => ({ type: "write", id, text: sanitizeUserText(text, MAX_PROMPT_LENGTH) }))));
    socket.on("player:react", (req) => {
      const tap = reactRequest.safeParse(req);
      if (tap.success && seat && seat.id !== TV && taps.take()) seat.room.react(seat.id, tap.data.kind);
    });
    socket.on("player:search", parsed(searchRequest, async ({ query }, ack: Ack<SearchHit[]>) => {
      if (!seat?.room.canSearch(seat.id)) return refuse(ack, "wrong_phase");
      const { room } = seat;
      try {
        const hits = await room.host.jukebox.search(query);
        ack({ ok: true, data: hits.map((t): SearchHit => {
          const clipMs = Math.min(room.pickedClipMs, t.durationMs);
          return {
            uri: t.uri, title: t.title, artist: t.artist, artUrl: t.artUrl, explicit: t.explicit, durationMs: t.durationMs, allowed: !t.explicit || room.allowsExplicit,
            startMs: clipStartMs(t.durationMs, clipMs), latestMs: latestStart(t.durationMs, clipMs), clipMs,
          };
        }) });
      } catch (e) {
        if (e instanceof LinkProblem) return refuse(ack, e.code);
        complain("search failed", e);
        refuse(ack, "music_down");
      }
    }));
    /** Phones only send a uri. Everything else about the song comes from the music service. */
    const withTrack = async (uri: string, ack: Ack<null>, build: (id: string, track: Track) => RoomEvent) => {
      if (!seat?.room.canSearch(seat.id)) return refuse(ack, "wrong_phase");
      const track = await seat.room.host.jukebox.track(uri).catch((e) => {
        complain("track lookup failed", e);
        return undefined;
      });
      if (!track) return refuse(ack, track === null ? "song_not_found" : "music_down");
      act(ack, (id) => build(id, track));
    };
    socket.on("player:lyrics", parsed(lyricsRequest, async ({ uri }, ack: Ack<LyricLine[]>) => {
      if (!seat?.room.canSearch(seat.id)) return refuse(ack, "wrong_phase");
      if (!lyrics) return refuse(ack, "song_not_found");
      try {
        const track = await seat.room.host.jukebox.track(uri);
        if (!track) return refuse(ack, "song_not_found");
        ack({ ok: true, data: await lyrics(track) });
      } catch (e) {
        complain("lyrics failed", e);
        refuse(ack, "music_down");
      }
    }));
    socket.on("player:pick", parsed(pickRequest, ({ uri, startMs, duel }, ack: Ack<null>) => withTrack(uri, ack, (id, track) => ({ type: "pick", id, track, startMs, duel }))));
    socket.on("player:bonus", parsed(bonusRequest, ({ uri, prompt }, ack: Ack<null>) => withTrack(uri, ack, (id, track) => ({ type: "bonus", id, prompt, track }))));
    socket.on("player:like", parsed(likeRequest, (req, ack: Ack<null>) => act(ack, (id) => ({ type: "like", id, ...req }))));

    // A closed or reloaded tab takes its speaker along, and this connection is the first to notice.
    socket.on("tv:speaker", (req) => {
      const report = speakerReport.safeParse(req);
      if (bucket.take() && report.success && report.data) tab()?.tabSpeaker(socket, report.data.id);
    });
    socket.on("disconnect", () => {
      tab()?.tabSpeaker(socket, null);
      leave();
    });
  });

  let closing: Promise<void> | null = null;
  return {
    app,
    hosts,
    /** Ctrl+C can arrive twice. A second run would save the rooms after they are gone. */
    close: () => (closing ??= shutDown()),
  };
  async function shutDown() {
    hosts.close();
    // Don't leave a song playing after the game is gone.
    const inSong = [...rooms.inSong];
    if (inSong.length) await Promise.race([Promise.all(inSong.map(({ jukebox }) => jukebox.pause().catch(() => {}))), new Promise((r) => setTimeout(r, 2_000))]);
    file?.flush();
    rooms.close(file !== null);
    await io.close();
    await app.close();
  }
}
