import { expect, it, vi } from "vitest";
import { lanAddress } from "../src/app.ts";
import { FakeSpotify } from "../src/fake-spotify.ts";
import { Jukebox } from "../src/jukebox.ts";

class Stubborn extends FakeSpotify {
  playing: string | null = null;
  failures = 0;
  override async play(uri: string) {
    this.playing = uri;
  }
  override async pause() {
    if (this.failures-- > 0) throw new Error("429");
    this.playing = null;
  }
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

it("keeps trying to stop a song, so it doesn't run on through the vote", async () => {
  const music = new Stubborn();
  const box = new Jukebox(music, () => 0, [5, 5, 5]);
  await box.play("a", 0);
  music.failures = 3;
  await expect(box.pause()).rejects.toThrow("429");
  await vi.waitFor(() => expect(music.playing).toBeNull());
});

it("never lets an old retry stop the next song", async () => {
  const music = new Stubborn();
  const box = new Jukebox(music, () => 0, [10, 10, 10]);
  await box.play("a", 0);
  music.failures = 1;
  await expect(box.pause()).rejects.toThrow("429");
  await box.play("b", 0);
  await wait(50);
  expect(music.playing).toBe("b");
});

it("shows the address of the real network, not of a virtual machine", () => {
  const card = (address: string) => [{ address, family: "IPv4", internal: false }] as unknown as NonNullable<ReturnType<typeof import("node:os").networkInterfaces>[string]>;
  expect(lanAddress({ bridge100: card("192.168.64.1"), en0: card("10.0.0.5") })).toBe("10.0.0.5");
  expect(lanAddress({ bridge100: card("192.168.64.1") })).toBe("192.168.64.1");
  expect(lanAddress({ en0: card("100.64.0.2") })).toBeNull();
});
