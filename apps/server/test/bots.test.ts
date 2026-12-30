import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { HostMusic } from "../src/host-music.ts";
import { readConfig } from "../src/config.ts";
import { createApp } from "../src/app.ts";
import { names, startServer, type Client } from "./harness.ts";

let server: Awaited<ReturnType<typeof startServer>>;
afterEach(() => server?.close());

const sees = (_: Client, check: () => void) => vi.waitFor(check, 3_000);

test("the TV and the VIP add and remove bots, other phones can't", async () => {
  server = await startServer();
  const { tv, session } = await server.openTv();
  expect(await tv.emitWithAck("bots:add", { count: 1 })).toEqual({ ok: true, data: null });
  await sees(tv, () => expect(names(tv)).toEqual(["Biscuit"]));
  // A bot is never the VIP, even when it came first.
  expect(tv.view!.players[0]).toMatchObject({ bot: true, isVip: false, connected: true });
  const { phone: ana } = await server.joinAs(session.code, "Ana");
  const { phone: bo } = await server.joinAs(session.code, "Bo");
  await sees(ana, () => expect(ana.view!.you!.isVip).toBe(true));
  expect(await bo.emitWithAck("bots:add", { count: 1 })).toEqual({ ok: false, error: "not_vip" });
  expect(await bo.emitWithAck("bots:remove", { id: tv.view!.players[0]!.id })).toEqual({ ok: false, error: "not_vip" });
  // Only bots go this way. People need the VIP's own remove button.
  expect(await tv.emitWithAck("bots:remove", { id: bo.view!.you!.id })).toEqual({ ok: false, error: "not_found" });
  expect((await ana.emitWithAck("bots:remove", { id: tv.view!.players[0]!.id })).ok).toBe(true);
  await sees(tv, () => expect(names(tv)).toEqual(["Ana", "Bo"]));
});

test("a full room of bots makes room for a person", async () => {
  server = await startServer();
  const { tv, session } = await server.openTv();
  await tv.emitWithAck("bots:add", { count: 8 });
  await sees(tv, () => expect(tv.view!.players).toHaveLength(8));
  expect(await tv.emitWithAck("bots:add", { count: 1 })).toEqual({ ok: false, error: "room_full" });
  const { phone } = await server.joinAs(session.code, "Ana");
  await sees(phone, () => expect(phone.view!.you).toMatchObject({ role: "player", isVip: true }));
  await sees(tv, () => expect(tv.view!.players.filter((p) => p.bot)).toHaveLength(7));
});

test.each(["classic", "player_prompts", "who", "clash"] as const)("one person and bots play a whole game of %s", async (mode) => {
  server = await startServer(undefined, undefined, { demo: true });
  const { tv, session } = await server.openTv();
  const { phone } = await server.joinAs(session.code, "Ana");
  await sees(phone, () => expect(phone.view!.players).toHaveLength(4));
  await phone.emitWithAck("player:settings", { ...phone.view!.settings, mode });
  expect((await phone.emitWithAck("player:start")).ok).toBe(true);
  let voted = false;
  for (let i = 0; i < 2_000 && tv.view!.phase !== "winner"; i++) {
    server.clock.advance(1_000);
    await phone.emitWithAck("player:search", { query: "" });
    voted ||= tv.view!.phase === "vote" && tv.view!.players.some((p) => p.bot && p.done);
  }
  expect(tv.view!.phase).toBe("winner");
  expect(voted).toBe(true);
  // Every bot really took part.
  expect(new Set(tv.view!.tonight!.map((s) => s.pickedBy)).size).toBe(3);
  // The phone went home with its owner. The TV can start over by itself.
  // All that searching used up what one phone may ask for at once.
  await new Promise((done) => setTimeout(done, 1_000));
  expect(await phone.emitWithAck("tv:again")).toEqual({ ok: false, error: "session_expired" });
  phone.disconnect();
  expect(await tv.emitWithAck("tv:again")).toEqual({ ok: true, data: null });
  await sees(tv, () => expect(tv.view!.phase).toBe("lobby"));
}, 30_000);

test("bots keep their seats after a restart, and a room with only bots closes", async () => {
  const path = join(mkdtempSync(join(tmpdir(), "tracklash-")), "rooms.json");
  server = await startServer(undefined, path);
  const { tv, session } = await server.openTv();
  await tv.emitWithAck("bots:add", { count: 2 });
  await server.stop();
  server = await startServer(undefined, path);
  const back = server.connect();
  expect((await back.emitWithAck("tv:resume", session)).ok).toBe(true);
  await sees(back, () => expect(back.view!.players.map((p) => p.connected)).toEqual([true, true]));
  back.disconnect();
  await vi.waitFor(async () => {
    server.clock.advance(11 * 60_000);
    expect((await server.inject("/healthz")).json().rooms).toBe(0);
  });
});

test("the demo is open to everybody and never touches Spotify", async () => {
  const publicUrl = "https://demo.example.com";
  server = await startServer(undefined, undefined, { demo: true, publicUrl });
  const visitor = server.connect({}, { origin: publicUrl });
  expect((await visitor.emitWithAck("tv:create")).ok).toBe(true);
  await sees(visitor, () => expect(names(visitor)).toEqual(["Biscuit", "Moxie", "Turbo"]));
  const elsewhere = server.connect({}, { origin: "https://evil.example.com" });
  expect(await elsewhere.emitWithAck("tv:create")).toEqual({ ok: false, error: "host_only" });
  expect((await server.inject("/")).headers.location).toBe("/demo");
  expect((await server.inject("/api/host/session")).json()).toMatchObject({ needed: false });
  expect((await server.inject("/api/host/spotify")).statusCode).toBe(404);
  expect(readConfig({ DEMO: "1", NODE_ENV: "production", FLY_APP_NAME: "x" })).toMatchObject({ demo: true, fake: true, publicUrl: "https://x.fly.dev" });
  const real = await HostMusic.open({ dataDir: mkdtempSync(join(tmpdir(), "tracklash-")) });
  Object.defineProperty(real, "name", { value: "spotify" });
  await expect(createApp({ music: real, prompts: [], demo: true })).rejects.toThrow("real Spotify");
});

test("sends links to every other address on to the real one", async () => {
  server = await startServer(undefined, undefined, { demo: true, behindFly: true, publicUrl: "https://game.example.com" });
  const get = (url: string, host: string) => server.inject({ method: "GET", url, headers: { host } });
  expect((await get("/?code=ABCD", "x.fly.dev")).headers.location).toBe("https://game.example.com/?code=ABCD");
  expect((await get("/tv", "example.com")).headers.location).toBe("https://game.example.com/tv");
  expect((await get("//evil.example/tv", "x.fly.dev")).headers.location).toBe("https://game.example.com//evil.example/tv");
  // Fly's own checks, and everybody who is already in the right place.
  for (const [url, host] of [["/healthz", "x.fly.dev"], ["/healthz", "10.0.0.1:8080"], ["/api/config", "game.example.com"]] as const) expect((await get(url, host)).statusCode, host).toBe(200);
});
