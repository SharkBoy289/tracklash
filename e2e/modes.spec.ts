import type { Page } from "@playwright/test";
import { expect, join, openRoom, test } from "./helpers.ts";

const lock = async (p: Page, query: string) => {
  await p.getByLabel("Search for a song").fill(query);
  await p.locator(".search li button").first().click();
  await p.getByRole("button", { name: "Lock it in" }).click();
};

test("Who picked it? pays for good guesses and good disguises", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const skip = (ms: number) => tv.request.post(`/test/advance/${ms}`);
  const names = ["Ana", "Bo", "Cy"];
  const phones: Page[] = [];
  for (const n of names) phones.push(await join(browser, serverUrl, code, n));
  const [ana, bo, cy] = phones as [Page, Page, Page];
  await ana.getByLabel("Game").selectOption("who");
  await expect(tv.getByText("Who picked it?")).toBeVisible();
  await ana.screenshot({ path: info.outputPath("14-settings-phone.png"), fullPage: true });
  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await skip(4_000);
  for (const [i, p] of phones.entries()) await lock(p, `tune ${i}`);
  await expect(tv.getByTestId("all-in")).toBeVisible();
  await skip(1_000);
  await skip(3 * 37_000);
  await expect(tv.getByText("Who picked what?")).toBeVisible();
  // Everybody is right about Bo and Cy, and wrong about Ana.
  const say = async (p: Page, song: number, who: string) => {
    const chip = p.locator(".cases li").filter({ hasText: `Tune ${song}` }).getByRole("button", { name: who });
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
  };
  await say(ana, 1, "Bo");
  await ana.screenshot({ path: info.outputPath("14-guess-phone.png") });
  await tv.screenshot({ path: info.outputPath("14-guess-tv.png") });
  await say(ana, 2, "Cy");
  await say(bo, 0, "Cy");
  await say(bo, 2, "Cy");
  await say(cy, 0, "Bo");
  await say(cy, 1, "Bo");
  await expect(tv.getByTestId("all-in")).toBeVisible();
  await skip(1_000);
  await expect(tv.getByTestId("reveal-card")).toContainText("✓ Ana");
  await expect(ana.getByText("You knew it! +100")).toBeVisible();
  await tv.waitForTimeout(1_600);
  await tv.screenshot({ path: info.outputPath("14-knew-tv.png") });
  await skip(3_000);
  await expect(tv.locator(".picker")).toHaveCount(1);
  await skip(3_000);
  await expect(tv.getByTestId("reveal-card")).toContainText("✗ Bo");
  await expect(tv.getByTestId("takeover")).toContainText("Fooled!");
  await expect(bo.getByText("They got you.")).toBeVisible();
  await expect(ana.getByTestId("yours")).toContainText("You fooled everybody.");
  await tv.waitForTimeout(2_300);
  await tv.screenshot({ path: info.outputPath("14-fooled-tv.png") });
  await skip(3_000);
  // Ana: two right guesses and two people fooled. The others got one right each.
  await expect(tv.getByTestId("scores").getByRole("listitem").first()).toContainText("300", { timeout: 5_000 });
  await skip(20 * 60_000);
  await expect(tv.getByText("Best disguise")).toBeVisible({ timeout: 10_000 });
});

test("Head to head gives everyone two rivals, and only the others vote", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const skip = (ms: number) => tv.request.post(`/test/advance/${ms}`);
  const phones: Page[] = [];
  for (const n of ["Ana", "Bo", "Cy", "Dee"]) phones.push(await join(browser, serverUrl, code, n));
  await phones[0]!.getByLabel("Game").selectOption("clash");
  await expect(phones[1]!.getByText("a different rival for each")).toBeVisible();
  await phones[0]!.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("round-card")).toContainText("Head to head");
  await skip(4_000);
  await expect(tv.getByText("Your prompts are on your phone")).toBeVisible();
  // Three digits need more room than two.
  const edges = await tv.getByRole("timer").evaluate((el) => {
    const digits = document.createRange();
    digits.selectNodeContents(el);
    return { right: digits.getBoundingClientRect().right, screen: innerWidth };
  });
  expect(edges.right).toBeLessThan(edges.screen - 10);
  for (const [i, p] of phones.entries()) {
    await expect(p.getByText("Prompt 1 of 2")).toBeVisible();
    if (i === 0) await p.screenshot({ path: info.outputPath("15-pick-phone.png") });
    await lock(p, `first ${i}`);
    await expect(p.getByText("Prompt 2 of 2")).toBeVisible();
    await expect(p.getByLabel("Search for a song")).toHaveValue("");
    await lock(p, `second ${i}`);
    await expect(p.getByText("Locked in")).toBeVisible();
  }
  await expect(tv.getByTestId("all-in")).toBeVisible();
  await skip(1_000);
  for (let duel = 1; duel <= 4; duel++) {
    await expect(tv.getByTestId("duel")).toContainText(`${duel} of 4`);
    if (duel === 1) {
      await tv.waitForTimeout(700);
      await tv.screenshot({ path: info.outputPath("15-duel-tv.png") });
    }
    await skip(5_000);
    await expect(tv.getByText("Song 1 of 2")).toBeVisible();
    await skip(15_000 + 2_000 + 15_000);
    await expect(tv.getByText("Which one wins?")).toBeVisible();
    if (duel === 1) await tv.screenshot({ path: info.outputPath("15-vote-tv.png") });
    let judges = 0;
    for (const p of phones) {
      await expect(p.getByText(/You're up|Which fits best/)).toBeVisible();
      if (await p.getByText("You're up").isVisible()) continue;
      judges++;
      await p.locator(".choices button").nth(judges - 1).click();
    }
    expect(judges).toBe(2);
    await expect(tv.getByTestId("all-in")).toBeVisible();
    await skip(1_000);
    await expect(tv.getByTestId("reveal-card")).toContainText("+100");
    await skip(3_000);
    await skip(5_000);
  }
  await expect(tv.getByTestId("scores")).toBeVisible();
  await skip(5_000);
  await expect(tv.locator("header")).toContainText("Round 2 of 3");
});
