import type { Page } from "@playwright/test";
import { expect, join, openRoom, test } from "./helpers.ts";

test("songs saved during the game stay on that phone, with a link and a way to remove them", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const skip = (ms: number) => tv.request.post(`/test/advance/${ms}`);
  const phones: Page[] = [];
  for (const n of ["Ana", "Bo", "Cy"]) phones.push(await join(browser, serverUrl, code, n));
  const [ana, bo, cy] = phones as [Page, Page, Page];
  const shot = (p: Page, name: string) => p.screenshot({ path: info.outputPath(`75-${name}-phone.png`) });
  for (const p of phones) await p.setViewportSize({ width: 360, height: 720 });
  // Bo's browser refuses storage.
  await bo.evaluate(() => {
    Storage.prototype.getItem = Storage.prototype.setItem = () => { throw new Error("blocked"); };
  });
  // Listens in on everything Cy's phone sends. It takes a reload, because the connection is already open.
  let sent: string[] = [];
  cy.on("websocket", (ws) => ws.on("framesent", ({ payload }) => sent.push(String(payload))));
  await cy.reload();
  await expect(cy.getByTestId("my-name")).toHaveText("Cy");
  expect(sent.join()).toContain("player:resume");

  await ana.getByLabel("Game").selectOption("who");
  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await skip(4_000);
  for (const [i, p] of phones.entries()) {
    await p.getByLabel("Search for a song").fill(`tune ${i} with a rather long name (From the Motion Picture Soundtrack)`);
    await p.locator(".search li button").first().click();
    await p.getByRole("button", { name: "Lock it in" }).click();
  }
  await expect(tv.getByTestId("all-in")).toBeVisible();
  await skip(1_000);
  await expect(tv.getByText("Song 1 of 3")).toBeVisible();
  await skip(2_000);

  sent = [];
  for (const p of [ana, bo, cy]) {
    await expect(p.getByRole("button", { name: "Vote to skip" })).toBeInViewport({ ratio: 1 });
    await p.getByRole("button", { name: /^Save / }).click();
    await expect(p.getByRole("button", { name: /^Saved / })).toBeVisible();
  }
  await shot(ana, "host-listen");
  await shot(cy, "listen");
  await bo.getByRole("button", { name: /^Saved / }).click();
  await expect(bo.getByRole("button", { name: /^Save / })).toBeVisible();
  await bo.getByRole("button", { name: /^Save / }).click();
  // "3" only answers the server's "are you there?".
  expect(sent.filter((m) => m !== "3"), "saving stays on the phone").toEqual([]);

  await skip(3 * 22_000);
  await expect(tv.getByText("Who picked what?")).toBeVisible();
  await expect(cy.getByRole("button", { name: /^Saved? / })).toHaveCount(0);
  // Nobody guesses. In small steps, because one big step would jump past the reveal.
  for (let i = 0; i < 100 && (await tv.getByTestId("reveal-card").count()) === 0; i++) {
    await skip(2_000);
    await tv.waitForTimeout(50);
  }
  const top = async (p: Page) => (await p.locator(".save-rows li").boundingBox())!.y;
  expect(new Set(await Promise.all(phones.map(top))).size, "every phone looks the same, so nobody's gives the picker away").toBe(1);
  await shot(cy, "reveal");
  await skip(60 * 60_000);
  await expect(tv.getByTestId("champion")).toBeVisible();

  // A made-up song has no page on Spotify, so it is no link.
  for (const p of [bo, cy]) {
    await p.getByText("Your saved songs (1)").click();
    await expect(p.locator(".saved li")).toHaveCount(1);
    await expect(p.locator(".saved a")).toHaveCount(0);
  }
  await expect(cy.getByRole("heading", { name: "Good game" }).or(cy.getByRole("heading", { name: "You won!" }))).toBeVisible();
  await cy.waitForTimeout(3_200);
  await shot(cy, "end");
  // A song from tonight that Cy didn't save. The list above follows right away.
  const tonight = cy.locator(".tonight");
  await tonight.getByRole("button", { name: /^Save / }).first().click();
  await expect(cy.getByText("Your saved songs (2)")).toBeVisible();
  await expect(tonight.getByRole("button", { name: /^Saved / })).toHaveCount(2);
  await tonight.scrollIntoViewIfNeeded();
  await shot(cy, "tonight");
  await cy.locator(".saved li button").first().click();
  await expect(tonight.getByRole("button", { name: /^Saved / })).toHaveCount(1);

  // Another evening: the same phone, not in a room.
  await cy.evaluate(() => {
    localStorage.removeItem("tracklash:player");
    const real = { uri: "spotify:track:11dFghVXANMlKmJXsNCbNl", title: "A Real Song", artist: "Someone", artUrl: null };
    localStorage.setItem("tracklash:saved", JSON.stringify([real, ...JSON.parse(localStorage.getItem("tracklash:saved")!)]));
  });
  await cy.goto("/");
  await expect(cy.getByRole("button", { name: "Join" })).toBeInViewport({ ratio: 1 });
  await expect(cy.getByText("A Real Song")).toBeHidden();
  await shot(cy, "join");
  await cy.getByText("Your saved songs (2)").click();
  await expect(cy.getByRole("link", { name: "A Real Song" })).toHaveAttribute("href", "https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl");
  await shot(cy, "join-open");
  await cy.getByRole("button", { name: "Remove A Real Song" }).click();
  await cy.reload();
  await expect(cy.getByText("Your saved songs (1)")).toBeVisible();
});
