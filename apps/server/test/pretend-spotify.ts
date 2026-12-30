export const CLIENT = "0123456789abcdef0123456789abcdef";
export const id = (n: number) => String(n).padStart(22, "A");
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const no = (status: number, headers?: Record<string, string>) => json({ error: { status, message: "no" } }, status, headers);

/** A pretend Spotify: one account, one player, and any search finds three songs. Nothing leaves the test. */
export function pretendSpotify() {
  const state = {
    playing: null as string | null, device: null as string | null, position: 0, played: [] as string[], songs: 0,
    /** Songs that started while another one was still running. */
    overlaps: 0,
    /** The login is dead until somebody logs in again. */
    revoked: false,
    /** The internet is gone: nothing gets an answer, and a song that plays keeps playing. */
    offline: false,
    /** Seconds Spotify wants to be left alone. */
    retryAfter: null as number | null,
    devices: [{ id: "tv", name: "Living Room" }],
    /** Every request except the login ones, as "GET /me/player". */
    calls: [] as string[],
  };
  const track = (n: number, name: string) => ({ uri: `spotify:track:${id(n)}`, name, duration_ms: 200_000, artists: [{ name: `Artist ${n}` }] });
  const fetcher = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    if (state.offline) throw new TypeError("fetch failed");
    if (url.href === "https://accounts.spotify.com/api/token") {
      const again = String(init.body).includes("authorization_code");
      if (again) state.revoked = false;
      return state.revoked ? json({ error: "invalid_grant" }, 400) : json({ access_token: "secret-access", refresh_token: "secret-refresh", expires_in: 3600, scope: "" });
    }
    const call = `${init.method ?? "GET"} ${url.pathname.slice(3)}`;
    state.calls.push(call);
    if (new Headers(init.headers).get("authorization") !== "Bearer secret-access" || state.revoked) return no(401);
    if (state.retryAfter !== null) return no(429, { "retry-after": String(state.retryAfter) });
    switch (call) {
      case "GET /me": return json({ id: "owner" });
      case "GET /search": return json({ tracks: { items: [0, 1, 2].map(() => track(++state.songs, `${url.searchParams.get("q")} ${state.songs}`)) } });
      case "GET /me/player/devices": return json({ devices: state.devices.map((d) => ({ ...d, type: "TV", is_active: false, is_restricted: false })) });
      case "PUT /me/player": return state.devices.some((d) => d.id === (JSON.parse(String(init.body)) as { device_ids: string[] }).device_ids[0]) ? new Response(null, { status: 204 }) : no(404);
      case "PUT /me/player/play": {
        const device = url.searchParams.get("device_id");
        if (!state.devices.some((d) => d.id === device)) return no(404);
        const body = JSON.parse(String(init.body)) as { uris: string[]; position_ms: number };
        if (state.playing) state.overlaps++;
        Object.assign(state, { playing: body.uris[0], position: body.position_ms, device });
        state.played.push(body.uris[0]!);
        return new Response(null, { status: 204 });
      }
      case "PUT /me/player/pause":
        state.playing = null;
        return new Response(null, { status: 204 });
      case "GET /me/player": return json({ is_playing: state.playing !== null, progress_ms: state.position, item: state.playing && { uri: state.playing }, device: { id: state.device } });
    }
    if (url.pathname === `/v1/tracks/${id(7)}`) return json(track(7, "Linked"));
    if (url.pathname === `/v1/tracks/${id(8)}`) return json({ ...track(8, "Blocked here"), is_playable: false });
    if (url.pathname.startsWith("/v1/tracks/")) return no(404);
    throw new Error(`unexpected call to ${init.method} ${url}`);
  }) as typeof fetch;
  return {
    state, fetcher,
    /** The device goes away, and its music with it. */
    unplug() {
      state.devices = [];
      state.playing = null;
    },
  };
}

/** Several accounts, each with its own player. Logging in with the code "ana" gets Ana's. "guest" isn't on the app's list. */
export function pretendAccounts() {
  const login = { seconds: 3600, banned: new Set(["guest"]), down: false };
  const accounts = new Map<string, ReturnType<typeof pretendSpotify>>();
  const account = (name: string) => {
    if (!accounts.has(name)) accounts.set(name, pretendSpotify());
    return accounts.get(name)!;
  };
  const fetcher = (async (input: string, init: RequestInit = {}) => {
    const url = new URL(input);
    if (url.href === "https://accounts.spotify.com/api/token") {
      const form = new URLSearchParams(String(init.body));
      const name = form.get("code") ?? form.get("refresh_token")!.replace("secret-refresh-", "");
      const reply = await account(name).fetcher(input, init);
      return reply.ok ? json({ access_token: `secret-access-${name}`, refresh_token: `secret-refresh-${name}`, expires_in: login.seconds, scope: "" }) : reply;
    }
    if (url.hostname === "spotify.link") return new Response(null, { status: 302, headers: { location: `https://open.spotify.com/track/${id(7)}` } });
    const name = new Headers(init.headers).get("authorization")!.replace("Bearer secret-access-", "");
    if (login.banned.has(name)) return no(403);
    if (url.pathname === "/v1/me" && login.down) return no(503);
    if (url.pathname === "/v1/me") return account(name).state.revoked ? no(401) : json({ id: name });
    return account(name).fetcher(input, { ...init, headers: { authorization: "Bearer secret-access" } });
  }) as typeof fetch;
  return { account, fetcher, login };
}
