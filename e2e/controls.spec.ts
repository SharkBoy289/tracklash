import { expect, join, openRoom, test } from "./helpers.ts";

test("the VIP pauses, stops waiting, removes a player and ends the game", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const ana = await join(browser, serverUrl, code, "Ana");
  const bo = await join(browser, serverUrl, code, "Bo");
  const cy = await join(browser, serverUrl, code, "Cy");
  const dee = await join(browser, serverUrl, code, "Dee");
  const skip = (ms: number) => tv.request.post(`/test/advance/${ms}`);

  await ana.getByText("Host controls").click();
  await expect(bo.getByText("Host controls")).toHaveCount(0);
  await ana.getByRole("button", { name: "Remove Dee" }).click();
  await expect(dee.getByTestId("my-name")).toBeVisible();
  await ana.getByRole("button", { name: "Tap again to remove Dee" }).click();
  await expect(dee.getByText("The VIP removed you from the room")).toBeVisible();

  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await skip(5_000);
  for (const [i, p] of [ana, bo].entries()) {
    await p.getByLabel("Search for a song").fill(`tune ${i}`);
    await p.getByRole("listitem").getByRole("button").first().click();
    await p.getByRole("button", { name: "Lock it in" }).click();
    await expect(p.getByText("Locked in")).toBeVisible();
  }
  await ana.getByText("Host controls").click();
  await ana.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(tv.getByText("Ana can continue from their phone")).toBeVisible();
  await expect(cy.getByText("Paused Ana can continue.")).toBeVisible();
  await tv.screenshot({ path: info.outputPath("9-paused-tv.png") });
  await ana.screenshot({ path: info.outputPath("9-paused-phone.png") });
  await skip(10 * 60_000);
  await expect(cy.getByLabel("Search for a song")).toBeVisible();
  await ana.getByRole("button", { name: "Continue" }).click();
  await expect(tv.getByText("Ana can continue from their phone")).toHaveCount(0);

  await ana.screenshot({ path: info.outputPath("9-controls-phone.png") });
  await ana.getByRole("button", { name: "Don't wait for the rest" }).click();
  await ana.getByRole("button", { name: "Tap again to move on" }).click();
  await expect(cy.getByText("Listen up")).toBeVisible();
  await ana.getByRole("button", { name: "End the game" }).click();
  await ana.getByRole("button", { name: "Tap again to end it for everyone" }).click();
  await expect(tv.getByTestId("room-code")).toHaveText(code);
  await expect(tv.getByTestId("seat")).toHaveCount(3);
});
