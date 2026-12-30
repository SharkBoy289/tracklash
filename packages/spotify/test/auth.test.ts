import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { LoginError, REFRESH_TOKEN_LIFETIME_MS, ReconnectNeededError } from "../src/index.ts";
import { empty, json, setup, START, tokens } from "./helpers.ts";

const grant = (n: number, extra: object = {}) => json({ access_token: `access-${n}`, token_type: "Bearer", expires_in: 3600, scope: "a b", ...extra });
const expired = tokens({ expiresAt: START - 1 });

describe("login", () => {
  it("sends a PKCE challenge and exchanges the code with the matching verifier and no secret", async () => {
    const { auth, store, calls } = await setup(() => grant(1, { refresh_token: "refresh-1" }), null);
    const url = new URL(auth.authorizeUrl());
    expect(url.origin + url.pathname).toBe("https://accounts.spotify.com/authorize");
    expect(url.searchParams.get("code_challenge_method")).toBe("S256");
    await auth.handleCallback(new URLSearchParams({ code: "abc", state: url.searchParams.get("state")! }));

    const form = new URLSearchParams(calls[0]!.body);
    const verifier = form.get("code_verifier")!;
    expect(verifier).toMatch(/^[\w-]{43,128}$/);
    expect(createHash("sha256").update(verifier).digest("base64url")).toBe(url.searchParams.get("code_challenge"));
    expect(form.get("grant_type")).toBe("authorization_code");
    expect(form.has("client_secret")).toBe(false);
    expect(calls[0]!.headers.has("authorization")).toBe(false);
    expect(await store.load()).toEqual(tokens());
    expect(await auth.status()).toEqual({ connected: true, authorizedAt: START, reconnectBy: START + REFRESH_TOKEN_LIFETIME_MS, saved: true });
  });

  it("refuses an unknown, reused or old state without calling Spotify", async () => {
    const { auth, calls, clock } = await setup(() => grant(1, { refresh_token: "r" }), null);
    const state = () => new URL(auth.authorizeUrl()).searchParams.get("state")!;
    await expect(auth.handleCallback(new URLSearchParams({ code: "c", state: "made-up" }))).rejects.toBeInstanceOf(LoginError);
    const used = state();
    await expect(auth.handleCallback(new URLSearchParams({ error: "access_denied", state: used }))).rejects.toThrow("not granted");
    await expect(auth.handleCallback(new URLSearchParams({ code: "c", state: used }))).rejects.toBeInstanceOf(LoginError);
    const old = state();
    clock.now += 11 * 60_000;
    await expect(auth.handleCallback(new URLSearchParams({ code: "c", state: old }))).rejects.toBeInstanceOf(LoginError);
    expect(calls).toHaveLength(0);
  });
});

describe("refresh", () => {
  it("shares one refresh between callers and saves the rotated token without moving authorizedAt", async () => {
    const { auth, store, calls } = await setup(() => grant(2, { refresh_token: "refresh-2" }), { ...expired, authorizedAt: START - 5000 });
    expect(await Promise.all([auth.getAccessToken(), auth.getAccessToken(), auth.getAccessToken()])).toEqual(["access-2", "access-2", "access-2"]);
    expect(calls).toHaveLength(1);
    expect(await store.load()).toMatchObject({ refreshToken: "refresh-2", authorizedAt: START - 5000 });
  });

  it("keeps the old refresh token when Spotify sends none", async () => {
    const { auth, store } = await setup(() => grant(2), expired);
    await auth.getAccessToken();
    expect((await store.load())?.refreshToken).toBe("refresh-1");
  });

  it("turns invalid_grant into 'reconnect needed', forgets the tokens and does not retry", async () => {
    const { auth, store, calls } = await setup(() => json({ error: "invalid_grant" }, 400), expired);
    await expect(auth.getAccessToken()).rejects.toMatchObject({ name: "ReconnectNeededError", reason: "invalid_grant" });
    await expect(auth.getAccessToken()).rejects.toBeInstanceOf(ReconnectNeededError);
    expect(calls).toHaveLength(1);
    expect(await store.load()).toBeNull();
  });

  it("keeps the login through a Spotify outage, and keeps using a token that still works", async () => {
    const down = await setup(() => empty(503), expired);
    await expect(down.auth.getAccessToken()).rejects.toMatchObject({ status: 503 });
    expect(await down.store.load()).not.toBeNull();
    const early = await setup(() => empty(503), tokens({ expiresAt: START + 60_000 }));
    expect(await early.auth.getAccessToken()).toBe("access-1");
  });

  it("does not bring back a login that was disconnected while refreshing", async () => {
    let answer!: (r: Response) => void;
    const { auth, store } = await setup(() => new Promise<Response>((r) => (answer = r)), expired);
    const token = auth.getAccessToken();
    await new Promise((r) => setTimeout(r));
    await auth.disconnect();
    answer(grant(2, { refresh_token: "refresh-2" }));
    await expect(token).rejects.toBeInstanceOf(ReconnectNeededError);
    expect(await store.load()).toBeNull();
  });

  it("keeps a rotated token in memory when saving fails, says so, and saves it later", async () => {
    const { auth, store } = await setup(() => grant(2, { refresh_token: "refresh-2" }), expired);
    const save = store.save.bind(store);
    store.save = async () => {
      throw new Error("disk full");
    };
    expect(await auth.getAccessToken()).toBe("access-2");
    expect((await auth.status()).saved).toBe(false);
    store.save = save;
    await auth.getAccessToken();
    expect((await auth.status()).saved).toBe(true);
    expect((await store.load())?.refreshToken).toBe("refresh-2");
  });
});
