import { spawnSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { readConfig } from "../src/config.ts";
import { hashPassword, isPassword, parsePasswordHash } from "../src/password.ts";

describe("settings", () => {
  const hash = `scrypt.15.8.3.${"a".repeat(22)}.${"b".repeat(43)}`;
  const ready = { NODE_ENV: "production", PUBLIC_URL: "https://game.example.com", HOST_PASSWORD_HASH: hash, SPOTIFY_TOKEN_KEY: "x" };
  it("starts real Spotify on a server only when everything that protects it is there", () => {
    expect(readConfig(ready)).toMatchObject({ fake: false, publicUrl: "https://game.example.com", behindFly: false });
    for (const name of ["PUBLIC_URL", "HOST_PASSWORD_HASH", "SPOTIFY_TOKEN_KEY"]) expect(() => readConfig({ ...ready, [name]: "" }), name).toThrow(name);
    expect(readConfig({ NODE_ENV: "production", SPOTIFY: "fake" })).toMatchObject({ fake: true, publicUrl: null });
  });
  it("needs nothing at home", () => expect(readConfig({})).toEqual({ fake: false, demo: false, port: 3100, publicUrl: null, passwordHash: null, behindFly: false }));
  it("is always public on Fly, even if the address was forgotten", () =>
    expect(readConfig({ FLY_APP_NAME: "my-game", SPOTIFY: "fake" })).toMatchObject({ publicUrl: "https://my-game.fly.dev", behindFly: true }));
  it.each(["http://game.example.com", "game.example.com", "https://game.example.com/tv", "https://u:p@game.example.com"])("refuses %s as the address", (url) =>
    expect(() => readConfig({ PUBLIC_URL: url })).toThrow("PUBLIC_URL"));
  it("never repeats a password that was pasted instead of the hash", () => {
    const run = () => readConfig({ HOST_PASSWORD_HASH: "correct horse battery" });
    expect(run).toThrow("pnpm host-password");
    expect(run).not.toThrow("horse");
  });
});

describe("the host password", () => {
  it("matches only itself, and is salted", async () => {
    const [one, two] = await Promise.all([hashPassword("correct horse battery"), hashPassword("correct horse battery")]);
    expect(one).not.toBe(two);
    expect(await isPassword("correct horse battery", parsePasswordHash(one!))).toBe(true);
    expect(await isPassword("correct horse batterz", parsePasswordHash(one!))).toBe(false);
  });
  it("the script prints the hash and never the password", async () => {
    const run = (input: string) => spawnSync(process.execPath, ["--import", "tsx", "scripts/host-password.ts"], { input, encoding: "utf8" });
    const good = run("correct horse battery\n");
    expect(await isPassword("correct horse battery", parsePasswordHash(good.stdout))).toBe(true);
    const short = run("short\n");
    expect(short).toMatchObject({ status: 1, stdout: "" });
    expect(good.stderr + short.stderr).not.toMatch(/horse|short\n/);
  });
});
