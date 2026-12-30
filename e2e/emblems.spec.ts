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
  for (const name of ["Maximilian X", "Jonathan", "Rebecca", "Fay", "Gus", "Hal"]) await join(browser, serverUrl, code, name);
  // Windows and Linux have wider letters than Apple.
  await tv.addStyleTag({ content: ":root { font-family: Verdana, 'DejaVu Sans', sans-serif !important; }" });
  for (const [w, h] of [[1920, 1080], [1280, 720]] as const) {
    await tv.setViewportSize({ width: w, height: h });
    await expect(tv.getByTestId("hint")).toBeInViewport({ ratio: 1 });
    // Normal names fit next to their emblem.
    expect(await tv.locator(".seat > span").evaluateAll((all) => all.filter((el) => el.scrollWidth > el.clientWidth).map((el) => el.textContent))).toEqual([]);
    await tv.waitForTimeout(500);
    await tv.screenshot({ path: info.outputPath(`emblems-tv-${w}.png`) });
  }
  // Someone may open the TV page on a phone or in a small window. No character may cover a name, the code or the QR code.
  for (const [w, h] of [[390, 844], [360, 640], [700, 500]] as const) {
    await tv.setViewportSize({ width: w, height: h });
    const covered = await tv.evaluate(() => {
      const box = (el: Element) => el.getBoundingClientRect();
      const others = [...document.querySelectorAll(".seat > span, .code, .qr, .join .logo")];
      return [...document.querySelectorAll(".seat")].flatMap((seat) => [seat, seat.querySelector(".emblem")!].flatMap((el) => others
        .filter((o) => !(el === seat && seat.contains(o)))
        .filter((o) => box(el).left < box(o).right - 1 && box(o).left < box(el).right - 1 && box(el).top < box(o).bottom - 1 && box(o).top < box(el).bottom - 1)
        .map((o) => `${seat.textContent} covers ${o.className}`)));
    });
    expect(covered, `${w}x${h}`).toEqual([]);
    await tv.waitForTimeout(300);
    await tv.screenshot({ path: info.outputPath(`emblems-tv-${w}.png`), fullPage: true });
  }
  await bo.setViewportSize({ width: 360, height: 720 });
  await bo.screenshot({ path: info.outputPath("emblems-phone.png"), fullPage: true });
});
