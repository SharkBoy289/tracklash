import type { AddressInfo } from "node:net";
import { SEAT_HOLD_MS, seededRng } from "@tracklash/core";
import type { ClientEvents, RoomView, ServerEvents, Session } from "@tracklash/protocol";
import { io, type Socket } from "socket.io-client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.ts";
import type { Clock } from "../src/clock.ts";
import { FakeSpotify } from "../src/fake-spotify.ts";

class FakeClock implements Clock {
  time = 0;
  private timers = new Set<{ at: number; fn: () => void }>();
  now = () => this.time;
  after(ms: number, fn: () => void) {
    const t = { at: this.time + ms, fn };
    this.timers.add(t);
    return () => void this.timers.delete(t);
  }
  advance(ms: number) {
    const end = this.time + ms;
    for (;;) {
      const next = [...this.timers].filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.timers.delete(next);
      this.time = next.at;
      next.fn();
    }
    this.time = end;
  }
}

type Client = Socket<ServerEvents, ClientEvents> & { view?: RoomView; raw: string[]; notices: string[] };
let clock: FakeClock, server: Awaited<ReturnType<typeof createApp>>, url: string, clients: Client[];

beforeEach(async () => {
  clock = new FakeClock();
  clients = [];
  server = await createApp({ music: new FakeSpotify(), clock, rng: seededRng(1) });
  await server.app.listen({ port: 0, host: "127.0.0.1" });
  url = `http://127.0.0.1:${(server.app.server.address() as AddressInfo).port}`;
});
afterEach(async () => {
  clients.forEach((c) => c.disconnect());
  await server.close();
});

function connect(): Client {
  const c = io(url, { transports: ["websocket"], forceNew: true, reconnection: false }) as Client;
  c.raw = [];
  c.notices = [];
  c.on("snapshot", (v) => {
    c.view = v;
    c.raw.push(JSON.stringify(v));
  });
  c.on("replaced", () => c.notices.push("replaced"));
  c.on("ended", () => c.notices.push("ended"));
  clients.push(c);
  return c;
}
async function openTv() {
  const tv = connect();
  const reply = await tv.emitWithAck("tv:create");
  if (!reply.ok) throw new Error(reply.error);
  return { tv, session: reply.data };
}
async function joinAs(code: string, name: string) {
  const phone = connect();
  const reply = await phone.emitWithAck("player:join", { code, name });
  if (!reply.ok) throw new Error(reply.error);
  return { phone, session: reply.data as Session };
}
const names = (c: Client) => c.view?.players.map((p) => p.name);

