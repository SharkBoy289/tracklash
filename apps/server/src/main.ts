import { fileURLToPath } from "node:url";
import { createApp, lanAddress } from "./app.ts";
import { FakeSpotify } from "./fake-spotify.ts";

const provider = process.env.SPOTIFY ?? "fake";
if (provider !== "fake") throw new Error(`SPOTIFY=${provider} is not built yet (Phase 4). Use SPOTIFY=fake.`);

const port = Number(process.env.PORT ?? 3100);
const { app, close } = await createApp({
  music: new FakeSpotify(),
  webRoot: fileURLToPath(new URL("../../web/dist", import.meta.url)),
  publicUrl: process.env.PUBLIC_URL,
});
await app.listen({ port, host: "0.0.0.0" });
console.log(`TV:     http://127.0.0.1:${port}/tv`);
console.log(`Phones: http://${lanAddress() ?? "127.0.0.1"}:${port}`);

for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => void close().then(() => process.exit(0)));
