import { describe, expect, it } from "vitest";
import { apiError, empty, ID, json, OTHER, setup, URI, type Call, START } from "./helpers.ts";

const raw = (over: object = {}) => ({
  uri: URI, name: "Song", duration_ms: 200_000, explicit: true, artists: [{ name: "A" }, { name: "B" }],
  album: { images: [{ url: "https://i.scdn.co/big" }, { url: "https://i.scdn.co/small" }] }, external_ids: { isrc: "X1" }, ...over,
});
const device = (id: string, over: object = {}) => ({ id, name: `${id} name`, type: "Computer", is_active: false, is_restricted: false, ...over });

/** A tiny Spotify player: enough behaviour to notice wrong or badly ordered commands. */
function player() {
  const p = { playing: false, uri: null as string | null, progress: 0, device: null as string | null, devices: [device("tv")], log: [] as string[] };
  const handle = (c: Call): Response => {
    const key = `${c.method} ${c.url.pathname.slice(3)}`;
    if (c.method === "PUT") p.log.push(key);
    const body = c.body ? JSON.parse(c.body) : {};
    const known = (id: string | null) => p.devices.some((d) => d.id === id);
    if (key === "GET /me/player/devices") return json({ devices: p.devices });
    if (key === "GET /me/player") return p.device ? json({ is_playing: p.playing, progress_ms: p.progress, item: p.uri && { uri: p.uri }, device: { id: p.device } }) : empty();
    if (key === "PUT /me/player") {
      if (!known(body.device_ids[0])) return apiError(404);
      p.device = body.device_ids[0];
      return empty();
    }
    if (key === "PUT /me/player/play") {
      const id = c.url.searchParams.get("device_id");
      if (!known(id)) return apiError(404, "NO_ACTIVE_DEVICE");
      Object.assign(p, { playing: true, uri: body.uris[0], progress: body.position_ms, device: id });
      return empty();
    }
    if (key === "PUT /me/player/seek") {
      p.progress = Number(c.url.searchParams.get("position_ms"));
      return empty();
    }
    if (key === "PUT /me/player/pause") {
      if (!p.playing) return apiError(403, "UNKNOWN");
      p.playing = false;
      return empty();
    }
    throw new Error(`unexpected ${key}`);
  };
  return { p, handle };
}

describe("catalog", () => {
  it("asks for at most ten songs and drops ones that cannot play", async () => {
    const items = [raw(), null, raw({ is_playable: false }), raw({ restrictions: { reason: "something-new" } }), raw({ is_local: true })];
    const { music, calls } = await setup(() => json({ tracks: { items } }));
    expect(await music.search(`  ${"x".repeat(300)}`)).toEqual([
      { uri: URI, title: "Song", artist: "A, B", durationMs: 200_000, explicit: true, artUrl: "https://i.scdn.co/big", isrc: "X1" },
    ]);
    const query = calls[0]!.url.searchParams;
    expect([query.get("limit"), query.get("type"), query.get("q")!.length]).toEqual(["10", "track", 250]);
    expect(calls[0]!.headers.get("authorization")).toBe("Bearer access-1");
    expect(await music.search("   ")).toEqual([]);
    expect(calls).toHaveLength(1);
  });

  it("looks up one song, and answers null for missing ones", async () => {
    const found = await setup(() => json(raw({ external_ids: undefined, album: {} })));
    expect(await found.music.getTrack(URI)).toMatchObject({ title: "Song", isrc: null, artUrl: null });
    expect(found.calls[0]!.url.pathname).toBe(`/v1/tracks/${ID}`);
    const missing = await setup(() => apiError(404));
    expect(await missing.music.getTrack(ID)).toBeNull();
    await expect(missing.music.getTrack("../me")).rejects.toThrow("Not a Spotify track id");
  });
});

