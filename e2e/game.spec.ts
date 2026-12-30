import type { Page, TestInfo } from "@playwright/test";
import { expect, join, openRoom, test } from "./helpers.ts";

const skip = async (page: Page, ms: number) => void (await page.request.post(`/test/advance/${ms}`));

/** Three players: a 3 s title card and a clip for each song. Stops just inside the vote. */
const listenMs = (final: boolean) => 3 * (2_000 + (final ? 15_000 : 35_000));

/** Wide words at the 90-character limit, so a long prompt is tested every run and not only when one is drawn. */
const LONGEST = [0, 1, 2].map((i) => `WHENEVER GRANDMOTHER WINS ANOTHER ENORMOUS ARM WRESTLING CHAMPIONSHIP DOWNTOWN MIDSUMMER ${i}`.slice(0, 90));

/** Every phase must fit its screen: no sideways scrolling on phones, nothing cut off on the TV. */
async function look(info: TestInfo, name: string, tv: Page, phone: Page) {
  await tv.waitForTimeout(name.includes("author") ? 4_200 : name.includes("winner") ? 7_000 : /reveal|longest|scores/.test(name) ? 2_600 : 900);
  if (name.includes("scores")) await expect(tv.getByTestId("scores"), "looked too late").toBeVisible();
  await tv.screenshot({ path: info.outputPath(`${name}-tv.png`) });
  await phone.screenshot({ path: info.outputPath(`${name}-phone.png`) });
  const tall = await tv.evaluate(() => {
    const el = document.querySelector(".stage")!;
    return el.scrollHeight - el.clientHeight;
  });
  expect(tall, `${name}: TV content overflows`).toBeLessThanOrEqual(1);
  expect(await phone.evaluate(() => document.documentElement.scrollWidth - innerWidth), `${name}: phone scrolls sideways`).toBeLessThanOrEqual(0);
}
async function pick(phone: Page, query: string) {
  await phone.getByLabel("Search for a song").fill(query);
  await phone.getByRole("listitem").getByRole("button").first().click();
  await phone.getByRole("button", { name: "Lock it in" }).click();
}

test("one TV and three phones play a whole game", async ({ browser, serverUrl }, info) => {
  test.setTimeout(60_000);
  const { tv, code } = await openRoom(browser, serverUrl);
  const errors: string[] = [];
  tv.on("pageerror", (e) => errors.push(String(e)));
  const phones: Page[] = [];
  for (const n of ["Ana", "Bo", "Cy"]) phones.push(await join(browser, serverUrl, code, n));
  phones.forEach((p) => p.on("pageerror", (e) => errors.push(String(e))));
  const [ana, bo] = phones as [Page, Page, Page];
  await ana.getByRole("button", { name: "Everybody's in" }).click();

  for (let round = 1; round <= 4; round++) {
    await expect(tv.locator("header")).toContainText(round < 4 ? `Round ${round} of 4` : "Final round");
    await skip(tv, 4_000);
    for (const [i, p] of phones.entries()) {
      if (i === 1 && round === 1) {
        await pick(p, "toxic 0");
        await expect(p.getByRole("alert")).toContainText("JINX!");
        await look(info, "2-pick", tv, p);
      }
      await pick(p, i === 0 && round === 1 ? "toxic 0" : `tune ${round}${i}`);
      await expect(p.getByText("Locked in")).toBeVisible();
    }
    await skip(tv, 1_000);
    await expect(ana.getByText("Listen up")).toBeVisible();
    await skip(tv, 2_000);
    if (round === 1) await look(info, "3-listen", tv, bo);
    await skip(tv, listenMs(round === 4) - 2_000);
    for (const p of phones) {
      await expect(p.getByText("Your pick")).toBeVisible();
      await expect(p.getByRole("button", { name: "Your pick" })).toBeDisabled();
      const options = p.locator(".choices button:enabled");
      await options.nth(0).click();
      if (round === 4) await options.nth(1).click();
      await expect(options.nth(0)).toHaveAttribute("aria-pressed", "true");
    }
    if (round === 1 || round === 4) await look(info, `4-vote-${round}`, tv, bo);
    await skip(tv, 1_000);
    await expect(tv.getByTestId("reveal-card")).toBeVisible();
    await skip(tv, 6_000);
    if (round === 1) await look(info, "5-reveal", tv, ana);
    await expect(tv.getByTestId("reveal-card")).toContainText("picked by");
    await skip(tv, round === 1 ? 2_400 : 5_000);
    await expect(tv.getByTestId("scores")).toBeVisible();
    if (round === 1) await look(info, "6-scores", tv, ana);
    await skip(tv, 5_000);
  }
  await expect(tv.getByTestId("champion")).toBeVisible();
  await look(info, "7-winner", tv, ana);
  await ana.getByRole("button", { name: "Same players, go again" }).click();
  await expect(tv.locator("header")).toContainText("Round 1 of 4");
  await expect(tv.getByTestId("prompt")).toBeVisible();
  expect(errors).toEqual([]);
});

