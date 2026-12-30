import type { AddressInfo } from "node:net";
import { seededRng, type MusicProvider } from "@tracklash/core";
import { prompts } from "@tracklash/content";
import type { ClientEvents, RoomView, ServerEvents, Session } from "@tracklash/protocol";
import { io, type Socket } from "socket.io-client";

import { createApp, type AppOptions } from "../src/app.ts";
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

export type Client = Socket<ServerEvents, ClientEvents> & { view?: RoomView; raw: string[]; notices: string[] };
export async function startServer(music: MusicProvider = new FakeSpotify(), savePath?: string, internet: Partial<AppOptions> = {}) {
  const clock = new FakeClock();
  const clients: Client[] = [];
  const server = await createApp({ music, prompts, clock, rng: seededRng(1), savePath, ...internet });
  await server.app.listen({ port: 0, host: "127.0.0.1" });
  const url = `http://127.0.0.1:${(server.app.server.address() as AddressInfo).port}`;

function connect(auth: Record<string, string> = {}, extraHeaders: Record<string, string> = {}): Client {
  const c = io(url, { auth, extraHeaders, transports: ["websocket"], forceNew: true, reconnection: false }) as Client;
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

  return {
    clock, url, connect, openTv, joinAs, inject: server.app.inject.bind(server.app),
    checkLogins: () => server.hosts.checkLogins(),
    /** Stops the server while the phones are still holding on. */
    stop: () => server.close(),
    async close() {
      clients.forEach((c) => c.disconnect());
      await server.close();
    },
  };
}
export const names = (c: Client) => c.view?.players.map((p) => p.name);
