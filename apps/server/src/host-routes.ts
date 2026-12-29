import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { HostAccess } from "./host-access.ts";
import type { HostMusic } from "./host-music.ts";
import type { Jukebox } from "./jukebox.ts";
import { complain } from "./log.ts";

const clientIdBody = z.object({ clientId: z.string().trim().regex(/^[0-9a-f]{32}$/i) });
const outputBody = z.object({ id: z.string().min(1).max(200), name: z.string().min(1).max(200), thisScreen: z.boolean().optional() });

/** Everything that touches the host's Spotify account. */
export function hostRoutes(app: FastifyInstance, music: HostMusic, jukebox: Jukebox, access: HostAccess) {
  app.register(async (api) => {
    api.addHook("onRequest", async (req, reply) => {
      reply.header("cache-control", "no-store");
      const refusal = access.refusal(req.raw);
      if (refusal) return reply.code(refusal.code).send({ error: refusal.error });
    });
    const run = <T>(work: (req: FastifyRequest) => Promise<T> | T) => async (req: FastifyRequest, reply: FastifyReply) => {
      try {
        return (await work(req)) ?? { ok: true };
      } catch (e) {
        complain("host music", e);
        return reply.code(e instanceof z.ZodError ? 400 : 502).send({ error: e instanceof z.ZodError ? "That doesn't look right." : (e as Error).message });
      }
    };
    api.get("/", run(() => music.status()));
    api.post("/client", run((req) => music.setClientId(clientIdBody.parse(req.body).clientId)));
    // With `?tab`, the login runs in a tab of its own. The TV page stays open, and with it the game and its speaker.
    api.get<{ Querystring: { tab?: string } }>("/login", async (req, reply) => {
      const back = req.query.tab === undefined ? "/tv" : "/api/host/spotify/done";
      try {
        // A link on another website must not be able to start a login.
        if (access.origin && req.headers["sec-fetch-site"] === "cross-site") throw new Error("The login was started from another website.");
        const home = access.origin ?? `http://${req.headers.host}`;
        return reply.redirect(await music.startLogin(`${home}${back}`, access.session(req.headers)));
      } catch (e) {
        complain("Spotify login can't start", e);
        return reply.redirect(`${back}?spotify=failed`);
      }
    });
    // Only on the internet. At home the login comes back to its own small server, on the address registered with Spotify.
    if (access.origin) {
      api.get("/callback", async (req, reply) => {
        reply.header("referrer-policy", "no-referrer");
        const { searchParams } = new URL(req.url, access.origin!);
        const back = music.returnFor(searchParams) ?? "/tv";
        try {
          await music.finishLogin(searchParams, access.session(req.headers));
          return reply.redirect(back);
        } catch (e) {
          complain("Spotify login failed", e);
          return reply.redirect(`${back}?spotify=failed`);
        }
      });
    }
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
    let testEnds: NodeJS.Timeout | null = null;
    const endTest = async () => {
      if (!testEnds) return;
      clearTimeout(testEnds);
      testEnds = null;
      // Once a game plays its own songs, it looks after them itself.
      if (!jukebox.user?.inSong) await jukebox.pause();
    };
    api.post("/test", run(async () => {
      if (jukebox.busy) throw new Error("A game is playing right now.");
      const [song] = await jukebox.search("Never Gonna Give You Up Rick Astley");
      if (!song) throw new Error("Spotify found no test song.");
      await jukebox.play(song.uri, 43_000);
      if (testEnds) clearTimeout(testEnds);
      testEnds = setTimeout(() => void endTest().catch((e) => complain("pause failed", e)), music.testClipMs);
      return { title: song.title, artist: song.artist, ms: music.testClipMs };
    }));
    // Without a test running this does nothing, so it can't stop somebody's own music.
    api.post("/test/stop", run(endTest));
  }, { prefix: "/api/host/spotify" });
}
