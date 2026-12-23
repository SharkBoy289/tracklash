import { expect, join, openRoom, test } from "./helpers.ts";

test("a pasted link goes straight to Lock it in, and other links explain themselves", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const phones = [];
  for (const n of ["Ana", "Bo", "Cy"]) phones.push(await join(browser, serverUrl, code, n));
  const ana = phones[0]!;
  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await tv.request.post("/test/advance/5000");
  const box = ana.getByLabel("Search for a song");
  await expect(box).toBeVisible();
  await ana.screenshot({ path: info.outputPath("9-empty-phone.png") });
  await box.fill("https://open.spotify.com/playlist/11dFghVXANMlKmJXsNCbNl");
  await expect(ana.getByRole("alert")).toContainText("isn't a song");
  await ana.screenshot({ path: info.outputPath("9-playlist-phone.png") });
  await box.fill("https://www.youtube.com/watch?v=x");
  await expect(ana.getByRole("alert")).toContainText("Only Spotify links");
  await box.fill("Check this out https://open.spotify.com/track/11dFghVXANMlKmJXsNCbNl?si=1");
  await expect(ana.getByRole("heading", { name: "Song From Link CbNl" })).toBeVisible();
  await ana.getByRole("button", { name: "Back to search" }).click();
  await expect(box).toHaveValue("");

  // 127.0.0.1 counts as secure, so the Paste button shows up here even though it won't on home Wi-Fi.
  await ana.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await ana.evaluate(() => navigator.clipboard.writeText("https://spotify.link/abc"));
  await ana.getByRole("button", { name: "Paste a Spotify link" }).click();
  await expect(ana.getByRole("heading", { name: "Song From A Short Link" })).toBeVisible();
  await ana.getByRole("button", { name: "Lock it in" }).click();
  await expect(ana.getByText("Locked in")).toBeVisible();
});
