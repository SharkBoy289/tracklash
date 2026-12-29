import type { Page } from "@playwright/test";
import { expect, join, openRoom, pixel, test } from "./helpers.ts";

test("friends join, one phone drops and returns, the VIP starts, a late friend watches", async ({ browser, serverUrl }) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const ana = await join(browser, serverUrl, code, "Ana");
  await expect(ana.getByRole("button", { name: "Everybody's in" })).toBeDisabled();
  const bo = await join(browser, serverUrl, code, "Bo");
  await join(browser, serverUrl, code, "Cy");
  await expect(tv.getByTestId("seat")).toHaveText(["AnaVIP", "Bo", "Cy"]);

  await bo.goto("about:blank");
  await expect(tv.getByTestId("seat").nth(1)).toContainText("reconnecting");
  await bo.goto("/");
  await expect(bo.getByTestId("my-name")).toHaveText("Bo");
  await expect(tv.getByTestId("seat")).toHaveText(["AnaVIP", "Bo", "Cy"]);

  await tv.reload();
  await expect(tv.getByTestId("room-code")).toHaveText(code);

  await ana.getByRole("button", { name: "Everybody's in" }).click();
  const prompt = await tv.getByTestId("prompt").innerText();
  await expect(bo.getByText(prompt)).toBeVisible();
  const late = await (await browser.newContext({ ...pixel, baseURL: serverUrl })).newPage();
  await late.goto(`/?code=${code}`);
  await late.getByLabel("Your name").fill("Dee");
  await late.getByRole("button", { name: "Join" }).click();
  await expect(late.getByText("Dee · audience")).toBeVisible();
});

test("a full lobby fits on the TV, and the ninth phone is audience", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  let last: Page | undefined;
  for (let i = 1; i <= 9; i++) last = await join(browser, serverUrl, code, `WWWWWWWWWW${i}`);
  await expect(tv.getByTestId("seat")).toHaveCount(8);
  await expect(tv.getByText("1 in the audience")).toBeVisible();
  await expect(last!.getByText("All 8 seats are taken")).toBeVisible();
  for (const [width, height] of [[1920, 1080], [1280, 720]] as const) {
    await tv.setViewportSize({ width, height });
    await expect(tv.getByTestId("hint")).toBeInViewport({ ratio: 1 });
    await expect(tv.getByTestId("room-code")).toBeInViewport({ ratio: 1 });
    await expect(tv.getByRole("img", { name: "QR code to join" })).toBeInViewport({ ratio: 1 });
  }
  await tv.screenshot({ path: info.outputPath("tv.png"), animations: "disabled" });
  await last!.screenshot({ path: info.outputPath("phone.png") });
});

test("a room full of bots, and the bot buttons, fit on a small TV", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  await tv.setViewportSize({ width: 1280, height: 720 });
  await tv.getByRole("button", { name: "Fill the room with bots" }).click();
  await expect(tv.getByTestId("seat")).toHaveCount(8);
  await expect(tv.getByRole("button", { name: "+ Add a bot" })).toBeHidden();
  await tv.getByRole("button", { name: "Remove Biscuit" }).click();
  await expect(tv.getByRole("button", { name: "+ Add a bot" })).toBeInViewport({ ratio: 1 });
  await expect(tv.locator(".options")).toBeInViewport({ ratio: 1 });
  await tv.getByRole("button", { name: "+ Add a bot" }).click();
  await expect(tv.getByTestId("seat")).toHaveCount(8);
  const ana = await join(browser, serverUrl, code, "Ana");
  await expect(tv.getByTestId("seat").filter({ hasText: "Ana" })).toBeVisible();
  await expect(tv.getByRole("button", { name: /bot|Remove/ })).toHaveCount(0);
  await ana.getByRole("button", { name: "Remove Moxie" }).click();
  await expect(tv.getByTestId("seat")).toHaveCount(7);
  await ana.screenshot({ path: info.outputPath("vip-bots.png"), fullPage: true });
});

