import { expect, it } from "vitest";
import { MemoryTokenStore, SpotifyAuth, SpotifyMusic } from "../src/index.ts";
import { tokens } from "./helpers.ts";

it("gives up on a server that never answers", async () => {
  const store = new MemoryTokenStore();
  await store.save(tokens({ expiresAt: Date.now() + 3_600_000 }));
  const hang = ((_url: string, init: RequestInit) =>
    new Promise((_resolve, reject) => init.signal!.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof fetch;
  const auth = new SpotifyAuth({ clientId: "client", redirectUri: "http://127.0.0.1:8888/callback", store, fetch: hang });
  await expect(new SpotifyMusic({ auth, fetch: hang, timeoutMs: 10 }).search("a")).rejects.toMatchObject({ name: "SpotifyUnavailableError" });
});
