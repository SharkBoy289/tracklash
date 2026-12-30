import { spawn, type ChildProcess } from "node:child_process";
import { expect, join, pixel, test } from "./helpers.ts";

/** The game as it runs on the internet: a public address, where everybody hosts with their own Spotify. Chrome treats 127.0.0.1 like https. */
const PORT = 3471;
const url = `http://127.0.0.1:${PORT}`;
const LINK = "https://open.spotify.com/track/AAAAAAAAAAAAAAAAAAAAA7?si=1";
// One server on a fixed port, so both tests run in the same worker.
test.describe.configure({ mode: "serial" });
let server: ChildProcess;
test.beforeAll(async () => {
  server = spawn(process.execPath, ["--import", "tsx", "test/pretend-server.ts"], { cwd: "apps/server", env: { ...process.env, PORT: String(PORT), ONLINE: "1" }, stdio: ["ignore", "ignore", "inherit"] });
  await expect.poll(() => fetch(`${url}/healthz`).then((r) => r.ok, () => false), { timeout: 15_000 }).toBe(true);
});
test.afterAll(() => void server.kill());

test("hosts connect their own Spotify, and a song shared from Spotify waits for picking to start", async ({ browser }, info) => {
  const big = async (account: string) => (await browser.newContext({ baseURL: url, viewport: { width: 1920, height: 1080 }, extraHTTPHeaders: { "x-spotify-account": account } })).newPage();
  // Somebody Spotify doesn't let in is told what to do.
  const guest = await big("guest");
  await guest.goto("/tv");
  await expect(guest.getByRole("button", { name: "Open a room" })).toHaveCount(0);
  await guest.getByRole("link", { name: "Connect Spotify" }).click();
  await expect(guest.getByRole("alert")).toContainText("guest list");
  await guest.screenshot({ path: info.outputPath("9-not-invited-tv.png") });

  // The plain address, on a big screen, offers to host.
  const tv = await big("ana");
  await tv.goto("/");
  await tv.screenshot({ path: info.outputPath("9-front-page.png") });
  await tv.getByRole("link", { name: "Host a game" }).click();
  await tv.screenshot({ path: info.outputPath("9-connect-tv.png") });
  await tv.getByRole("link", { name: "Connect Spotify" }).click();
  const code = await tv.getByTestId("room-code").innerText();
  await tv.reload();
  await expect(tv.getByTestId("room-code")).toHaveText(code);
  await expect(tv.getByRole("button", { name: "Disconnect Spotify" })).toBeVisible();
  await tv.screenshot({ path: info.outputPath("9-speaker-tv.png") });
  await tv.getByRole("button", { name: /Living Room/ }).click();
  await expect(tv.getByText("Playing on Living Room.")).toBeVisible();
  await tv.getByRole("button", { name: "Close" }).click();
  // A second host has a room of their own at the same time.
  const second = await big("bo");
  await second.goto("/tv");
  await second.getByRole("link", { name: "Connect Spotify" }).click();
  await expect(second.getByTestId("room-code")).not.toHaveText(code);

  // Shared before joining any room, inside a sentence.
  const ana = await (await browser.newContext({ ...pixel, baseURL: url })).newPage();
  await ana.goto(`/share?${new URLSearchParams({ title: "A Song", text: `Here's a song for you: ${LINK}` })}`);
  await expect(ana.getByText("Got your song.")).toBeVisible();
  expect(new URL(ana.url()).search).toBe("");
  await ana.screenshot({ path: info.outputPath("9-shared-join-phone.png") });
  await expect(ana.getByRole("link", { name: "Host a game" })).toBeHidden();
  await ana.getByLabel("Room code").fill(code);
  await ana.getByLabel("Your name").fill("Ana");
  await ana.getByRole("button", { name: "Join" }).click();
  await expect(ana.getByTestId("my-name")).toHaveText("Ana");
  await expect(ana.getByText("Got your song.")).toBeVisible();
  const bo = await join(browser, url, code, "Bo");
  await join(browser, url, code, "Cy");

  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await expect(ana.getByText("Got your song.")).toBeVisible();
  await tv.request.post("/test/advance/4000");
  await expect(ana.getByRole("heading", { name: "Linked" })).toBeVisible();
  await ana.getByRole("button", { name: "Lock it in" }).click();
  await expect(ana.getByText("Locked in")).toBeVisible();

  // Shared while picking, with a seat already saved: straight to the song.
  await bo.goto(`/share?${new URLSearchParams({ text: "https://spotify.link/abc" })}`);
  await expect(bo.getByRole("heading", { name: "Linked" })).toBeVisible();
  // And something that isn't a song says so.
  await ana.goto("/share?text=hello");
  await expect(ana.getByText("There was no song link")).toBeVisible();
  await ana.getByRole("button", { name: "OK" }).click();
  await expect(ana.getByText("There was no song link")).toHaveCount(0);
});

test("the page can be installed as an app that Android offers for sharing", async ({ request }) => {
  const page = await (await request.get(`${url}/`)).text();
  expect(page).toContain('rel="manifest" href="/manifest.webmanifest"');
  const reply = await request.get(`${url}/manifest.webmanifest`);
  expect(reply.headers()["content-type"]).toContain("application/manifest+json");
  const manifest = await reply.json();
  expect(manifest.share_target).toMatchObject({ action: "/share", method: "GET" });
  for (const icon of manifest.icons) expect((await request.get(url + icon.src)).headers()["content-type"], icon.src).toBe(icon.type);
});