describe("limits and failures", () => {
  it("waits for Retry-After, then succeeds", async () => {
    let n = 0;
    const { music, clock } = await setup(() => (n++ ? json({ tracks: { items: [raw()] } }) : apiError(429, undefined, { "retry-after": "3" })));
    expect(await music.search("a")).toHaveLength(1);
    expect(clock.slept).toEqual([3000]);
  });

  it("fails fast on a long wait, and sends nothing until it is over", async () => {
    let limited = true;
    const { music, calls, clock } = await setup(() => (limited ? apiError(429, undefined, { "retry-after": "60" }) : json({ tracks: { items: [] } })));
    await expect(music.search("a")).rejects.toMatchObject({ name: "RateLimitedError", quotaExceeded: false, retryAfterMs: 60_000 });
    await expect(music.search("a")).rejects.toMatchObject({ name: "RateLimitedError" });
    expect(calls).toHaveLength(1);
    limited = false;
    clock.now += 60_000;
    expect(await music.search("a")).toEqual([]);
  });

  it("stops retrying a rate limit after three tries", async () => {
    const { music, calls } = await setup(() => apiError(429, undefined, { "retry-after": "1" }));
    await expect(music.search("a")).rejects.toMatchObject({ name: "RateLimitedError" });
    expect(calls).toHaveLength(4);
  });

  it("never retries a used-up quota, and a search quota does not block the pause button", async () => {
    const { p, handle } = player();
    const { music, calls } = await setup((c) => (c.url.pathname === "/v1/search" ? apiError(429, "QUOTA_EXCEEDED", { "retry-after": "1" }) : handle(c)));
    await expect(music.search("a")).rejects.toMatchObject({ quotaExceeded: true });
    await expect(music.search("a")).rejects.toMatchObject({ quotaExceeded: true });
    expect(calls).toHaveLength(1);
    await music.play(URI, 0);
    await music.pause();
    expect(p.playing).toBe(false);
  });

  it("refreshes once after a 401 and repeats the call", async () => {
    const { music, calls } = await setup((c) => {
      if (c.url.hostname === "accounts.spotify.com") return json({ access_token: "access-2", expires_in: 3600 });
      return c.headers.get("authorization") === "Bearer access-2" ? json({ tracks: { items: [] } }) : apiError(401);
    });
    await music.search("a");
    expect(calls.map((c) => c.url.hostname)).toEqual(["api.spotify.com", "accounts.spotify.com", "api.spotify.com"]);
  });

  it("asks for a reconnect when a fresh token is refused too", async () => {
    const { music } = await setup((c) => (c.url.hostname === "accounts.spotify.com" ? json({ access_token: "access-2", expires_in: 3600 }) : apiError(401)));
    await expect(music.search("a")).rejects.toMatchObject({ name: "ReconnectNeededError", reason: "rejected" });
  });

  it("retries a dropped connection once, then reports Spotify as unavailable", async () => {
    const { music, calls } = await setup(() => Promise.reject(new TypeError("socket closed")));
    await expect(music.search("a")).rejects.toMatchObject({ name: "SpotifyUnavailableError" });
    expect(calls).toHaveLength(2);
  });
});