describe("lobby over real sockets", () => {
  it("shows phones on the TV and lets only the VIP start with three players", async () => {
    const { tv, session } = await openTv();
    const a = await joinAs(session.code, "Ana");
    const b = await joinAs(session.code.toLowerCase(), "Bo");
    expect(await a.phone.emitWithAck("player:start")).toEqual({ ok: false, error: "not_enough_players" });
    await joinAs(session.code, "Cy");
    await vi.waitFor(() => expect(names(tv)).toEqual(["Ana", "Bo", "Cy"]));
    expect(await b.phone.emitWithAck("player:start")).toEqual({ ok: false, error: "not_vip" });
    expect(await a.phone.emitWithAck("player:start")).toEqual({ ok: true, data: null });
    await vi.waitFor(() => expect(b.phone.view?.phase).toBe("started"));
    const late = await joinAs(session.code, "Late");
    await vi.waitFor(() => expect(late.phone.view?.you?.role).toBe("audience"));
  });

  it("puts the ninth phone in the audience", async () => {
    const { tv, session } = await openTv();
    const phones = await Promise.all(Array.from({ length: 9 }, (_, i) => joinAs(session.code, `P${i}`)));
    await vi.waitFor(() => expect(tv.view).toMatchObject({ audienceCount: 1 }));
    expect(tv.view?.players).toHaveLength(8);
    await vi.waitFor(() => expect(phones.filter((p) => p.phone.view?.you?.role === "audience")).toHaveLength(1));
  });

  it("gives a returning phone the same seat, then frees it after 120 seconds", async () => {
    const { tv, session } = await openTv();
    const a = await joinAs(session.code, "Ana");
    await joinAs(session.code, "Bo");
    const id = a.phone.view?.you?.id;
    a.phone.disconnect();
    await vi.waitFor(() => expect(tv.view?.players[0]?.connected).toBe(false));
    clock.advance(SEAT_HOLD_MS - 1);

    const again = connect();
    expect((await again.emitWithAck("player:resume", a.session)).ok).toBe(true);
    await vi.waitFor(() => expect(again.view?.you).toMatchObject({ id, name: "Ana", isVip: true }));
    clock.advance(SEAT_HOLD_MS);
    expect(names(tv)).toEqual(["Ana", "Bo"]);

    again.disconnect();
    await vi.waitFor(() => expect(tv.view?.players[0]?.connected).toBe(false));
    clock.advance(SEAT_HOLD_MS);
    await vi.waitFor(() => expect(tv.view?.players).toMatchObject([{ name: "Bo", isVip: true }]));
    expect(await connect().emitWithAck("player:resume", a.session)).toEqual({ ok: false, error: "session_expired" });
  });

  it("moves the seat to the newest tab; the old tab closing changes nothing", async () => {
    const { tv, session } = await openTv();
    const a = await joinAs(session.code, "Ana");
    const second = connect();
    await second.emitWithAck("player:resume", a.session);
    await vi.waitFor(() => expect(a.phone.notices).toEqual(["replaced"]));
    a.phone.disconnect();
    await joinAs(session.code, "Bo");
    await vi.waitFor(() => expect(names(tv)).toEqual(["Ana", "Bo"]));
    expect(tv.view?.players[0]?.connected).toBe(true);
  });

  it("keeps the room when the TV refreshes, and never lets a phone's token open the TV", async () => {
    const { tv, session } = await openTv();
    const a = await joinAs(session.code, "Ana");
    tv.disconnect();
    expect(await connect().emitWithAck("tv:resume", a.session)).toEqual({ ok: false, error: "session_expired" });
    const tv2 = connect();
    expect((await tv2.emitWithAck("tv:resume", session)).ok).toBe(true);
    await vi.waitFor(() => expect(names(tv2)).toEqual(["Ana"]));
  });

  it("never sends a token to another screen", async () => {
    const { tv, session } = await openTv();
    const a = await joinAs(session.code, "Ana");
    const b = await joinAs(session.code, "Bo");
    await vi.waitFor(() => expect(names(tv)).toHaveLength(2));
    const seen = [tv, a.phone, b.phone].flatMap((c) => c.raw).join();
    for (const s of [session, a.session, b.session]) expect(seen).not.toContain(s.token);
  });

  it("survives malformed messages", async () => {
    const { session } = await openTv();
    const bad = connect() as unknown as { emit: (...a: unknown[]) => void } & Client;
    bad.emit("player:join");
    bad.emit("player:join", null, "not a function");
    bad.emit("tv:create", { nope: true });
    expect(await bad.emitWithAck("player:join", { code: 7, name: {} } as never)).toEqual({ ok: false, error: "bad_request" });
    expect(await bad.emitWithAck("player:join", { code: "ZZZZ", name: "X" })).toEqual({ ok: false, error: "room_not_found" });
    expect(await bad.emitWithAck("player:join", { code: session.code, name: " \u200b " })).toEqual({ ok: false, error: "name_required" });
    expect((await bad.emitWithAck("player:join", { code: session.code, name: "Fine" })).ok).toBe(true);
  });

  it("closes a room ten minutes after everyone leaves", async () => {
    const { tv, session } = await openTv();
    tv.disconnect();
    await vi.waitFor(async () => {
      clock.advance(11 * 60_000);
      expect((await (await fetch(`${url}/healthz`)).json()).rooms).toBe(0);
    });
    expect(await connect().emitWithAck("tv:resume", session)).toEqual({ ok: false, error: "session_expired" });
  });
});
