import { expect, join, openRoom, test } from "./helpers.ts";

test("people who are done answer bonus prompts and like each other's songs", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const skip = async (ms: number) => void (await tv.request.post(`/test/advance/${ms}`));
  const [ana, bo, cy] = [await join(browser, serverUrl, code, "Ana"), await join(browser, serverUrl, code, "Bo"), await join(browser, serverUrl, code, "Cy")];
  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await skip(4_000);
  const lock = async (p: typeof ana, query: string) => {
    await p.getByLabel("Search for a song").fill(query);
    await p.locator(".search li button").first().click();
    await p.getByRole("button", { name: "Lock it in" }).click();
    await expect(p.getByText("Locked in")).toBeVisible();
  };
  await lock(ana, "tune one");
  const first = await ana.getByTestId("bonus-prompt").innerText();
  await ana.getByLabel("Search for a song").fill("sock ballad");
  await ana.locator(".search li button").first().click();
  await expect(ana.getByTestId("bonus-prompt")).not.toHaveText(first);
  await expect(ana.getByRole("list", { name: "Bonus songs" })).toContainText("Yours");
  // One prompt at a time.
  await expect(ana.locator(".phone-prompt")).toHaveCount(1);
  await expect(cy.getByText("While you wait")).toHaveCount(0);

  await lock(bo, "tune two");
  await expect(bo.getByTestId("bonus-prompt")).toHaveText(first);
  await bo.getByLabel("Search for a song").fill("lonely slipper");
  await bo.locator(".search li button").first().click();
  const like = bo.getByRole("button", { name: /^Like Sock Ballad/i });
  await like.click();
  await expect(like).toHaveAttribute("aria-pressed", "true");
  await expect(ana.getByText("Yours · 1 ❤️")).toBeVisible();
  await expect(ana.getByRole("list", { name: "Bonus songs" }).getByRole("listitem")).toHaveCount(2);
  await ana.screenshot({ path: info.outputPath("bonus-ana.png"), fullPage: true });
  await bo.screenshot({ path: info.outputPath("bonus-bo.png"), fullPage: true });
  expect(await bo.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);

  await lock(cy, "tune three");
  await skip(1_000);
  await expect(ana.getByText("Listen up")).toBeVisible();
  await expect(ana.getByText("While you wait")).toHaveCount(0);
  await skip(3 * 37_000);
  for (const [p, of] of [[ana, "Two"], [bo, "One"], [cy, "One"]] as const) await p.getByRole("button", { name: `Tune ${of}` }).click();
  await skip(1_000);
  for (let i = 0; i < 25 && !(await tv.getByTestId("scores").isVisible()); i++) {
    // Small steps, so most of the scoreboard's time is left for looking at it.
    await skip(1_000);
    await tv.waitForTimeout(100);
  }
  await expect(tv.getByTestId("favorite")).toContainText("picked by Ana · 1 ❤️");
  await expect(ana.getByText("+10 of that from your bonus songs")).toBeVisible();
  await tv.waitForTimeout(2_200);
  await tv.screenshot({ path: info.outputPath("bonus-tv.png") });
  // The worst case: eight players and the longest prompt.
  await tv.evaluate(() => {
    const board = document.querySelector("[data-testid=scores]")!;
    while (board.children.length < 8) board.append(board.children[0]!.cloneNode(true));
    board.classList.add("wide");
    document.querySelector("[data-testid=favorite] small")!.textContent = "Bonus favorite: " + "WHENEVER GRANDMOTHER WINS ".repeat(4);
  });
  // The new rows fly in first.
  await tv.waitForTimeout(1_200);
  await tv.screenshot({ path: info.outputPath("bonus-tv-full.png") });
  const cut = await tv.evaluate(() => [".stage", ".favorite"].map((s) => document.querySelector(s)!).map((el) => el.scrollHeight - el.clientHeight));
  expect(Math.max(...cut), `cut off: ${cut}`).toBeLessThanOrEqual(1);
  await expect(tv.getByTestId("scores").getByRole("listitem")).toHaveCount(8);
});
