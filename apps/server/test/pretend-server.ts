import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { prompts } from "@tracklash/content";
import { createApp } from "../src/app.ts";
import { SkippableClock } from "../src/clock.ts";
import { HostMusic } from "../src/host-music.ts";
import { pretendSpotify } from "./pretend-spotify.ts";

/** The real server with a pretend Spotify behind it, for browser tests that break the sound. Its login lives in a throwaway folder. */
const port = Number(process.env.PORT);
const spotify = pretendSpotify();
const clock = new SkippableClock();
const music = await HostMusic.open({
  dataDir: mkdtempSync(join(tmpdir(), "tracklash-")), fetch: spotify.fetcher, redirectUri: `http://127.0.0.1:${port + 1}/callback`, findForMs: 0,
});
const { app } = await createApp({ music, prompts, clock, webRoot: fileURLToPath(new URL("../../web/dist", import.meta.url)) });
// Spotify's login page answers at once, right here: no browser is ever sent to the real one.
app.addHook("onSend", async (_req, reply) => {
  const to = reply.getHeader("location");
  if (typeof to !== "string" || !to.startsWith("https://accounts.spotify.com/")) return;
  const asked = new URL(to).searchParams;
  reply.header("location", `${asked.get("redirect_uri")}?code=abc&state=${asked.get("state")}`);
});
app.post<{ Params: { ms: string } }>("/test/advance/:ms", async (req) => {
  clock.advance(Number(req.params.ms));
  return { ok: true };
});
app.get("/test/spotify", async () => spotify.state);
app.post("/test/spotify", async (req) => Object.assign(spotify.state, req.body));
await app.listen({ port, host: "127.0.0.1" });
