import { copyFile, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { seededRng } from "@tracklash/core";
import type { Reply, RoomView, Session } from "@tracklash/protocol";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { FakeSpotify } from "../src/fake-spotify.ts";
import { startServer, type Client } from "./harness.ts";

/** Whole games where things keep going wrong. `CHAOS=300 pnpm test chaos` plays many more. A failure names its seed: rerun one with CHAOS_SEED. */
const GAMES = Number(process.env.CHAOS ?? 8);
const seeds = process.env.CHAOS_SEED ? [Number(process.env.CHAOS_SEED)] : Array.from({ length: GAMES }, (_, i) => i + 1);

/** One pair of speakers. Notices a song starting on top of another. */
class Speakers extends FakeSpotify {
  playing: string | null = null;
  overlaps: string[] = [];
  flaky = 0;
  constructor(private rng: () => number) {
    super();
  }
  override async play(uri: string) {
    if (this.rng() < this.flaky) throw new Error("no device");
    if (this.playing) this.overlaps.push(`${this.playing} then ${uri}`);
    this.playing = uri;
  }
  override async pause() {
    this.playing = null;
  }
}

interface Person {
  name: string;
  seat: Session;
  phone: Client | null;
  removed: boolean;
}

let dir: string;
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "tracklash-chaos-"));
  vi.spyOn(console, "error").mockImplementation(() => {});
});
afterAll(async () => {
  vi.restoreAllMocks();
  await rm(dir, { recursive: true });
});

