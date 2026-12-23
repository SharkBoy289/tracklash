import type { AddressInfo } from "node:net";
import { fileURLToPath } from "node:url";
import { prompts } from "@tracklash/content";
import { createApp, lanAddress } from "./app.ts";
import { realClock, SkippableClock } from "./clock.ts";
import { FakeSpotify } from "./fake-spotify.ts";

const provider = process.env.SPOTIFY ?? "fake";
if (provider !== "fake") throw new Error(`SPOTIFY=${provider} is not wired in yet (Phase 4). Use SPOTIFY=fake.`);
const testClock = process.env.TRACKLASH_TEST_CLOCK === "1" ? new SkippableClock() : null;
if (testClock && process.env.NODE_ENV === "production") throw new Error("The test clock can't run in production.");

const port = Number(process.env.PORT ?? 3100);
const { app, close } = await createApp({
  music: new FakeSpotify(),
  prompts,
  clock: testClock ?? realClock,
  webRoot: fileURLToPath(new URL("../../web/dist", import.meta.url)),
  publicUrl: process.env.PUBLIC_URL,
});
if (testClock) {
  app.post<{ Params: { ms: string } }>("/test/advance/:ms", async (req) => {
    testClock.advance(Number(req.params.ms) || 0);
    return { ok: true };
  });
}
await app.listen({ port, host: testClock ? "127.0.0.1" : "0.0.0.0" });
const bound = (app.server.address() as AddressInfo).port;
console.log(`TV:     http://127.0.0.1:${bound}/tv`);
console.log(`Phones: http://${lanAddress() ?? "127.0.0.1"}:${bound}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void close().then(() => process.exit(0)));
