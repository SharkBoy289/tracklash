import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { HostMusic } from "./host-music.ts";
import type { Jukebox } from "./jukebox.ts";

const LOOPBACK_PEERS = new Set(["127.0.0.1", "::1", "::ffff:127.0.0.1"]);
const TEST_CLIP_MS = 8_000;

/**
 * True only for a browser on the host's own computer.
 * The Host check stops DNS rebinding, the Origin check stops other websites, and a forwarded request came from elsewhere.
 */
export function fromHostComputer(req: FastifyRequest): boolean {
  if (!LOOPBACK_PEERS.has(req.socket.remoteAddress ?? "")) return false;
  if (req.headers["x-forwarded-for"] || req.headers.forwarded) return false;
  const host = req.headers.host ?? "";
  if (!/^(127\.0\.0\.1|localhost|\[::1\])(:\d+)?$/.test(host)) return false;
  return req.headers.origin === undefined || req.headers.origin === `http://${host}`;
}

const clientIdBody = z.object({ clientId: z.string().trim().regex(/^[0-9a-f]{32}$/i) });
const outputBody = z.object({ id: z.string().min(1).max(200), name: z.string().min(1).max(200), thisScreen: z.boolean().optional() });

/** Everything that touches the host's Spotify account. */
export function hostRoutes(app: FastifyInstance, music: HostMusic, jukebox: Jukebox) {
  app.register(async (api) => {
    api.addHook("onRequest", async (req, reply) => {
      reply.header("cache-control", "no-store");
      if (!fromHostComputer(req)) return reply.code(403).send({ error: "Only the computer running the game can do this." });
    });
    const run = <T>(work: (req: FastifyRequest) => Promise<T> | T) => async (req: FastifyRequest, reply: FastifyReply) => {
      try {
        return (await work(req)) ?? { ok: true };
      } catch (e) {
        console.error("host music:", (e as Error).message);
        return reply.code(e instanceof z.ZodError ? 400 : 502).send({ error: e instanceof z.ZodError ? "That doesn't look right." : (e as Error).message });
      }
    };
    api.get("/", run(() => music.status()));
    api.post("/client", run((req) => music.setClientId(clientIdBody.parse(req.body).clientId)));
    // With `?tab`, the login runs in a tab of its own. The TV page stays open, and with it the game and its speaker.
    api.get<{ Querystring: { tab?: string } }>("/login", async (req, reply) => {
      const back = req.query.tab === undefined ? "/tv" : "/api/host/spotify/done";
      try {
        return reply.redirect(await music.startLogin(`http://${req.headers.host}${back}`));
      } catch (e) {
        console.error("Spotify login can't start:", (e as Error).message);
        return reply.redirect(`${back}?spotify=failed`);
      }
    });
    api.get<{ Querystring: { spotify?: string } }>("/done", async (req, reply) => {
      const text = req.query.spotify === "failed"
        ? "<h1>Spotify didn't connect.</h1><p><a href=\"/api/host/spotify/login?tab=1\">Try again</a></p>"
        : "<h1>Spotify is connected.</h1><p>Close this tab. The game carries on by itself on the TV page.</p>";
      return reply.type("text/html; charset=utf-8").send(`<!doctype html><title>Tracklash</title><style>body{font:1.5em system-ui;text-align:center;margin:20vh 1em;background:#1b1030;color:#fff6e0}a{color:#ffc93c}</style>${text}`);
    });
    api.post("/token", run(async () => ({ token: await music.token() })));
    api.post("/devices", run(() => music.devices()));
    api.post("/output", run((req) => music.setOutput(outputBody.parse(req.body))));
    api.post("/disconnect", run(() => music.disconnect()));
    api.post("/test", run(async () => {
      if (jukebox.busy) throw new Error("A game is playing right now.");
      const [song] = await jukebox.search("Never Gonna Give You Up Rick Astley");
      if (!song) throw new Error("Spotify found no test song.");
      await jukebox.play(song.uri, 43_000);
      setTimeout(() => {
        // A game that started meanwhile looks after its own music.
        if (!jukebox.busy) jukebox.pause().catch((e) => console.error("pause failed", e));
      }, TEST_CLIP_MS);
      return { title: song.title, artist: song.artist };
    }));
  }, { prefix: "/api/host/spotify" });
}
