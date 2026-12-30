import { expect, join, openRoom, test } from "./helpers.ts";

test("the show makes a fuss: round card, all in, a hidden name, a takeover and a score race", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const skip = (ms: number) => tv.request.post(`/test/advance/${ms}`);
  const shot = (name: string) => tv.screenshot({ path: info.outputPath(`12-${name}-tv.png`) });
  const phones = [];
  for (const n of ["Ana", "Bo", "Cy"]) phones.push(await join(browser, serverUrl, code, n));
  const [ana, bo, cy] = phones as [typeof phones[0], typeof phones[0], typeof phones[0]];
  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("round-card")).toContainText("Round 1");
  await tv.waitForTimeout(350);
  await shot("round");
  await skip(4_000);
  for (const [i, p] of phones.entries()) {
    await p.getByLabel("Search for a song").fill(`tune ${i}`);
    await p.getByRole("listitem").getByRole("button").first().click();
    await p.getByRole("button", { name: "Lock it in" }).click();
    if (i < 2) await expect(p.getByText("Locked in")).toBeVisible();
  }
  await expect(tv.getByTestId("all-in")).toHaveText("All in");
  await shot("all-in");
  await skip(1_000);
  await skip(3 * 22_000);
  await expect(tv.getByText("Which song fits best?")).toBeVisible();
  // Everyone who can votes for Ana, so her song is a sweep and comes last.
  await ana.getByRole("button", { name: "Tune 1" }).click();
  await bo.getByRole("button", { name: "Tune 0" }).click();
  await expect(tv.getByTestId("all-in")).toHaveCount(0);
  await cy.getByRole("button", { name: "Tune 0" }).click();
  await expect(tv.getByTestId("all-in")).toHaveText("Votes are in");
  await skip(1_000);
  await expect(tv.getByTestId("reveal-card")).toContainText("Tune 2");
  await expect(cy.getByTestId("yours")).toContainText("The TV loved it");
  await expect(bo.getByTestId("yours")).toHaveCount(0);
  await skip(3_000);
  await skip(3_000);
  const name = tv.locator(".picker b span");
  await expect(name).toHaveText("Ana");
  expect(await name.evaluate((el) => getComputedStyle(el).opacity), "the name waits for the points").toBe("0");
  await tv.waitForTimeout(1_300);
  await shot("name");
  await tv.waitForTimeout(900);
  expect(await tv.getByTestId("takeover").evaluate((el) => getComputedStyle(el).opacity)).toBe("1");
  const word = (await tv.locator(".takeover .shout").boundingBox())!;
  expect(word.x, "the big word fits").toBeGreaterThanOrEqual(0);
  expect(word.x + word.width, "the big word fits").toBeLessThanOrEqual(1920);
  const character = tv.locator(".takeover .emblem");
  expect(await character.getAttribute("src")).toBe(await tv.locator(".picker .emblem").getAttribute("src"));
  await expect(character).toBeInViewport({ ratio: 0.95 });
  await shot("takeover");
  await expect(ana.getByTestId("yours")).toContainText("Literally everyone");
  await ana.screenshot({ path: info.outputPath("12-yours-phone.png") });
  // In small steps: on a slow machine much of the last card has already gone by, and one big step would jump past the scores.
  const rows = tv.getByTestId("scores").getByRole("listitem");
  for (let i = 0; i < 20 && (await rows.count()) === 0; i++) {
    await skip(300);
    await tv.waitForTimeout(100);
  }
  await expect(rows.first()).toContainText("👑 Ana");
  await tv.waitForTimeout(700);
  await expect(rows.first()).toContainText("450");
  await shot("scores");
});
