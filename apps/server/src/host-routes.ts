import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import type { HostAccess } from "./host-access.ts";
import { HostMusic, NotInvitedError } from "./host-music.ts";
import type { Host, Hosts } from "./hosts.ts";
import { complain, note } from "./log.ts";
import type { HostAccessStatus } from "@tracklash/protocol";

const clientIdBody = z.object({ clientId: z.string().trim().regex(/^[0-9a-f]{32}$/i) });
const outputBody = z.object({ id: z.string().min(1).max(200), name: z.string().min(1).max(200), thisScreen: z.boolean().optional() });

/** Whether this browser may open a room. Everybody may ask. */
export function sessionRoutes(app: FastifyInstance, hosts: Hosts, access: HostAccess, ownSpotify: boolean) {
  app.get("/api/host/session", async (req, reply): Promise<HostAccessStatus> => {
    reply.header("cache-control", "no-store");
    return { needed: ownSpotify, connected: hosts.connected(hosts.of(req.raw)), yourAddress: access.address(req.raw) };
  });
}

type SpotifyHost = Host & { music: HostMusic };

/** Everything that touches a host's Spotify account. Each request reaches only the account of the browser that sent it. */
export function hostRoutes(app: FastifyInstance, hosts: Hosts, access: HostAccess) {
  const hostOf = (req: FastifyRequest): SpotifyHost => {
    const host = hosts.of(req.raw);
    if (!(host?.music instanceof HostMusic)) throw new Error("Connect your Spotify first.");
    return host as SpotifyHost;
  };
  app.register(async (api) => {
    api.addHook("onRequest", async (req, reply) => {
      reply.header("cache-control", "no-store");
      // Starting a login is how somebody becomes a host, so that is open to everybody.
      // Coming back from Spotify gets a page and not an error, so that route looks after itself.
      const login = access.origin !== null && /\/(login|callback)$/.test(req.routeOptions.url ?? "");
      const refusal = login ? access.foreign(req.raw) : access.refusal(req.raw) ?? (hosts.of(req.raw) ? null : { code: 401, error: "Connect your Spotify first." });
      if (refusal) return reply.code(refusal.code).send({ error: refusal.error });
    });
    const run = <T>(work: (host: SpotifyHost, req: FastifyRequest) => Promise<T> | T) => async (req: FastifyRequest, reply: FastifyReply) => {
      try {
        return (await work(hostOf(req), req)) ?? { ok: true };
      } catch (e) {
        complain("host music", e);
        return reply.code(e instanceof z.ZodError ? 400 : 502).send({ error: e instanceof z.ZodError ? "That doesn't look right." : (e as Error).message });
      }
    };
    api.get("/", run(({ music }) => music.status()));
    // On the internet the app belongs to the server.
    if (!access.origin) api.post("/client", run(({ music }, req) => music.setClientId(clientIdBody.parse(req.body).clientId)));
    // With `?tab`, the login runs in a tab of its own. The TV page stays open, and with it the game and its speaker.
    api.get<{ Querystring: { tab?: string } }>("/login", async (req, reply) => {
      const back = req.query.tab === undefined ? "/tv" : "/api/host/spotify/done";
      try {
        // A link on another website must not be able to start a login.
        if (access.origin && req.headers["sec-fetch-site"] === "cross-site") throw new Error("The login was started from another website.");
        const home = access.origin ?? `http://${req.headers.host}`;
        if (!access.mayStartLogin(req.raw)) throw new Error("Too many logins from one address.");
        let host = access.origin ? null : hostOf(req);
        if (!host) {
          const { id, cookie } = access.newSession(req.headers);
          host = (await hosts.start(id)) as SpotifyHost | null;
          if (!host) throw new Error("There is no room for another host.");
          reply.header("set-cookie", cookie);
        }
        return reply.redirect(await host.music.startLogin(`${home}${back}`));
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
        const id = access.session(req.headers);
        const host = id ? ((await hosts.start(id)) as SpotifyHost | null) : null;
        if (!host) return reply.redirect("/tv?spotify=failed");
        const { music } = host;
        const back = music.returnFor(searchParams) ?? "/tv";
        // The server restarted meanwhile and forgot this login. Spotify remembers it, so a second round needs no typing.
        if (music.returnFor(searchParams) === null && searchParams.has("code") && music.mayTryAgain()) return reply.redirect(await music.startLogin(`${access.origin}/tv`));
        try {
          await music.finishLogin(searchParams);
          note("host connected Spotify");
          return reply.redirect(back);
        } catch (e) {
          complain("Spotify login failed", e);
          return reply.redirect(`${back}?spotify=${e instanceof NotInvitedError ? "not_invited" : "failed"}`);
        }
      });
    }
    api.get<{ Querystring: { spotify?: string } }>("/done", async (req, reply) => {
      const text = req.query.spotify
        ? "<h1>Spotify didn't connect.</h1><p><a href=\"/api/host/spotify/login?tab=1\">Try again</a></p>"
        : "<h1>Spotify is connected.</h1><p>Close this tab. The game carries on by itself on the TV page.</p>";
      return reply.type("text/html; charset=utf-8").send(`<!doctype html><title>Tracklash</title><style>body{font:1.5em system-ui;text-align:center;margin:20vh 1em;background:#1b1030;color:#fff6e0}a{color:#ffc93c}</style>${text}`);
    });
    api.post("/token", run(async ({ music }) => ({ token: await music.token() })));
    api.post("/devices", run(({ music }) => music.devices()));
    api.post("/output", run(({ music }, req) => music.setOutput(outputBody.parse(req.body))));
    api.post("/disconnect", run(async ({ music, jukebox }) => {
      // Afterwards nobody could stop the song any more.
      if (jukebox.user?.inSong) await jukebox.pause().catch((e) => complain("pause failed", e));
      await music.disconnect();
    }));
    const testEnds = new Map<string, NodeJS.Timeout>();
    const endTest = async ({ id, jukebox }: Host) => {
      if (!testEnds.has(id)) return;
      clearTimeout(testEnds.get(id));
      testEnds.delete(id);
      // Once a game plays its own songs, it looks after them itself.
      if (!jukebox.user?.inSong) await jukebox.pause();
    };
    api.post("/test", run(async (host) => {
      const { id, jukebox, music } = host;
      if (jukebox.busy || hosts.accountBusy(host)) throw new Error("A game is playing right now.");
      const [song] = await jukebox.search("Never Gonna Give You Up Rick Astley");
      if (!song) throw new Error("Spotify found no test song.");
      await jukebox.play(song.uri, 43_000);
      clearTimeout(testEnds.get(id));
      testEnds.set(id, setTimeout(() => void endTest(host).catch((e) => complain("pause failed", e)), music.testClipMs));
      return { title: song.title, artist: song.artist, ms: music.testClipMs };
    }));
    // Without a test running this does nothing, so it can't stop somebody's own music.
    api.post("/test/stop", run(endTest));
  }, { prefix: "/api/host/spotify" });
}
