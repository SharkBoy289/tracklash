import { expect, join, openRoom, test } from "./helpers.ts";

test("the bar keeps time with the song, however often the TV redraws", async ({ browser, serverUrl }) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const skip = (ms: number) => tv.request.post(`/test/advance/${ms}`);
  const phones = [];
  for (const n of ["Ana", "Bo", "Cy"]) phones.push(await join(browser, serverUrl, code, n));
  await phones[0]!.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await skip(4_000);
  for (const [i, p] of phones.entries()) {
    await p.getByLabel("Search for a song").fill(`tune ${i}`);
    await p.getByRole("listitem").getByRole("button").first().click();
    await p.getByRole("button", { name: "Lock it in" }).click();
    await expect(p.getByText("Locked in")).toBeVisible();
  }
  await skip(1_000);
  await skip(2_000);
  const bar = tv.locator(".progress i");
  await expect(bar).toBeAttached();
  const startedAt = Date.now();
  // A phone that comes back makes the TV redraw.
  for (const p of phones) {
    await tv.waitForTimeout(1_000);
    await p.reload();
    await expect(p.getByText("Vote").or(p.getByText("Listen")).first()).toBeVisible();
  }
  const passed = await bar.evaluate((el) => 35_000 * (1 - new DOMMatrix(getComputedStyle(el).transform).a));
  expect(Math.abs(passed - (Date.now() - startedAt)), `bar says ${Math.round(passed)} ms, clock says ${Date.now() - startedAt} ms`).toBeLessThan(500);
});
