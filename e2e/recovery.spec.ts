import { spawn, type ChildProcess } from "node:child_process";
import type { Page } from "@playwright/test";
import { expect, join, openRoom, test } from "./helpers.ts";

const PORT = 3510;
const url = `http://127.0.0.1:${PORT}`;

/** Stands in for Spotify's browser player. Like the real one, it is silent until the page was clicked. */
const PLAYER = `
  window.Spotify = { Player: class {
    listeners = {};
    addListener(event, run) { this.listeners[event] = run; }
    async activateElement() {}
    async pause() {}
    disconnect() {}
    async connect() {
      const device_id = "tab-" + Math.random().toString(36).slice(2);
      await fetch("/test/spotify", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ devices: [{ id: device_id, name: "Tracklash TV" }] }) });
      this.listeners.ready({ device_id });
      if (!navigator.userActivation.hasBeenActive) this.listeners.autoplay_failed({});
      return true;
    }
  } };
  window.onSpotifyWebPlaybackSDKReady();
`;

// Playwright can't catch redirects, so the browser itself must not find Spotify's servers either.
test.use({ launchOptions: { args: ["--host-resolver-rules=MAP *.spotify.com ~NOTFOUND, MAP *.scdn.co ~NOTFOUND"] } });

let server: ChildProcess | undefined;
async function startPretend() {
  server = spawn(process.execPath, ["--import", "tsx", "test/pretend-server.ts"], { cwd: "apps/server", env: { ...process.env, PORT: String(PORT) }, stdio: ["ignore", "ignore", "inherit"] });
  await expect.poll(() => fetch(`${url}/healthz`).then((r) => r.ok, () => false), { timeout: 15_000 }).toBe(true);
}
test.afterEach(() => {
  server?.kill();
  server = undefined;
});

/** Playwright's own look at the page counts as a click for Chrome. Here only real clicks do, as for a host who just reloaded. */
const REAL_CLICKS = () => {
  let clicked = false;
  addEventListener("click", (e) => (clicked ||= e.isTrusted), true);
  Object.defineProperty(navigator, "userActivation", { get: () => ({ hasBeenActive: clicked, isActive: clicked }) });
};

test("the TV is reloaded mid-song, then Spotify logs out, and the game goes on by itself both times", async ({ browser }, info) => {
  await startPretend();
  const { tv, code } = await openRoom(browser, url);
  await tv.addInitScript(REAL_CLICKS);
  await tv.context().route("https://sdk.scdn.co/**", (r) => r.fulfill({ contentType: "text/javascript", body: PLAYER }));
  const spotify = async () => (await tv.request.get("/test/spotify")).json() as Promise<{ playing: string | null; played: string[]; overlaps: number }>;
  const change = (state: object) => tv.request.post("/test/spotify", { data: state });
  const skip = (ms: number) => tv.request.post(`/test/advance/${ms}`);

  await tv.request.post("/api/host/spotify/client", { data: { clientId: "0123456789abcdef0123456789abcdef" } });
  await tv.goto(`${url}/api/host/spotify/login`);
  await expect(tv.getByTestId("room-code")).toHaveText(code);
  await tv.getByRole("button", { name: "This screen" }).click();
  await expect(tv.getByText("Playing on this screen.")).toBeVisible();
  await tv.getByRole("button", { name: "Close" }).click();

  const phones: Page[] = [];
  for (const name of ["Ana", "Bo", "Cy"]) phones.push(await join(browser, url, code, name));
  await phones[0]!.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await skip(4_000);
  for (const [i, p] of phones.entries()) {
    await p.getByLabel("Search for a song").fill(`tune ${i}`);
    await p.getByRole("listitem").getByRole("button").first().click();
    await p.getByRole("button", { name: "Lock it in" }).click();
    if (i < 2) await expect(p.getByText("Locked in")).toBeVisible();
  }
  await expect(tv.getByText("Song 1 of 3")).toBeVisible({ timeout: 10_000 });
  await skip(2_000);
  await expect.poll(async () => (await spotify()).playing).not.toBeNull();
  const song = (await spotify()).playing;

  await change({ devices: [], playing: null });
  await tv.reload();
  const sound = tv.getByRole("button", { name: "Turn the sound on" });
  await expect(sound).toBeVisible();
  await expect(phones[1]!.getByText("The speaker went away")).toBeVisible();
  await tv.waitForTimeout(500);
  await tv.screenshot({ path: info.outputPath("11-sound-off-tv.png") });
  await phones[0]!.screenshot({ path: info.outputPath("11-sound-off-phone.png") });
  const box = (await sound.boundingBox())!;
  expect(box.width).toBeGreaterThan(500);
  await sound.click();
  await expect(tv.getByText("We're back")).toBeVisible();
  await tv.screenshot({ path: info.outputPath("11-back-tv.png") });
  await expect(tv.getByText("We're back")).toHaveCount(0, { timeout: 6_000 });
  await expect(tv.getByText("Song 1 of 3")).toBeVisible();
  await expect.poll(async () => (await spotify()).playing).toBe(song);

  await change({ revoked: true });
  await skip(40_000);
  const again = tv.getByRole("link", { name: "Connect Spotify again" });
  await expect(again).toBeVisible({ timeout: 10_000 });
  await expect(phones[1]!.getByText("Spotify logged out")).toBeVisible();
  await tv.screenshot({ path: info.outputPath("11-logged-out-tv.png") });
  const [tab] = await Promise.all([tv.context().waitForEvent("page"), again.click()]);
  await expect(tab.getByText("Close this tab")).toBeVisible();
  await tab.close();
  await expect(again).toHaveCount(0);
  await expect.poll(async () => new Set((await spotify()).played).size, { timeout: 15_000 }).toBeGreaterThan(1);
  expect((await spotify()).overlaps).toBe(0);
  await expect(tv.getByRole("button", { name: "Turn the sound on" })).toHaveCount(0);
});

test("the TV lobby warns two weeks before the Spotify login ends", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  await tv.setViewportSize({ width: 1280, height: 720 });
  const ends = Date.now() + 10 * 86_400_000;
  await tv.route("**/api/host/spotify", (r) => r.fulfill({
    json: { mode: "spotify", hasClientId: true, ownClientId: true, connected: true, reconnectBy: ends, output: { id: "a", name: "Living Room TV" }, redirectUri: "" },
  }));
  await tv.reload();
  await expect(tv.getByTestId("room-code")).toHaveText(code);
  const date = new Date(ends).toLocaleDateString("en-US", { month: "long", day: "numeric" });
  await expect(tv.locator(".banner")).toContainText(`Your Spotify login runs out on ${date}.`);
  await expect(tv.getByRole("link", { name: "Connect again now" })).toBeVisible();
  await tv.screenshot({ path: info.outputPath("11-login-warning-tv.png") });
});
