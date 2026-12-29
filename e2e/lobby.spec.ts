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

test("a room full of bots, and the bot buttons, fit on a small TV", async ({ browser, serverUrl }) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  await tv.setViewportSize({ width: 1280, height: 720 });
  await tv.getByRole("button", { name: "Fill the room with bots" }).click();
  await expect(tv.getByTestId("seat")).toHaveCount(8);
  await expect(tv.getByRole("button", { name: "+ Add a bot" })).toBeHidden();
  await join(browser, serverUrl, code, "Maximilian 1");
  await expect(tv.getByTestId("seat").filter({ hasText: "Maximilian 1" })).toBeVisible();
  await tv.getByRole("button", { name: "Remove Biscuit" }).click();
  await expect(tv.getByRole("button", { name: "+ Add a bot" })).toBeInViewport({ ratio: 1 });
  await expect(tv.locator(".options")).toBeInViewport({ ratio: 1 });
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
  // The box ticks once the server has said yes, so click and wait instead of check().
  await ana.getByLabel("Short song clips").click();
  await expect(ana.getByLabel("Short song clips")).toBeChecked();
  await expect(tv.getByText("short clips")).toBeVisible();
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
