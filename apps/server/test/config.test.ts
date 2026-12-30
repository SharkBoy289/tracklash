import { describe, expect, it } from "vitest";
import { readConfig } from "../src/config.ts";

describe("settings", () => {
  const clientId = "0123456789abcdef0123456789abcdef";
  const ready = { NODE_ENV: "production", PUBLIC_URL: "https://game.example.com", SPOTIFY_CLIENT_ID: clientId, SPOTIFY_TOKEN_KEY: "x" };
  it("starts real Spotify on a server only when everything that protects it is there", () => {
    expect(readConfig(ready)).toMatchObject({ fake: false, publicUrl: "https://game.example.com", clientId, behindFly: false });
    for (const name of ["PUBLIC_URL", "SPOTIFY_CLIENT_ID", "SPOTIFY_TOKEN_KEY"]) expect(() => readConfig({ ...ready, [name]: "" }), name).toThrow(name);
    expect(readConfig({ NODE_ENV: "production", SPOTIFY: "fake" })).toMatchObject({ fake: true, publicUrl: null });
  });
  it("needs nothing at home", () => expect(readConfig({})).toEqual({ fake: false, demo: false, port: 3100, publicUrl: null, clientId: null, behindFly: false }));
  it("is always public on Fly, even if the address was forgotten", () =>
    expect(readConfig({ FLY_APP_NAME: "my-game", SPOTIFY: "fake" })).toMatchObject({ publicUrl: "https://my-game.fly.dev", behindFly: true }));
  it.each(["http://game.example.com", "game.example.com", "https://game.example.com/tv", "https://u:p@game.example.com"])("refuses %s as the address", (url) =>
    expect(() => readConfig({ PUBLIC_URL: url })).toThrow("PUBLIC_URL"));
  it("refuses a Client ID that can't be one, without repeating it", () => {
    const run = () => readConfig({ SPOTIFY_CLIENT_ID: "secret something" });
    expect(run).toThrow("SPOTIFY_CLIENT_ID");
    expect(run).not.toThrow("something");
  });
});
