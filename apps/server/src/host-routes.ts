import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { HostAccess } from "./host-access.ts";
import type { HostMusic } from "./host-music.ts";
import type { Jukebox } from "./jukebox.ts";
import { complain } from "./log.ts";

const TEST_CLIP_MS = 8_000;

const clientIdBody = z.object({ clientId: z.string().trim().regex(/^[0-9a-f]{32}$/i) });
const outputBody = z.object({ id: z.string().min(1).max(200), name: z.string().min(1).max(200) });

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
    api.get("/login", async (req, reply) => {
      try {
        // A link on another website must not be able to start a login.
        if (access.origin && req.headers["sec-fetch-site"] === "cross-site") throw new Error("The login was started from another website.");
        const home = access.origin ?? `http://${req.headers.host}`;
        return reply.redirect(await music.startLogin(`${home}/tv`, access.session(req.headers)));
      } catch (e) {
        complain("Spotify login can't start", e);
        return reply.redirect("/tv?spotify=failed");
      }
    });
    // Only on the internet. At home the login comes back to its own small server, on the address registered with Spotify.
    if (access.origin) {
      api.get("/callback", async (req, reply) => {
        reply.header("referrer-policy", "no-referrer");
        try {
          await music.finishLogin(new URL(req.url, access.origin!).searchParams, access.session(req.headers));
          return reply.redirect("/tv");
        } catch (e) {
          complain("Spotify login failed", e);
          return reply.redirect("/tv?spotify=failed");
        }
      });
    }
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
        if (!jukebox.busy) jukebox.pause().catch((e) => complain("pause failed", e));
      }, TEST_CLIP_MS);
      return { title: song.title, artist: song.artist };
    }));
  }, { prefix: "/api/host/spotify" });
}
