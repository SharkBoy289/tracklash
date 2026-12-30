import type { HostMusicStatus } from "@tracklash/protocol";
import { expect, it } from "vitest";
import { loginWarning } from "../src/recovery.ts";

const DAY = 86_400_000;
const now = new Date(2026, 11, 24, 12).getTime();
const status = (days: number, over: Partial<HostMusicStatus> = {}): HostMusicStatus => ({
  mode: "spotify", hasClientId: true, ownClientId: true, connected: true, reconnectBy: now + days * DAY, output: null, redirectUri: "", ...over,
});

it("warns from 14 days before the login ends, with the date", () => {
  expect(loginWarning(status(14.1), now)).toBeNull();
  expect(loginWarning(status(14), now)).toBe("Your Spotify login runs out on January 7.");
  expect(loginWarning(status(0.5), now)).toContain("runs out on December 25");
  expect(loginWarning(status(-1), now)).toBe("Your Spotify login ran out on December 23.");
});
it("has nothing to say without a login", () => {
  expect(loginWarning(null, now)).toBeNull();
  expect(loginWarning(status(1, { mode: "fake", connected: false, reconnectBy: null }), now)).toBeNull();
  expect(loginWarning(status(1, { connected: false }), now)).toBeNull();
});
