import type { Page, WebSocketRoute } from "@playwright/test";
import { expect, join, openRoom, pixel, test } from "./helpers.ts";

/** Lets a test cut a phone off the way iOS does when you switch to another app. */
async function cuttable(page: Page) {
  let away = false;
  let live: WebSocketRoute | null = null;
  await page.routeWebSocket(/socket\.io/, (ws) => {
    if (away) return void ws.close();
    live = ws;
    ws.connectToServer();
  });
  return {
    leave: async () => {
      away = true;
      await live?.close();
    },
    back: () => (away = false),
  };
}

test("a player leaves for the Spotify app, everyone else finishes, and the pasted link still counts", async ({ browser, serverUrl }) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const ana = await join(browser, serverUrl, code, "Ana");
  const bo = await join(browser, serverUrl, code, "Bo");
  const dana = await (await browser.newContext({ ...pixel, baseURL: serverUrl })).newPage();
  const line = await cuttable(dana);
  await dana.goto(`/?code=${code}`);
  await dana.getByLabel("Your name").fill("Dana");
  await dana.getByRole("button", { name: "Join" }).click();
  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await tv.request.post("/test/advance/4000");
  await expect(dana.getByLabel("Search for a song")).toBeVisible();

  await line.leave();
  await expect(dana.getByText("Reconnecting")).toBeVisible();
  for (const [i, p] of [ana, bo].entries()) {
    await p.getByLabel("Search for a song").fill(`tune ${i}`);
    await p.getByRole("listitem").getByRole("button").first().click();
    await p.getByRole("button", { name: "Lock it in" }).click();
    await expect(p.getByText("Locked in")).toBeVisible();
  }
  await tv.request.post("/test/advance/20000");
  await expect(tv.getByText("Waiting for Dana")).toBeVisible();

  // Back from Spotify: the link is pasted before the phone has reconnected.
  await dana.getByLabel("Search for a song").fill("https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl");
  await dana.waitForTimeout(300);
  line.back();
  await dana.getByRole("button", { name: "Lock it in" }).click({ timeout: 15_000 });
  await expect(dana.getByText("Locked in")).toBeVisible();
  await tv.request.post("/test/advance/1000");
  await expect(tv.getByText("of 3")).toBeVisible();
});

test("scanning another room's code joins that room, and a reload stays there", async ({ browser, serverUrl }) => {
  const one = await openRoom(browser, serverUrl);
  const phone = await join(browser, serverUrl, one.code, "Ana");
  const two = await openRoom(browser, serverUrl);
  await phone.goto(`/?code=${two.code}`);
  await expect(phone.getByLabel("Room code")).toHaveValue(two.code);
  await phone.getByLabel("Your name").fill("Ana");
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.getByText(`Room ${two.code}`)).toBeVisible();
  await phone.reload();
  await expect(phone.getByText(`Room ${two.code}`)).toBeVisible();

  // Typing a code by hand, on a page opened for another room, survives a reload as well.
  const typed = await (await browser.newContext({ ...pixel, baseURL: serverUrl })).newPage();
  await typed.goto(`/?code=${one.code}`);
  await typed.getByLabel("Room code").fill(two.code);
  await typed.getByLabel("Your name").fill("Bo");
  await typed.getByRole("button", { name: "Join" }).click();
  await expect(typed.getByTestId("my-name")).toHaveText("Bo");
  await typed.reload();
  await expect(typed.getByTestId("my-name")).toHaveText("Bo");
});
