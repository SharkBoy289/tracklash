// Owner-run playback test for issue #12. Throwaway: the reusable parts live in packages/spotify.
// Run: SPOTIFY_CLIENT_ID=... node spikes/spotify-playback/server.ts
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
import { BROWSER_PLAYER_SCOPES, MemoryTokenStore, PLAYBACK_SCOPES, SpotifyAuth, SpotifyError, SpotifyMusic } from "../../packages/spotify/src/index.ts";

const HOST = "127.0.0.1";
const PORT = 8888;
const ORIGIN = `http://${HOST}:${PORT}`;
const WATCH_MS = 30_000;
const wait = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

interface Sample {
  at: number;
  playing: boolean;
  uri: string | null;
  progressMs: number | null;
}
interface Run {
  phase: "starting" | "playing" | "pausing" | "watching" | "done" | "failed";
  title: string;
  uri: string;
  device: string;
  targetMs: number;
  seconds: number;
  commandAt: number;
  confirmedAt: number | null;
  pauseAskedAt: number | null;
  pausedAt: number | null;
  watchedMs: number;
  playSamples: Sample[];
  autoplay: string | null;
  error: string | null;
}

export function createSpike(clientId: string, fetcher: typeof fetch = fetch, watchMs = WATCH_MS) {
  // Tokens stay in memory: closing the server forgets the login.
  const auth = new SpotifyAuth({ clientId, redirectUri: `${ORIGIN}/callback`, store: new MemoryTokenStore(), fetch: fetcher });
  const music = new SpotifyMusic({ auth, fetch: fetcher });
  let run: Run | null = null;
  let stopAsked = false;
  let watch: { name: string; startedAt: number; checks: number; missing: number; lastSeen: boolean; error: string | null; ended: boolean } | null = null;

  const busy = () => run !== null && run.phase !== "done" && run.phase !== "failed";
  const sample = async (): Promise<Sample> => {
    const asked = Date.now();
    const s = await music.playbackState();
    // The answer describes a moment between asking and hearing back; the middle is the best guess.
    return { at: (asked + Date.now()) / 2, playing: s?.isPlaying ?? false, uri: s?.uri ?? null, progressMs: s?.progressMs ?? null };
  };

  async function perform(r: Run) {
    try {
      r.commandAt = Date.now();
      await music.play(r.uri, r.targetMs);
      r.confirmedAt = Date.now();
      r.phase = "playing";
      const end = r.confirmedAt + r.seconds * 1000;
      while (Date.now() < end && !stopAsked) {
        if (r.playSamples.length < 5) r.playSamples.push(await sample());
        await wait(Math.max(0, Math.min(500, end - Date.now())));
      }
      r.phase = "pausing";
      r.pauseAskedAt = Date.now();
      await music.pause();
      r.pausedAt = Date.now();
      r.phase = "watching";
      const watchFrom = Date.now();
      let last: string | null | undefined;
      while (Date.now() - watchFrom < watchMs && !stopAsked) {
        const s = await sample();
        last ??= s.uri;
        if (s.playing) r.autoplay = `music started again ${Math.round((Date.now() - watchFrom) / 1000)} s after the pause`;
        else if (s.uri && last && s.uri !== last) r.autoplay = "a different song was loaded after the pause (silent)";
        r.watchedMs = Date.now() - watchFrom;
        if (r.autoplay) break;
        await wait(Math.min(2000, watchMs));
      }
      if (r.autoplay?.startsWith("music")) await music.pause();
      r.phase = "done";
    } catch (error) {
      r.error = describe(error);
      r.phase = "failed";
      await music.pause().catch(() => {});
    }
  }

  async function watchDevice(id: string, name: string) {
    const w = { name, startedAt: Date.now(), checks: 0, missing: 0, lastSeen: true, error: null as string | null, ended: false };
    watch = w;
    while (watch === w && Date.now() - w.startedAt < 35 * 60_000) {
      try {
        w.lastSeen = (await music.listDevices()).some((d) => d.id === id);
        w.checks++;
        if (!w.lastSeen) w.missing++;
        w.error = null;
      } catch (error) {
        w.error = describe(error);
      }
      await wait(60_000);
    }
    w.ended = true;
  }

  const api: Record<string, (body: Record<string, unknown>) => Promise<unknown>> = {
    status: async () => ({ ...(await auth.status()), run, watch }),
    // The Web Playback SDK needs a token in the page. Only this page can ask: see the checks in handle().
    token: async () => ({ token: await auth.getAccessToken() }),
    devices: () => music.listDevices(),
    search: ({ q }) => music.search(String(q ?? "")),
    link: async ({ link }) => {
      const track = await music.getTrack((await music.parseTrackLink(String(link ?? ""))).uri);
      if (!track) throw new SpotifyError("That song cannot be played on this account");
      return track;
    },
    run: async (b) => {
      if (busy()) throw new SpotifyError("A test is already running");
      const targetMs = Math.round(Number(b.durationMs) * 0.3);
      const seconds = Math.min(60, Math.max(3, Number(b.seconds) || 10));
      if (!Number.isFinite(targetMs)) throw new SpotifyError("Choose a song first");
      music.useDevice({ id: String(b.deviceId), name: String(b.deviceName) });
      stopAsked = false;
      run = {
        phase: "starting", title: String(b.title), uri: String(b.uri), device: String(b.deviceName), targetMs, seconds, commandAt: Date.now(), confirmedAt: null,
        pauseAskedAt: null, pausedAt: null, watchedMs: 0, playSamples: [], autoplay: null, error: null,
      };
      void perform(run);
      return run;
    },
    stop: async () => {
      stopAsked = true;
      await music.pause();
      return {};
    },
    transfer: async (b) => {
      await music.transfer({ id: String(b.deviceId), name: String(b.deviceName) });
      return {};
    },
    watch: async (b) => {
      void watchDevice(String(b.deviceId), String(b.deviceName));
      return {};
    },
    // Eight people typing at once.
    burst: async () => {
      const words = ["love", "night", "dance", "blue", "home", "fire", "summer", "heart"];
      const began = Date.now();
      const results = await Promise.allSettled(words.map((w) => music.search(w)));
      const failed = results.flatMap((r) => (r.status === "rejected" ? [describe(r.reason)] : []));
      const most = Math.max(0, ...results.map((r) => (r.status === "fulfilled" ? r.value.length : 0)));
      return { ok: results.length - failed.length, total: results.length, most, tookMs: Date.now() - began, failed };
    },
    // After the owner removes the app at spotify.com/account/apps this should say "reconnect needed".
    refresh: async () => {
      try {
        await auth.getAccessToken(await auth.getAccessToken());
        return { result: "refresh worked, still connected" };
      } catch (error) {
        return { result: describe(error) };
      }
    },
  };

  async function handle(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? "/", ORIGIN);
    const send = (status: number, type: string, body: string) => {
      res.writeHead(status, { "content-type": type, "cache-control": "no-store", "x-content-type-options": "nosniff", "x-frame-options": "DENY", "referrer-policy": "no-referrer" });
      res.end(body);
    };
    const go = (location: string) => {
      res.writeHead(302, { location, "cache-control": "no-store", "referrer-policy": "no-referrer" });
      res.end();
    };
    // Stops other websites from reaching this server through a DNS name that points at 127.0.0.1.
    if (req.headers.host !== `${HOST}:${PORT}`) return send(403, "text/plain", `Open ${ORIGIN} instead.`);

    if (req.method === "GET" && url.pathname === "/") return send(200, "text/html; charset=utf-8", await readFile(fileURLToPath(new URL("index.html", import.meta.url)), "utf8"));
    if (req.method === "GET" && url.pathname === "/login") return go(auth.authorizeUrl(url.searchParams.has("basic") ? [...PLAYBACK_SCOPES, "streaming"] : BROWSER_PLAYER_SCOPES));
    if (req.method === "GET" && url.pathname === "/callback") {
      try {
        await auth.handleCallback(url.searchParams);
        return go("/");
      } catch (error) {
        return go(`/?login=${encodeURIComponent(describe(error))}`);
      }
    }
    const action = req.method === "POST" && url.pathname.startsWith("/api/") ? url.pathname.slice(5) : "";
    if (!Object.hasOwn(api, action)) return send(404, "text/plain", "Not found");
    // Other sites cannot send JSON here without a CORS preflight, which this server never grants.
    if (req.headers["content-type"] !== "application/json" || (req.headers.origin && req.headers.origin !== ORIGIN)) return send(403, "text/plain", "Forbidden");
    try {
      return send(200, "application/json", JSON.stringify(await api[action]!(await readJson(req))));
    } catch (error) {
      return send(400, "application/json", JSON.stringify({ error: describe(error) }));
    }
  }

  const server = createServer((req, res) => {
    handle(req, res).catch(() => {
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
  return { server, stopMusic: async () => void (busy() && (await music.pause())) };
}

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  let text = "";
  for await (const chunk of req) {
    text += chunk;
    if (text.length > 10_000) throw new SpotifyError("Request too large");
  }
  return text ? JSON.parse(text) : {};
}

const describe = (error: unknown) => (error instanceof SpotifyError ? `${error.name}: ${error.message}` : "Unexpected error");

if (import.meta.main) {
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
  if (!clientId) {
    console.error("Set SPOTIFY_CLIENT_ID first. See .planning/spikes/01-spotify-playback.md for the steps.");
    process.exit(1);
  }
  const { server, stopMusic } = createSpike(clientId);
  server.on("error", (error: NodeJS.ErrnoException) => {
    console.error(error.code === "EADDRINUSE" ? `Port ${PORT} is in use. Close the other program and try again.` : error.message);
    process.exit(1);
  });
  server.listen(PORT, HOST, () => console.log(`Open ${ORIGIN} in Chrome. Stop with Ctrl+C.`));
  process.once("SIGINT", () => void stopMusic().catch(() => {}).finally(() => process.exit(0)));
}
