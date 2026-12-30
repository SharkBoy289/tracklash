import { expect, join, openRoom, test } from "./helpers.ts";

test("a player searches the lyrics, taps a line, and the TV starts there", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const ana = await join(browser, serverUrl, code, "Ana");
  for (const n of ["Bo", "Cy"]) await join(browser, serverUrl, code, n);
  let picked = "";
  ana.on("websocket", (ws) => ws.on("framesent", ({ payload }) => { if (String(payload).includes("player:pick")) picked = String(payload); }));
  await ana.reload();
  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await tv.request.post("/test/advance/4000");

  await ana.getByLabel("Search for a song").fill("instrumental");
  await ana.locator(".search li button").first().click();
  await ana.getByRole("button", { name: "Start at a lyric" }).click();
  await expect(ana.getByText("No lyrics with times for this song")).toBeVisible();
  await ana.getByRole("button", { name: "Back to search" }).click();

  await ana.getByLabel("Search for a song").fill("robot");
  await ana.locator(".search li button").first().click();
  await ana.getByRole("button", { name: "Start at a lyric" }).click();
  const lines = ana.getByRole("list", { name: "Lyrics" }).getByRole("button");
  await expect(lines).toHaveCount(8);
  await ana.getByLabel("Search the lyrics").fill("danced in his SOCKS");
  await expect(lines).toHaveCount(1);
  await lines.first().click();
  await expect(lines.first()).toHaveAttribute("aria-pressed", "true");
  await expect(ana.getByText("The TV plays 1:09 to 1:29 of 3:20")).toBeVisible();
  await ana.getByLabel("Search the lyrics").fill("");
  await ana.screenshot({ path: info.outputPath("78-lyrics-phone.png"), fullPage: true });
  await ana.getByRole("button", { name: "Lock it in" }).click();
  await expect(ana.getByText("Locked in")).toBeVisible();
  expect(picked).toContain('"startMs":69700');
  await expect(tv.getByText("socks", { exact: false })).toHaveCount(0);
});
