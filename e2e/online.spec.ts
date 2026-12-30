import { spawn, type ChildProcess } from "node:child_process";
import { hashPassword } from "../apps/server/src/password.ts";
import { expect, join, pixel, test } from "./helpers.ts";

/** The game as it runs on the internet: a public address and a host password. Chrome treats 127.0.0.1 like https. */
const PORT = 3471;
const url = `http://127.0.0.1:${PORT}`;
const PASSWORD = "correct horse battery";
const LINK = "https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl?si=1";
// One server on a fixed port, so both tests run in the same worker.
test.describe.configure({ mode: "serial" });
let server: ChildProcess;
test.beforeAll(async () => {
  server = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], {
    cwd: "apps/server",
    env: { ...process.env, PORT: String(PORT), SPOTIFY: "fake", TRACKLASH_TEST_CLOCK: "1", TRACKLASH_DATA: test.info().outputPath("data"), PUBLIC_URL: url, HOST_PASSWORD_HASH: await hashPassword(PASSWORD) },
    stdio: ["ignore", "pipe", "inherit"],
  });
  await new Promise<void>((resolve, reject) => {
    server.once("exit", (code) => reject(new Error(`server exited with ${code}`)));
    server.stdout!.on("data", (d) => String(d).includes("TV:") && resolve());
  });
});
test.afterAll(() => void server.kill());

test("the host signs in, and a song shared from Spotify waits for picking to start", async ({ browser }, info) => {
  const tv = await (await browser.newContext({ baseURL: url, viewport: { width: 1920, height: 1080 } })).newPage();
  // The plain address, on a big screen, offers to host.
  await tv.goto("/");
  await tv.screenshot({ path: info.outputPath("9-front-page.png") });
  await tv.getByRole("link", { name: "Host a game" }).click();
  await expect(tv.getByLabel("Host password")).toBeVisible();
  await tv.screenshot({ path: info.outputPath("9-sign-in-tv.png") });
  await expect(tv.getByRole("button", { name: "Open a room" })).toHaveCount(0);
  await tv.getByLabel("Host password").fill("not the password");
  await tv.getByRole("button", { name: "Sign in" }).click();
  await expect(tv.getByRole("alert")).toHaveText("That's not the password.");
  await tv.getByLabel("Host password").fill(PASSWORD);
  await tv.getByRole("button", { name: "Sign in" }).click();
  const code = await tv.getByTestId("room-code").innerText();
  await tv.reload();
  await expect(tv.getByTestId("room-code")).toHaveText(code);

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
  await expect(ana.getByRole("heading", { name: "Song From Link CbNl" })).toBeVisible();
  await ana.getByRole("button", { name: "Lock it in" }).click();
  await expect(ana.getByText("Locked in")).toBeVisible();

  // Shared while picking, with a seat already saved: straight to the song.
  await bo.goto(`/share?${new URLSearchParams({ text: "https://spotify.link/abc" })}`);
  await expect(bo.getByRole("heading", { name: "Song From A Short Link" })).toBeVisible();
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
