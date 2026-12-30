import { expect, join, openRoom, test } from "./helpers.ts";

test("everybody gets their own emblem and can choose another in the lobby", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const ana = await join(browser, serverUrl, code, "Ana");
  const onTv = (seat: number) => tv.getByTestId("seat").nth(seat).locator(".emblem");
  // Before Bo is there, who could be dealt Boom.
  await ana.getByRole("button", { name: "Boom, hip-hop" }).click();
  await expect(onTv(0)).toHaveAttribute("src", "/emblems/boombox.svg");
  const bo = await join(browser, serverUrl, code, "Bo");
  await expect(bo.getByRole("button", { name: "Boom, hip-hop" })).toBeDisabled();
  await bo.getByRole("button", { name: "Irie, reggae" }).click();
  await expect(onTv(1)).toHaveAttribute("src", "/emblems/sun.svg");
  await expect(ana.getByRole("button", { name: "Boom, hip-hop" })).toHaveAttribute("aria-pressed", "true");
  // The pictures really load, everywhere.
  for (const page of [tv, bo]) await expect.poll(() => page.locator("img[src^='/emblems/']").evaluateAll((all) => all.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
  for (const name of ["Maximilian X", "Dee", "Eli", "Fay", "Gus", "Hal"]) await join(browser, serverUrl, code, name);
  for (const [w, h] of [[1920, 1080], [1280, 720]] as const) {
    await tv.setViewportSize({ width: w, height: h });
    await expect(tv.getByTestId("hint")).toBeInViewport({ ratio: 1 });
    // A name of normal width fits next to its emblem.
    expect(await tv.locator(".seat .long").first().evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    await tv.waitForTimeout(500);
    await tv.screenshot({ path: info.outputPath(`emblems-tv-${w}.png`) });
  }
  await bo.setViewportSize({ width: 360, height: 720 });
  await bo.screenshot({ path: info.outputPath("emblems-phone.png"), fullPage: true });
});
