import { randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { EncryptedFileTokenStore, parseEncryptionKey, TokenStoreError } from "../src/index.ts";
import { tokens } from "./helpers.ts";

let dir: string;
beforeEach(async () => void (dir = await mkdtemp(join(tmpdir(), "tracklash-"))));
afterEach(() => rm(dir, { recursive: true, force: true }));

it("round-trips tokens through a private, unreadable file and leaves no temp files", async () => {
  const path = join(dir, "deep", "tokens.json");
  const key = randomBytes(32);
  const store = new EncryptedFileTokenStore({ path, key });
  expect(await store.load()).toBeNull();
  await store.save(tokens());
  await store.save(tokens({ refreshToken: "refresh-2" }));
  expect(await new EncryptedFileTokenStore({ path, key }).load()).toEqual(tokens({ refreshToken: "refresh-2" }));
  expect(await readFile(path, "utf8")).not.toContain("refresh");
  expect((await stat(path)).mode & 0o777).toBe(0o600);
  expect(await readdir(join(dir, "deep"))).toEqual(["tokens.json"]);
  await store.clear();
  expect(await store.load()).toBeNull();
});

it("rejects a wrong key and a changed file, and keeps the file", async () => {
  const path = join(dir, "tokens.json");
  const key = randomBytes(32);
  await new EncryptedFileTokenStore({ path, key }).save(tokens());
  await expect(new EncryptedFileTokenStore({ path, key: randomBytes(32) }).load()).rejects.toBeInstanceOf(TokenStoreError);
  const file = JSON.parse(await readFile(path, "utf8"));
  const data = Buffer.from(file.data, "base64");
  data[0]! ^= 1;
  await writeFile(path, JSON.stringify({ ...file, data: data.toString("base64") }));
  await expect(new EncryptedFileTokenStore({ path, key }).load()).rejects.toBeInstanceOf(TokenStoreError);
  expect((await stat(path)).size).toBeGreaterThan(0);
});

it("reads base64 and hex keys and refuses anything else", () => {
  const key = randomBytes(32);
  expect(parseEncryptionKey(key.toString("base64"))).toEqual(key);
  expect(parseEncryptionKey(` ${key.toString("hex")}\n`)).toEqual(key);
  for (const bad of [undefined, "", "password", randomBytes(16).toString("base64")]) expect(() => parseEncryptionKey(bad)).toThrow(TokenStoreError);
});
