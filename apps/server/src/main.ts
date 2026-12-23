import type { AddressInfo } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prompts } from "@tracklash/content";
import { createApp, lanAddress } from "./app.ts";
import { realClock, SkippableClock } from "./clock.ts";
import { FakeSpotify } from "./fake-spotify.ts";
import { HostMusic } from "./host-music.ts";

// SPOTIFY=fake never reads the saved login, so tests can't touch the host's account.
const fakeOnly = process.env.SPOTIFY === "fake";
if (!fakeOnly && process.env.NODE_ENV === "production") throw new Error("The host login only works on the host's own computer for now (Phase 5). Use SPOTIFY=fake.");
const dataDir = process.env.TRACKLASH_DATA ?? fileURLToPath(new URL("../../../.data", import.meta.url));
const music = fakeOnly
  ? new FakeSpotify()
  : await HostMusic.open({
      dataDir,
      redirectUri: process.env.SPOTIFY_REDIRECT_URI,
    });
const testClock = process.env.TRACKLASH_TEST_CLOCK === "1" ? new SkippableClock() : null;
if (testClock && process.env.NODE_ENV === "production") throw new Error("The test clock can't run in production.");

const port = Number(process.env.PORT ?? 3100);
const { app, close } = await createApp({
  music,
  prompts,
  clock: testClock ?? realClock,
  webRoot: fileURLToPath(new URL("../../web/dist", import.meta.url)),
  publicUrl: process.env.PUBLIC_URL,
  // One file per port, so two copies of the game never overwrite each other. Port 0 is a throwaway test server.
  savePath: port === 0 ? undefined : join(dataDir, `rooms-${port}.json`),
});
if (testClock) {
  app.post<{ Params: { ms: string } }>("/test/advance/:ms", async (req) => {
    testClock.advance(Number(req.params.ms) || 0);
    return { ok: true };
  });
  app.post("/test/crash", async () => void process.kill(process.pid, "SIGKILL"));
}
await app.listen({ port, host: testClock ? "127.0.0.1" : "0.0.0.0" });
const bound = (app.server.address() as AddressInfo).port;
console.log(`TV:     http://127.0.0.1:${bound}/tv`);
console.log(`Music:  ${music.name === "spotify" ? "Spotify" : "made-up songs (connect Spotify on the TV page)"}`);
console.log(`Phones: http://${lanAddress() ?? "127.0.0.1"}:${bound}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void Promise.resolve(music instanceof HostMusic && music.close()).then(close).then(() => process.exit(0)));