test("clear messages for a wrong code and a taken name", async ({ browser, serverUrl }) => {
  const { code } = await openRoom(browser, serverUrl);
  await join(browser, serverUrl, code, "Ana");
  const phone = await (await browser.newContext({ ...pixel, baseURL: serverUrl })).newPage();
  await phone.goto("/");
  await phone.getByLabel("Room code").fill("ZZZZ" === code ? "XXXX" : "ZZZZ");
  await phone.getByLabel("Your name").fill("ana");
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.getByRole("alert")).toContainText("No room with that code");
  await phone.getByLabel("Room code").fill(code);
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.getByRole("alert")).toContainText("already has that name");
});

test("phones explain the game while people wait, in the mode the VIP chose", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const ana = await join(browser, serverUrl, code, "Ana");
  const bo = await join(browser, serverUrl, code, "Bo");
  await join(browser, serverUrl, code, "Cy");
  await expect(bo.getByText("the last round counts triple")).toBeVisible();
  // The VIP must see the start button without scrolling.
  await expect(ana.getByRole("button", { name: "Everybody's in" })).toBeInViewport({ ratio: 1 });
  await ana.screenshot({ path: info.outputPath("11-vip-phone.png") });
  await bo.screenshot({ path: info.outputPath("11-waiting-phone.png") });
  // Any number can be typed. Too much becomes the most there is, and an empty box lets the game decide.
  const song = ana.getByLabel("Song seconds", { exact: true }).getByRole("textbox");
  await song.fill("17");
  const pick = ana.getByLabel("Pick seconds", { exact: true }).getByRole("textbox");
  await pick.fill("9999");
  await pick.blur();
  await expect(tv.getByText("17 s songs · 10 min to pick")).toBeVisible();
  await pick.fill("105");
  await ana.getByRole("button", { name: "More: Pick seconds" }).click();
  await expect(tv.getByText("17 s songs · 2 min to pick")).toBeVisible();
  await song.fill("");
  await song.blur();
  await expect(tv.getByText("s songs")).toBeHidden();
  await ana.getByRole("button", { name: "More: Song seconds" }).click();
  await expect(tv.getByText("30 s songs")).toBeVisible();
  await ana.getByRole("button", { name: "Song seconds: automatic" }).click();
  await expect(tv.getByText("s songs")).toBeHidden();
  await ana.getByLabel("Prompts and songs").selectOption("movies");
  await expect(tv.getByText("Movie night")).toBeVisible();
  // Colors reach the TV and everybody's phone at once.
  await ana.getByLabel("Neon").check({ force: true });
  for (const screen of [tv, bo]) await expect.poll(() => screen.evaluate(() => getComputedStyle(document.documentElement).backgroundColor)).toBe("rgb(10, 16, 48)");
  await ana.getByText("Advanced").click();
  await ana.getByLabel("Rounds", { exact: true }).getByRole("textbox").fill("2");
  await ana.getByLabel("Vote seconds", { exact: true }).getByRole("textbox").fill("45");
  await ana.getByLabel("Vote seconds", { exact: true }).getByRole("textbox").press("Enter");
  await expect(tv.getByText("2 rounds")).toBeVisible();
  await ana.screenshot({ path: info.outputPath("11-vip-advanced.png"), fullPage: true });
  expect(await ana.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  await ana.getByRole("button", { name: "Back to normal" }).click();
  await expect(tv.getByText("2 rounds")).toBeHidden();
  await expect(ana.getByLabel("Vote seconds", { exact: true }).getByRole("textbox")).toHaveValue("20");
  await ana.getByLabel("Game").selectOption("player_prompts");
  await expect(bo.getByText("guess who wrote the prompt")).toBeVisible();
  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.locator(".game")).toBeVisible();
});

test("the TV asks the computer to keep the screen on", async ({ browser, serverUrl }) => {
  const tv = await (await browser.newContext()).newPage();
  await tv.addInitScript(() => {
    navigator.wakeLock.request = async (type) => {
      document.documentElement.dataset.awake = type;
      return { released: false, release: async () => {} } as WakeLockSentinel;
    };
  });
  await tv.goto(`${serverUrl}/tv`);
  await expect(tv.locator("html")).toHaveAttribute("data-awake", "screen");
});
