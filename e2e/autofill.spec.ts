import type { Page } from "@playwright/test";
import { expect, join, openRoom, test } from "./helpers.ts";

test("the phone fills in your name and offers your recent searches", async ({ browser, serverUrl }, info) => {
  const first = await openRoom(browser, serverUrl);
  const ana = await join(browser, serverUrl, first.code, "Ana");
  await ana.setViewportSize({ width: 360, height: 720 });
  let searches = 0;
  ana.on("websocket", (ws) => ws.on("framesent", ({ payload }) => void (String(payload).includes("player:search") && searches++)));

  // The same phone, in the next room.
  const { tv, code } = await openRoom(browser, serverUrl);
  await ana.goto(`/?code=${code}`);
  const name = ana.getByLabel("Your name");
  await expect(name).toHaveValue("Ana");
  await ana.screenshot({ path: info.outputPath("name.png") });
  await name.fill("Anna");
  await ana.getByRole("button", { name: "Join" }).click();
  await expect(ana.getByTestId("my-name")).toHaveText("Anna");

  // Bo's browser refuses to store anything.
  const bo = await (await browser.newContext({ baseURL: serverUrl })).newPage();
  await bo.addInitScript(() => Object.defineProperty(window, "localStorage", { get: () => { throw new Error("blocked"); } }));
  await bo.goto(`/?code=${code}`);
  await bo.getByLabel("Your name").fill("Bo");
  await bo.getByRole("button", { name: "Join" }).click();
  await join(browser, serverUrl, code, "Cy");
  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await tv.request.post("/test/advance/4000");

  const box = (p: Page) => p.getByLabel("Search for a song");
  const recent = (p: Page) => p.getByRole("group", { name: "Recent searches" });
  const result = (p: Page) => p.locator(".search li button").first();
  // Not innerWidth: on a phone that grows along with a page that is too wide.
  const width = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth);
  await expect(box(ana)).toBeVisible();
  await expect(recent(ana)).toHaveCount(0);
  // Searched, but nothing chosen: not kept.
  await box(ana).fill("half a tho");
  await expect(result(ana)).toBeVisible();
  const long = "a very long search with the song, the artist and the album";
  for (const text of [long, "dancing sock", "sock ballad"]) {
    await box(ana).fill(text);
    await result(ana).click();
    await ana.getByRole("button", { name: "Back to search" }).click();
  }
  await box(ana).fill("");
  await expect(recent(ana).locator(".quiet")).toHaveText(["sock ballad", "dancing sock", long]);
  await ana.screenshot({ path: info.outputPath("recent.png"), scale: "css" });
  expect(await width(ana)).toBe(360);

  // Typing asks Spotify once, and a tap once more.
  searches = 0;
  await box(ana).pressSequentially("sock", { delay: 30 });
  await expect(recent(ana).locator(".quiet")).toHaveCount(2);
  await expect(result(ana)).toBeVisible();
  expect(searches).toBe(1);
  await ana.screenshot({ path: info.outputPath("matching.png") });
  await recent(ana).getByRole("button", { name: "dancing sock" }).click();
  await expect(box(ana)).toHaveValue("dancing sock");
  await expect(result(ana)).toContainText(/dancing sock/i);
  expect(searches).toBe(2);
  await result(ana).click();
  await ana.getByRole("button", { name: "Lock it in" }).click();

  // Bonus prompts share the list.
  await expect(ana.getByTestId("bonus-prompt")).toBeVisible();
  await expect(recent(ana).locator(".quiet")).toHaveText(["dancing sock", "sock ballad", long]);
  await ana.screenshot({ path: info.outputPath("bonus.png"), fullPage: true });
  expect(await width(ana)).toBe(360);
  const prompt = await ana.getByTestId("bonus-prompt").innerText();
  await recent(ana).getByRole("button", { name: "sock ballad" }).click();
  await result(ana).click();
  await expect(ana.getByTestId("bonus-prompt")).not.toHaveText(prompt);
  await expect(recent(ana).locator(".quiet")).toHaveText(["sock ballad", "dancing sock", long]);
  await recent(ana).getByRole("button", { name: "Clear" }).click();
  await expect(recent(ana)).toHaveCount(0);
  await ana.reload();
  await expect(box(ana)).toBeVisible();
  await expect(recent(ana)).toHaveCount(0);

  await box(bo).fill("tune two");
  await result(bo).click();
  await bo.getByRole("button", { name: "Lock it in" }).click();
  await expect(bo.getByText("Locked in")).toBeVisible();
});
