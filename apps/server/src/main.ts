import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prompts } from "@tracklash/content";
import { createApp, lanAddress } from "./app.ts";
import { realClock, SkippableClock } from "./clock.ts";
import { readConfig } from "./config.ts";
import { FakeSpotify } from "./fake-spotify.ts";
import { HostMusic, tokenKey } from "./host-music.ts";
import { complain, note } from "./log.ts";
import { lrclib, madeUpLyrics } from "./lyrics.ts";

const production = process.env.NODE_ENV === "production";
if (production) {
  // Node would print the whole message, which can quote something private.
  for (const event of ["uncaughtException", "unhandledRejection"] as const) {
    process.on(event, (e: unknown) => {
      complain("the server crashed", e);
      process.exit(1);
    });
  }
}
const settings = loadSettings();
const { port, publicUrl, clientId, behindFly, demo } = settings;
const dataDir = process.env.TRACKLASH_DATA ?? fileURLToPath(new URL("../../../.data", import.meta.url));
// SPOTIFY=fake never reads the saved login, so tests can't touch the host's account.
const online = !settings.fake && publicUrl && clientId ? { dataDir, clientId, key: await tokenKey(dataDir) } : null;
const music = settings.fake || online
  ? new FakeSpotify()
  : await HostMusic.open({
      dataDir,
      redirectUri: process.env.SPOTIFY_REDIRECT_URI,
    });
const testClock = process.env.TRACKLASH_TEST_CLOCK === "1" ? new SkippableClock() : null;
if (testClock && production) throw new Error("The test clock can't run in production.");

const realLyrics = lrclib();
const { app, hosts, close } = await createApp({
  music,
  online,
  prompts,
  clock: testClock ?? realClock,
  webRoot: fileURLToPath(new URL("../../web/dist", import.meta.url)),
  publicUrl,
  behindFly,
  demo,
  lyrics: (track) => (track.uri.startsWith("fake:") ? madeUpLyrics(track) : realLyrics(track)),
  // One file per port, so two copies of the game never overwrite each other. Port 0 is a throwaway test server.
  savePath: port === 0 || demo ? undefined : join(dataDir, `rooms-${port}.json`),
});
if (testClock) {
  app.post<{ Params: { ms: string } }>("/test/advance/:ms", async (req) => {
    testClock.advance(Number(req.params.ms) || 0);
    return { ok: true };
  });
  app.post("/test/crash", async () => void process.kill(process.pid, "SIGKILL"));
}
await app.listen({ port, host: testClock ? "127.0.0.1" : "0.0.0.0" }).catch(async (e: NodeJS.ErrnoException) => {
  if (e.code !== "EADDRINUSE") throw e;
  const ours = await fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(2_000) }).then((r) => r.json() as Promise<{ ok?: boolean }>, () => null);
  console.error(ours?.ok
    ? `The game is already running. Open http://127.0.0.1:${port}/tv\nTo start this copy instead, press Ctrl+C in the Terminal tab where it runs, then try again.`
    : `Another program uses port ${port}. Try: PORT=${port + 1} pnpm play`);
  process.exit(ours?.ok ? 0 : 1);
});
const bound = (app.server.address() as AddressInfo).port;
if (online) hosts.watch();
if (production) note("started", { port: bound, music: online ? "spotify" : music.name, public: publicUrl !== null });
else {
  console.log(`TV:     ${publicUrl ?? `http://127.0.0.1:${bound}`}/tv`);
  console.log(`Music:  ${online ? "every host's own Spotify" : music.name === "spotify" ? "Spotify" : "made-up songs (connect Spotify on the TV page)"}`);
  console.log(`Phones: ${publicUrl ?? `http://${lanAddress() ?? "127.0.0.1"}:${bound}`}`);
}

for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    note("stopping", { signal });
    // The rooms are saved after every change, so giving up on a stuck connection loses nothing.
    setTimeout(() => process.exit(0), 8_000).unref();
    void Promise.resolve(music instanceof HostMusic && music.close()).then(close).then(() => process.exit(0));
  });
}

function loadSettings() {
  try {
    return readConfig(process.env);
  } catch (e) {
    // These messages only name settings, never their values, and without them nobody could tell what is missing.
    console.error((e as Error).message);
    process.exit(1);
  }
}