test("friends write the prompts, then guess who wrote each one", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const phones: Page[] = [];
  for (const n of ["Ana", "Bo", "Cy"]) phones.push(await join(browser, serverUrl, code, n));
  const ana = phones[0]!;
  await ana.getByLabel("Game").selectOption("player_prompts");
  await expect(tv.getByText("Your own prompts")).toBeVisible();
  await ana.getByRole("button", { name: "Everybody's in" }).click();
  for (const [i, p] of phones.entries()) {
    // The settings have text boxes too, so wait until they are gone.
    await expect(p.getByRole("button", { name: "Send it" })).toBeVisible();
    if (i === 1) await look(info, "1-write", tv, p);
    await p.getByRole("textbox").fill(LONGEST[i]!);
    await p.getByRole("button", { name: "Send it" }).click();
    await expect(p.getByText("Got it!")).toBeVisible();
  }
  await skip(tv, 1_000);
  await expect(tv.getByText("One of you wrote this")).toBeVisible();
  await look(info, "2-longest", tv, phones[0]!);
  await skip(tv, 4_000);
  for (const [i, p] of phones.entries()) {
    await pick(p, `tune ${i}`);
    await expect(p.getByText("Locked in")).toBeVisible();
  }
  await skip(tv, 1_000);
  await skip(tv, listenMs(false));
  await expect(tv.getByText("Which song fits best?")).toBeVisible();
  let authors = 0;
  for (const p of phones) {
    await p.locator(".choices button:enabled").first().click();
    await expect(p.locator(".choices button:enabled").first()).toHaveAttribute("aria-pressed", "true");
    if (await p.getByText("your vote counts double").isVisible()) authors++;
    else {
      await p.locator(".suspects button").first().click();
      await expect(p.locator(".suspects button").first()).toHaveAttribute("aria-pressed", "true");
      await look(info, "4-guess", tv, p);
    }
  }
  expect(authors).toBe(1);
  await skip(tv, 1_000);
  await skip(tv, 6_000);
  await expect(tv.getByText("wrote that prompt")).toBeVisible();
  await look(info, "5-author", tv, ana);
});

test("eight players with long names and titles still fit", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  await tv.setViewportSize({ width: 1280, height: 720 });
  // Windows and Linux don't have Apple's rounded font. Verdana is about as wide as what they use instead.
  await tv.addStyleTag({ content: ":root { font-family: Verdana, 'DejaVu Sans', sans-serif !important; }" });
  const phones = await Promise.all([1, 2, 3, 4, 5, 6, 7, 8].map((i) => join(browser, serverUrl, code, `Maximilian ${i}`)));
  const vip = (await Promise.all(phones.map(async (p) => ((await p.getByLabel("Game").count()) ? p : null)))).find(Boolean)!;
  await vip.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await skip(tv, 4_000);
  await Promise.all(phones.map(async (p, i) => {
    await pick(p, `The Extraordinarily Long And Winding Title Of Song Number ${i} From The Motion Picture`);
    await expect(p.getByText("Locked in")).toBeVisible();
  }));
  await look(info, "8-pick", tv, phones[0]!);
  await skip(tv, 1_000);
  await skip(tv, 2_000);
  await look(info, "8-listen", tv, phones[0]!);
  await skip(tv, 8 * 22_000 - 2_000);
  await tv.locator(".small-prompt").evaluate((el, text) => void (el.firstChild!.nodeValue = text), LONGEST[0]!);
  await look(info, "8-vote", tv, phones[0]!);
  await Promise.all(phones.map(async (p) => {
    const first = p.locator(".choices button:enabled").first();
    await first.click();
    await expect(first).toHaveAttribute("aria-pressed", "true");
  }));
  await skip(tv, 1_000);
  // Six songs without a vote share the first card.
  await look(info, "8-reveal-openers", tv, phones[0]!);
  await skip(tv, 1_000);
  await skip(tv, 3_000);
  await look(info, "8-reveal", tv, phones[0]!);
  await skip(tv, 2_400);
  await look(info, "8-scores", tv, phones[0]!);
  await skip(tv, 10 * 60_000);
  await expect(tv.getByTestId("champion")).toBeVisible();
  await look(info, "8-winner", tv, phones[0]!);
  // With every phone gone, the TV still has a way on.
  const more = tv.getByRole("button", { name: "New room" });
  await expect(tv.getByRole("button", { name: "Play again" })).toBeVisible();
  await expect(more).toHaveCount(0);
  for (const p of phones) await p.context().close();
  await expect(more).toBeVisible();
  await tv.waitForTimeout(7_500);
  await tv.screenshot({ path: info.outputPath("9-winner-alone.png") });
  await more.click();
  await expect(tv.getByTestId("seat")).toHaveCount(0);
  await expect(tv.getByTestId("room-code")).not.toHaveText(code);
});