describe("playback", () => {
  it("plays exactly one song from the asked position on the chosen device, without the queue", async () => {
    const { p, handle } = player();
    const { music, calls } = await setup(handle);
    music.useDevice({ id: "tv" });
    await music.play(URI, 61_234.4);
    const put = calls.find((c) => c.method === "PUT")!;
    expect(put.url.searchParams.get("device_id")).toBe("tv");
    expect(JSON.parse(put.body)).toEqual({ uris: [URI], position_ms: 61_234 });
    expect(p).toMatchObject({ playing: true, uri: URI });
    expect(calls.some((c) => c.url.pathname.includes("queue"))).toBe(false);
  });

  it("runs commands one after another in the order they were asked for", async () => {
    const { p, handle } = player();
    let busy = 0;
    const { music } = await setup(async (c) => {
      expect(++busy).toBe(1);
      await new Promise((r) => setTimeout(r, 2));
      busy--;
      return handle(c);
    });
    await Promise.all([music.play(URI, 0), music.pause(), music.play(OTHER, 5), music.pause()]);
    expect(p.log).toEqual(["PUT /me/player/play", "PUT /me/player/pause", "PUT /me/player/play", "PUT /me/player/pause"]);
    expect(p).toMatchObject({ playing: false, uri: OTHER });
  });

  it("carries on after a failed command", async () => {
    const { p, handle } = player();
    const { music } = await setup(handle);
    p.devices = [];
    const failed = expect(music.play(URI, 0)).rejects.toMatchObject({ name: "NoDeviceError" });
    await expect(music.pause()).resolves.toBeUndefined();
    await failed;
  });

  it("waits until the state shows the new song, and gives up if it never does", async () => {
    let reads = 0;
    const slow = await setup((c) => {
      if (c.method === "PUT") return empty();
      return json({ is_playing: true, item: { uri: ++reads < 3 ? OTHER : URI }, device: { id: "tv" } });
    });
    slow.music.useDevice({ id: "tv" });
    await slow.music.play(URI, 0);
    expect(reads).toBe(3);

    const never = await setup((c) => (c.method === "PUT" ? empty() : json({ is_playing: false, item: { uri: URI }, device: { id: "tv" } })));
    never.music.useDevice({ id: "tv" });
    await expect(never.music.play(URI, 0)).rejects.toMatchObject({ name: "PlaybackNotConfirmedError" });
  });

  it("accepts the version Spotify swaps in for the host's country", async () => {
    const { music } = await setup((c) => (c.method === "PUT" ? empty() : json({ is_playing: true, item: { uri: OTHER, linked_from: { uri: URI } }, device: { id: "tv" } })));
    music.useDevice({ id: "tv" });
    await music.play(URI, 0);
  });

  it("recognises the song by its place when Spotify swaps in another id without saying so", async () => {
    const at = async (progress_ms: number, device = "tv") => {
      const { music } = await setup((c) => (c.method === "PUT" ? empty() : json({ is_playing: true, progress_ms, item: { uri: OTHER }, device: { id: device } })));
      music.useDevice({ id: "tv" });
      return music.play(URI, 60_000).then(() => "playing", (e: Error) => e.name);
    };
    expect(await at(60_400)).toBe("playing");
    expect(await at(120_000)).toBe("PlaybackNotConfirmedError");
    expect(await at(60_400, "kitchen")).toBe("PlaybackNotConfirmedError");
  });

  it.each([0, 150_000])("moves to the chosen place when Spotify starts the song at %i ms", async (wrong) => {
    const { p, handle } = player();
    const { music, calls, wrong: told } = await setup((c) => {
      const reply = handle(c);
      if (c.url.pathname.endsWith("/play")) p.progress = wrong;
      return reply;
    });
    music.useDevice({ id: "tv" });
    await music.play(URI, 90_000);
    expect(p).toMatchObject({ playing: true, progress: 90_000 });
    expect(calls.find((c) => c.url.pathname.endsWith("/seek"))!.url.searchParams.get("device_id")).toBe("tv");
    expect(told).toMatchObject([{ offMs: wrong ? expect.any(Number) : -90_000, fixed: true }]);
  });

  it("asks again when the jump gets lost, and only counts it once the song has moved", async () => {
    const { p, handle } = player();
    let jumps = 0;
    const { music, wrong } = await setup((c) => {
      if (c.url.pathname.endsWith("/seek") && ++jumps === 1) return empty();
      const reply = handle(c);
      if (c.url.pathname.endsWith("/play")) p.progress = 0;
      return reply;
    });
    music.useDevice({ id: "tv" });
    await music.play(URI, 90_000);
    expect(jumps).toBe(2);
    expect(p.progress).toBe(90_000);
    expect(wrong).toMatchObject([{ fixed: true }]);
  });

  it("leaves a song alone that started in the right place, and one that can't be moved", async () => {
    const { p, handle } = player();
    const right = await setup(handle);
    right.music.useDevice({ id: "tv" });
    await right.music.play(URI, 90_000);
    expect(p.log).toEqual(["PUT /me/player/play"]);
    const stuck = await setup((c) => (c.url.pathname.endsWith("/seek") ? apiError(403) : c.method === "PUT" ? empty() : json({ is_playing: true, progress_ms: 0, item: { uri: URI }, device: { id: "tv" } })));
    stuck.music.useDevice({ id: "tv" });
    await expect(stuck.music.play(URI, 90_000)).resolves.toBeUndefined();
    expect(stuck.wrong).toMatchObject([{ offMs: -90_000, fixed: false }]);
  });

  it("waits for a browser speaker that Spotify's servers don't know yet", async () => {
    const { p, handle } = player();
    p.devices = [];
    const { music, clock } = await setup((c) => {
      if (clock.now - START >= 3_000) p.devices = [device("tv")];
      return handle(c);
    });
    music.useDevice({ id: "tv", name: "Tracklash TV" });
    await music.play(URI, 0);
    expect(p).toMatchObject({ playing: true, device: "tv" });
  });

  it("finds a device that came back under a new id, wakes it and plays", async () => {
    const { p, handle } = player();
    const { music } = await setup(handle);
    p.devices = [device("other"), device("new-id", { name: "Living room" })];
    music.useDevice({ id: "old-id", name: "Living room" });
    await music.play(URI, 0);
    expect(p.log).toEqual(["PUT /me/player/play", "PUT /me/player", "PUT /me/player/play"]);
    expect(p.device).toBe("new-id");
  });

  it("asks for a device instead of guessing between several", async () => {
    const { p, handle } = player();
    const { music } = await setup(handle);
    p.devices = [device("a"), device("b"), device("locked", { is_active: true, is_restricted: true })];
    await expect(music.play(URI, 0)).rejects.toMatchObject({ name: "NoDeviceError" });
    expect((await music.listDevices()).map((d) => d.id)).toEqual(["a", "b"]);
    await music.transfer({ id: "b" });
    await music.play(URI, 0);
    expect(p.device).toBe("b");
  });

  it("treats pausing silence as done, but complains when the music will not stop", async () => {
    const quiet = await setup(player().handle);
    await quiet.music.pause();
    const stuck = await setup((c) => (c.method === "PUT" ? empty() : json({ is_playing: true, item: { uri: URI } })));
    await expect(stuck.music.pause()).rejects.toMatchObject({ name: "PlaybackNotConfirmedError" });
    expect(stuck.calls.filter((c) => c.method === "PUT")).toHaveLength(2);
  });

  it("refuses anything that is not a song", async () => {
    const { music, calls } = await setup(player().handle);
    await expect(music.play(`spotify:album:${ID}`, 0)).rejects.toThrow("track URIs");
    await expect(music.play(URI, -1)).rejects.toThrow("start position");
    expect(calls).toHaveLength(0);
  });
});
