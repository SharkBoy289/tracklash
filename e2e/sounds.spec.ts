import { expect, join, openRoom, test } from "./helpers.ts";

declare global {
  interface Window {
    heard: { phase: string; at: number }[];
    songEndedAt: number;
  }
}

test("effects play, but never during a song or right after one, and can be turned off", async ({ browser, serverUrl }) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  await tv.evaluate(() => {
    window.heard = [];
    window.songEndedAt = -Infinity;
    const start = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (when) {
      window.heard.push({ phase: document.querySelector(".now") ? "song" : "show", at: performance.now() - window.songEndedAt });
      start.call(this, when);
    };
    let song = false;
    new MutationObserver(() => {
      const now = document.querySelector(".now") !== null;
      if (song && !now) window.songEndedAt = performance.now();
      song = now;
    }).observe(document.body, { subtree: true, childList: true });
  });
  const heard = () => tv.evaluate(() => window.heard);
  const skip = (ms: number) => tv.request.post(`/test/advance/${ms}`);
  const phones = [];
  for (const n of ["Ana", "Bo", "Cy"]) phones.push(await join(browser, serverUrl, code, n));
  await expect.poll(async () => (await heard()).length).toBeGreaterThan(0);
  await phones[0]!.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await skip(5_000);
  for (const [i, p] of phones.entries()) {
    await p.getByLabel("Search for a song").fill(`tune ${i}`);
    await p.getByRole("listitem").getByRole("button").first().click();
    await p.getByRole("button", { name: "Lock it in" }).click();
    await expect(p.getByText("Locked in")).toBeVisible();
  }
  await skip(2_000);
  await expect(tv.locator(".now")).toBeVisible();
  await skip(3 * 38_000);
  await expect(tv.getByText("Which song fits best?")).toBeVisible();
  // Vote at once: these would beep if the pause after the last song weren't respected.
  for (const p of phones) await p.locator(".choices button:enabled").first().click();
  await tv.waitForTimeout(3_200);
  await skip(2_000);
  await expect(tv.getByTestId("reveal-card")).toBeVisible();
  await expect.poll(async () => (await heard()).some((n) => n.at !== null && n.at > 0 && n.at < 60_000)).toBe(true);
  const notes = await heard();
  expect(notes.filter((n) => n.phase === "song")).toEqual([]);
  expect(notes.filter((n) => n.at >= 0 && n.at < 2_900)).toEqual([]);

  const second = await openRoom(browser, serverUrl);
  await second.tv.getByRole("button", { name: "Effects on" }).click();
  await second.tv.evaluate(() => {
    window.heard = [];
    OscillatorNode.prototype.start = () => void window.heard.push({ phase: "off", at: 0 });
  });
  await join(browser, serverUrl, second.code, "Dee");
  await expect(second.tv.getByTestId("seat")).toHaveCount(1);
  expect(await second.tv.evaluate(() => window.heard)).toEqual([]);
});
