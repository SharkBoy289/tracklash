import { expect, join, openRoom, test } from "./helpers.ts";

test("pokes in the lobby, faces during songs, opening acts and a podium", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const skip = (ms: number) => tv.request.post(`/test/advance/${ms}`);
  const shot = (name: string) => tv.screenshot({ path: info.outputPath(`13-${name}-tv.png`) });
  const phones = [];
  for (const n of ["Ana", "Bo", "Cy", "Dee"]) phones.push(await join(browser, serverUrl, code, n));
  const [ana, bo, cy, dee] = phones as [typeof phones[0], typeof phones[0], typeof phones[0], typeof phones[0]];
  await bo.screenshot({ path: info.outputPath("13-lobby-phone.png"), fullPage: true });
  await tv.evaluate(() => {
    const seat = document.querySelectorAll("[data-testid=seat]")[1]!;
    const animate = seat.animate.bind(seat);
    seat.animate = (...a) => { (seat as HTMLElement).dataset.hopped = "yes"; return animate(...a); };
  });
  await bo.getByRole("button", { name: "Poke the TV" }).click();
  await expect(tv.locator("[data-hopped]")).toHaveText("Bo");

  await ana.getByRole("button", { name: "Everybody's in" }).click();
  for (let round = 1; round <= 2; round++) {
    await expect(tv.getByTestId("prompt")).toBeVisible();
    await skip(4_000);
    for (const [i, p] of phones.entries()) {
      await p.getByLabel("Search for a song").fill(`tune ${i} of round ${round}`);
      await p.locator(".search li button").first().click();
      await p.getByRole("button", { name: "Lock it in" }).click();
    }
    await expect(tv.getByTestId("all-in")).toBeVisible();
    await skip(1_000);
    if (round === 1) await expect(tv.locator(".caption")).toContainText("Don't say");
    if (round === 2) await expect(tv.locator(".caption")).toContainText("seconds to spare");
    if (round === 1) {
      await skip(2_000);
      for (let n = 0; n < 3; n++) for (const [k, p] of phones.entries()) await p.getByRole("button", { name: ["fire", "love", "dance", "clap", "laugh", "shock", "cry", "sleep"][(n * 4 + k) % 8]!, exact: true }).click();
      await expect(tv.locator(".crowd-air i").first()).toBeAttached();
      await shot("crowd");
      await cy.screenshot({ path: info.outputPath("13-crowd-phone.png") });
      // Everybody sees how many want to skip. With four phones, three is more than half.
      const title = await tv.locator(".now h1").innerText();
      for (const [i, p] of [bo, cy].entries()) {
        await p.getByRole("button", { name: "Vote to skip" }).click();
        await expect(tv.getByTestId("skip-count")).toHaveText(`Skip this song? ${i + 1} of 3 votes`);
        await expect(dee.getByText(`${i + 1} of 3 votes`)).toBeVisible();
      }
      await expect(cy.getByRole("button", { name: "You voted to skip" })).toBeDisabled();
      await shot("skip");
      await ana.screenshot({ path: info.outputPath("13-skip-host.png"), fullPage: true });
      await cy.screenshot({ path: info.outputPath("13-skip-phone.png"), fullPage: true });
      await dee.getByRole("button", { name: "Vote to skip" }).click();
      await skip(3_000);
      await expect(tv.locator(".now h1")).not.toHaveText(title);
    }
    // In round 1, one song is already over.
    await skip((round === 1 ? 3 : 4) * 22_000);
    // Everyone votes for Ana or Bo, so Cy and Dee are always the opening acts.
    for (const [p, of] of [[ana, 1], [bo, 0], [cy, 0], [dee, 0]] as const) {
      const wanted = p.getByRole("button", { name: `Tune ${of} Of Round ${round}` });
      await wanted.click();
    }
    await expect(tv.getByTestId("all-in")).toBeVisible();
    await skip(1_000);
    await expect(tv.getByTestId("opening-acts")).toContainText(`Tune 2 Of Round ${round}`);
    await expect(tv.getByTestId("opening-acts")).toContainText("Dee");
    if (round === 2) {
      await tv.waitForTimeout(1_700);
      await shot("openers");
      await expect(cy.getByTestId("yours")).toContainText("The TV loved it");
      await expect(ana.getByTestId("yours")).toHaveCount(0);
    }
    await skip(3_500);
    await expect(tv.getByTestId("reveal-card")).toContainText("Bo");
    await skip(3_000);
    await skip(5_000);
    await expect(tv.getByTestId("scores")).toBeVisible();
    await skip(5_000);
  }
  // Nobody plays the other rounds.
  await skip(10 * 60_000);
  const champion = tv.getByTestId("champion");
  await expect(champion).toHaveText("Ana");
  const shown = () => champion.evaluate((el) => getComputedStyle(el.parentElement!).opacity);
  expect(await shown(), "the winner stays a secret at first").toBe("0");
  await tv.waitForTimeout(1_900);
  await shot("podium-early");
  await expect.poll(shown).toBe("1");
  await tv.waitForTimeout(4_500);
  await shot("podium");
  await expect(tv.getByTestId("podium").getByRole("listitem")).toHaveCount(2);
  await expect(tv.locator(".below")).toContainText("Cy");
  const box = (await tv.locator(".awards").boundingBox())!;
  expect(box.y + box.height, "the awards fit on the screen").toBeLessThanOrEqual(1080);
  await expect(bo.getByRole("heading", { name: "Good game" })).toBeVisible();
  await expect(bo.locator(".tonight li")).toHaveCount(8);
  await bo.screenshot({ path: info.outputPath("13-winner-phone.png") });
});
