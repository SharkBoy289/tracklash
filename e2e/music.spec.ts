import type { HostMusicStatus } from "../packages/protocol/src/index.ts";
import { expect, join, openRoom, test } from "./helpers.ts";

const base: HostMusicStatus = {
  mode: "fake", hasClientId: false, connected: false, reconnectBy: null, output: null, redirectUri: "http://127.0.0.1:8888/callback",
};

/** The server's side is covered by host-music.test.ts. Here the browser gets canned answers, so no Spotify is involved. */
test("the music panel walks the host through connecting, beside a full lobby", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  await tv.setViewportSize({ width: 1280, height: 720 });
  let status = base;
  const sent: string[] = [];
  await tv.route("**/api/host/spotify**", (r) => r.fulfill({ json: status }));
  await tv.route("**/api/host/spotify/**", (r) => {
    const path = new URL(r.request().url()).pathname.split("/spotify")[1]!;
    sent.push(`${path} ${r.request().postData() ?? ""}`);
    if (path === "/login") return r.fulfill({ contentType: "text/html", body: "spotify login" });
    if (path === "/devices") return r.fulfill({ json: [{ id: "a", name: "Living Room TV" }, { id: "b", name: "Kitchen speaker" }] });
    if (path === "/test") return r.fulfill({ json: { title: "Test Song" } });
    if (path === "/output") status = { ...status, output: JSON.parse(r.request().postData()!) };
    return r.fulfill({ json: { ok: true } });
  });
  await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((i) => join(browser, serverUrl, code, `Maximilian ${i}`)));
  const check = async (name: string) => {
    await tv.waitForTimeout(400);
    await tv.screenshot({ path: info.outputPath(`9-${name}-tv.png`) });
    for (const part of ["dialog", ".join", ".seats", ".options"]) {
      const box = (await tv.locator(part).boundingBox())!;
      expect(box.y, `${name}: ${part} is cut off at the top`).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height, `${name}: ${part} is cut off at the bottom`).toBeLessThanOrEqual(720);
    }
  };

  await tv.reload();
  await tv.getByRole("button", { name: "Connect Spotify" }).click();
  await expect(tv.getByText("Practice mode:")).toBeVisible();
  await check("setup");
  await tv.getByLabel("Client ID").fill("0123456789abcdef0123456789abcdef");
  await tv.getByRole("dialog").getByRole("button", { name: "Connect Spotify" }).click();
  await expect(tv.getByText("spotify login")).toBeVisible();
  expect(sent[0]).toBe('/client {"clientId":"0123456789abcdef0123456789abcdef"}');

  status = { ...base, hasClientId: true };
  await tv.goto(`${serverUrl}/tv?spotify=failed`);
  await expect(tv.getByRole("alert")).toContainText("didn't connect");
  await check("failed");

  status = { ...status, mode: "spotify", connected: true };
  await tv.goto(`${serverUrl}/tv`);
  await expect(tv.getByTestId("room-code")).toHaveText(code);
  await tv.getByRole("button", { name: "Living Room TV" }).click();
  await expect(tv.getByText("Playing on Living Room TV.")).toBeVisible();
  await tv.getByRole("button", { name: "Test the sound" }).click();
  await expect(tv.getByText("Playing 8 seconds of Test Song.")).toBeVisible();
  await check("connected");
  await tv.getByRole("button", { name: "Close" }).click();
  await expect(tv.getByRole("button", { name: "Playing on Living Room TV" })).toBeVisible();
  await tv.screenshot({ path: info.outputPath("9-ready-tv.png") });
});