it.concurrent.each(seeds)("game %i survives and reaches a winner", { timeout: 60_000 }, async (seed) => {
  const rng = seededRng(seed);
  const chance = (p: number) => rng() < p;
  const any = <T>(items: readonly T[]): T => items[Math.floor(rng() * items.length)]!;
  const music = new Speakers(rng);
  let files = 0;
  const path = () => join(dir, `${seed}-${files}.json`);
  const servers = [await startServer(music, path())];
  const server = () => servers.at(-1)!;
  const log: string[] = [];
  const beat = () => new Promise((r) => setTimeout(r, 1));

  let tv: Client;
  const people: Person[] = [];
  /** Text only one person may see until the show reveals it. */
  const secrets = new Map<string, { owner: string; phase: RoomView["phase"] }>();
  const watch = (c: Client, owner: string | null) => {
    c.on("snapshot", (view) => {
      const text = JSON.stringify(view);
      for (const [secret, s] of secrets) {
        if (view.phase === s.phase && owner !== s.owner && text.includes(secret)) log.push(`LEAK ${secret} of ${s.owner} to ${owner ?? "tv"} during ${view.phase}`);
      }
      // By the winner screen, every song has been revealed.
      if (view.phase !== "reveal" && view.phase !== "winner" && text.includes("pickedBy")) log.push(`LEAK pickedBy during ${view.phase}`);
      if (view.phase !== "scores" && view.phase !== "winner" && view.players.some((p) => p.score !== null)) log.push(`LEAK scores during ${view.phase}`);
    });
    c.on("removed", () => {
      const p = people.find((x) => x.phone === c);
      if (p) p.removed = true;
    });
    return c;
  };
  const say = async <T>(p: Person, send: (c: Client) => Promise<Reply<T>>): Promise<Reply<T> | null> => {
    const c = p.phone;
    if (!c?.connected) return null;
    return Promise.race([send(c), new Promise<null>((r) => setTimeout(() => r(null), 1000))]);
  };
  const come = async (p: Person) => {
    const c = watch(server().connect(), p.name);
    const reply = await c.emitWithAck("player:resume", p.seat);
    if (reply.ok) p.phone = c;
    else if (!p.removed) throw new Error(`${p.name} lost the seat: ${reply.error}`);
    else c.disconnect();
  };
  const arrive = async (name: string) => {
    const c = watch(server().connect(), name);
    const reply = await c.emitWithAck("player:join", { code: tv.view!.code, name });
    if (!reply.ok) throw new Error(reply.error);
    people.push({ name, seat: reply.data, phone: c, removed: false });
  };
  const vip = () => people.find((p) => !p.removed && p.name === tv.view?.players.find((x) => x.isVip)?.name);
  const act = async (p: Person) => {
    const view = p.phone?.view;
    if (!view?.you) return;
    const tag = `${p.name}${view.round?.number ?? 0}q${Math.floor(rng() * 1e6)}`;
    if (view.phase === "write") {
      secrets.set(tag, { owner: p.name, phase: "write" });
      await say(p, (c) => c.emitWithAck("player:write", { text: tag }));
    }
    if (view.phase === "pick") {
      secrets.set(tag, { owner: p.name, phase: "pick" });
      const found = await say(p, (c) => c.emitWithAck("player:search", { query: chance(0.1) ? "same song" : tag }));
      if (found?.ok) await say(p, (c) => c.emitWithAck("player:pick", { uri: found.data[0]!.uri, duel: view.you!.tasks?.find((t) => !t.locked)?.duel }));
    }
    if (view.phase === "vote" && view.songs) {
      const songs = view.songs.map((_, i) => i).filter((i) => i !== view.you!.mySong).sort(() => rng() - 0.5).slice(0, view.you.ballotSize);
      if (songs.length) await say(p, (c) => c.emitWithAck("player:vote", { songs }));
      for (const song of view.you.cases) if (chance(0.8)) await say(p, (c) => c.emitWithAck("player:suspect", { song, playerId: any(view.players).id }));
      if (view.you.canGuess) await say(p, (c) => c.emitWithAck("player:guess", { authorId: any(view.players).id }));
    }
  };

  const steps: [number, string, () => Promise<unknown>][] = [
    [40, "act", async () => act(any(people))],
    [6, "drop", async () => any(people).phone?.disconnect()],
    [8, "return", async () => { const p = any(people); if (!p.removed && !p.phone?.connected) await come(p); }],
    [2, "second tab", async () => { const p = any(people); if (!p.removed) await come(p); }],
    [3, "pause", async () => { const v = vip(); if (v) await say(v, (c) => c.emitWithAck("player:pause")); }],
    [6, "resume", async () => { const v = vip(); if (v) await say(v, (c) => c.emitWithAck("player:resume_show")); }],
    [6, "next", async () => { const v = vip(); if (v) await say(v, (c) => c.emitWithAck("player:next")); }],
    [1, "kick", async () => {
      const v = vip();
      const target = tv.view!.players.filter((p) => !p.removed && p.name !== v?.name);
      if (v && target.length > 3) {
        const t = any(target);
        const reply = await say(v, (c) => c.emitWithAck("player:kick", { id: t.id }));
        if (reply?.ok) people.find((p) => p.name === t.name)!.removed = true;
      }
    }],
    [1, "late friend", async () => { if (people.length < 12) await arrive(`Late${people.length}`); }],
    [1, "tv reload", async () => { tv.disconnect(); await openTv(); }],
    [1, "crash", async () => {
      const before = path();
      files++;
      await copyFile(before, path());
      const old = server();
      // The old process is dead: its screens are gone and it never touches the speakers again.
      servers.push(await startServer(music, path()));
      await old.close();
      for (const p of people) p.phone = null;
      await openTv();
      for (const p of people) if (!p.removed && chance(0.8)) await come(p);
    }],
    [2, "flaky music", async () => { music.flaky = music.flaky ? 0 : 0.5; }],
    [25, "time", async () => { for (let i = 0; i < 5; i++) { server().clock.advance(rng() * 4000); await beat(); } }],
  ];
  const total = steps.reduce((n, [w]) => n + w, 0);
  const step = () => {
    let at = rng() * total;
    return steps.find(([w]) => (at -= w) < 0) ?? steps[0]!;
  };
  let tvSeat: Session | null = null;
  const openTv = async () => {
    tv = watch(server().connect(), null);
    const reply = tvSeat ? await tv.emitWithAck("tv:resume", tvSeat) : await tv.emitWithAck("tv:create");
    if (!reply.ok) throw new Error(`the TV lost its room: ${reply.error}`);
    tvSeat = reply.data;
    await vi.waitFor(() => expect(tv.view).toBeDefined());
  };

  try {
    await openTv();
    for (let i = 0; i < 3 + Math.floor(rng() * 6); i++) await arrive(`P${i}`);
    await say(people[0]!, (c) => c.emitWithAck("player:settings", { mode: any(["classic", "player_prompts", "who", "clash"] as const), pack: "family", extendedTimers: false, shortClips: chance(0.5) }));
    expect(await say(people[0]!, (c) => c.emitWithAck("player:start"))).toEqual({ ok: true, data: null });
    await vi.waitFor(() => expect(tv.view!.phase).not.toBe("lobby"));

    for (let i = 0; i < 250 && tv!.view!.phase !== "winner"; i++) {
      const [, name, run] = step();
      log.push(`${tv!.view!.round?.number ?? 0}:${tv!.view!.phase}${tv!.view!.paused ? `(${tv!.view!.paused})` : ""} ${name}`);
      await run();
      await beat();
    }
    // Things calm down. Now it has to finish by itself, with somebody tapping Continue when asked.
    music.flaky = 0;
    log.push("calm");
    for (const p of people) if (!p.removed && !p.phone?.connected) await come(p);
    for (let i = 0; i < 3000 && tv!.view!.phase !== "winner"; i++) {
      if (tv!.view!.paused) {
        const v = vip();
        if (v) await say(v, (c) => c.emitWithAck("player:resume_show"));
      }
      server().clock.advance(1000);
      await beat();
    }
    expect(tv!.view!.phase).toBe("winner");
    await vi.waitFor(() => expect(music.playing).toBeNull());
    expect(music.overlaps).toEqual([]);
    expect(log.filter((l) => l.startsWith("LEAK"))).toEqual([]);
    const v = vip()!;
    // These games run far faster than real time, so the tap limit can still be recovering.
    await vi.waitFor(async () => expect(await say(v, (c) => c.emitWithAck("player:again"))).toEqual({ ok: true, data: null }), { timeout: 5_000, interval: 200 });
  } catch (e) {
    throw new Error(`seed ${seed}: ${(e as Error).message}\nLast steps:\n${log.slice(-25).join("\n")}`, { cause: e });
  } finally {
    await Promise.all(servers.map((s) => s.close()));
  }
});
