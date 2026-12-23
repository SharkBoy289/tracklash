import { LOBBY_HOLD_MS, SEAT_HOLD_MS } from "@tracklash/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { names, startServer, type Client } from "./harness.ts";

let h: Awaited<ReturnType<typeof startServer>>;
beforeEach(async () => void (h = await startServer()));
afterEach(() => h.close());

describe("lobby over real sockets", () => {
  it("shows phones on the TV and lets only the VIP start with three players", async () => {
    const { tv, session } = await h.openTv();
    const a = await h.joinAs(session.code, "Ana");
    const b = await h.joinAs(session.code.toLowerCase(), "Bo");
    expect(await a.phone.emitWithAck("player:start")).toEqual({ ok: false, error: "not_enough_players" });
    await h.joinAs(session.code, "Cy");
    await vi.waitFor(() => expect(names(tv)).toEqual(["Ana", "Bo", "Cy"]));
    expect(await b.phone.emitWithAck("player:start")).toEqual({ ok: false, error: "not_vip" });
    expect(await a.phone.emitWithAck("player:start")).toEqual({ ok: true, data: null });
    await vi.waitFor(() => expect(b.phone.view?.phase).toBe("prompt"));
    const late = await h.joinAs(session.code, "Late");
    await vi.waitFor(() => expect(late.phone.view?.you?.role).toBe("audience"));
  });

  it("puts the ninth phone in the audience", async () => {
    const { tv, session } = await h.openTv();
    const phones = await Promise.all(Array.from({ length: 9 }, (_, i) => h.joinAs(session.code, `P${i}`)));
    await vi.waitFor(() => expect(tv.view).toMatchObject({ audienceCount: 1 }));
    expect(tv.view?.players).toHaveLength(8);
    await vi.waitFor(() => expect(phones.filter((p) => p.phone.view?.you?.role === "audience")).toHaveLength(1));
  });

  it("gives a returning phone the same seat, then frees it after ten minutes", async () => {
    const { tv, session } = await h.openTv();
    const a = await h.joinAs(session.code, "Ana");
    await h.joinAs(session.code, "Bo");
    const id = a.phone.view?.you?.id;
    a.phone.disconnect();
    await vi.waitFor(() => expect(tv.view?.players[0]?.connected).toBe(false));
    h.clock.advance(SEAT_HOLD_MS - 1);

    const again = h.connect();
    expect((await again.emitWithAck("player:resume", a.session)).ok).toBe(true);
    await vi.waitFor(() => expect(again.view?.you).toMatchObject({ id, name: "Ana", isVip: true }));
    h.clock.advance(SEAT_HOLD_MS);
    expect(names(tv)).toEqual(["Ana", "Bo"]);

    again.disconnect();
    await vi.waitFor(() => expect(tv.view?.players[0]?.connected).toBe(false));
    h.clock.advance(SEAT_HOLD_MS);
    await vi.waitFor(() => expect(tv.view?.players).toMatchObject([{ name: "Ana", isVip: false }, { name: "Bo", isVip: true }]));
    h.clock.advance(LOBBY_HOLD_MS - SEAT_HOLD_MS);
    await vi.waitFor(() => expect(tv.view?.players).toMatchObject([{ name: "Bo", isVip: true }]));
    expect(await h.connect().emitWithAck("player:resume", a.session)).toEqual({ ok: false, error: "session_expired" });
  });

  it("seats a returning phone before handling what was tapped while it was offline", async () => {
    const { session } = await h.openTv();
    const seats: Awaited<ReturnType<typeof h.joinAs>>[] = [];
    for (const n of ["Ana", "Bo", "Cy"]) seats.push(await h.joinAs(session.code, n));
    await seats[0]!.phone.emitWithAck("player:start");
    seats[1]!.phone.disconnect();
    h.clock.advance(5_000);
    await vi.waitFor(() => expect(seats[2]!.phone.view?.phase).toBe("pick"));
    const back = h.connect({ kind: "player", ...seats[1]!.session });
    // The very first message, with no "resume" before it.
    expect(await back.emitWithAck("player:search", { query: "toxic" })).toMatchObject({ ok: true });
    const stranger = h.connect({ kind: "player", ...seats[1]!.session, token: "x".repeat(43) });
    expect(await stranger.emitWithAck("player:search", { query: "toxic" })).toMatchObject({ ok: false });
  });

  it("moves the seat to the newest tab; the old tab closing changes nothing", async () => {
    const { tv, session } = await h.openTv();
    const a = await h.joinAs(session.code, "Ana");
    const second = h.connect();
    await second.emitWithAck("player:resume", a.session);
    await vi.waitFor(() => expect(a.phone.notices).toEqual(["replaced"]));
    a.phone.disconnect();
    await h.joinAs(session.code, "Bo");
    await vi.waitFor(() => expect(names(tv)).toEqual(["Ana", "Bo"]));
    expect(tv.view?.players[0]?.connected).toBe(true);
  });

  it("keeps the room when the TV refreshes, and never lets a phone's token open the TV", async () => {
    const { tv, session } = await h.openTv();
    const a = await h.joinAs(session.code, "Ana");
    tv.disconnect();
    expect(await h.connect().emitWithAck("tv:resume", a.session)).toEqual({ ok: false, error: "session_expired" });
    const tv2 = h.connect();
    expect((await tv2.emitWithAck("tv:resume", session)).ok).toBe(true);
    await vi.waitFor(() => expect(names(tv2)).toEqual(["Ana"]));
  });

  it("never sends a token to another screen", async () => {
    const { tv, session } = await h.openTv();
    const a = await h.joinAs(session.code, "Ana");
    const b = await h.joinAs(session.code, "Bo");
    await vi.waitFor(() => expect(names(tv)).toHaveLength(2));
    const seen = [tv, a.phone, b.phone].flatMap((c) => c.raw).join();
    for (const s of [session, a.session, b.session]) expect(seen).not.toContain(s.token);
  });

  it("survives malformed messages", async () => {
    const { session } = await h.openTv();
    const bad = h.connect() as unknown as { emit: (...a: unknown[]) => void } & Client;
    bad.emit("player:join");
    bad.emit("player:join", null, "not a function");
    bad.emit("tv:create", { nope: true });
    expect(await bad.emitWithAck("player:join", { code: 7, name: {} } as never)).toEqual({ ok: false, error: "bad_request" });
    expect(await bad.emitWithAck("player:join", { code: "ZZZZ", name: "X" })).toEqual({ ok: false, error: "room_not_found" });
    expect(await bad.emitWithAck("player:join", { code: session.code, name: " \u200b " })).toEqual({ ok: false, error: "name_required" });
    expect((await bad.emitWithAck("player:join", { code: session.code, name: "Fine" })).ok).toBe(true);
  });

  it("closes a room ten minutes after everyone leaves", async () => {
    const { tv, session } = await h.openTv();
    tv.disconnect();
    await vi.waitFor(async () => {
      h.clock.advance(11 * 60_000);
      expect((await (await fetch(`${h.url}/healthz`)).json()).rooms).toBe(0);
    });
    expect(await h.connect().emitWithAck("tv:resume", session)).toEqual({ ok: false, error: "session_expired" });
  });
});
