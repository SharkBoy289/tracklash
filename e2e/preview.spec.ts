import { expect, join, openRoom, test } from "./helpers.ts";

const REAL = "spotify:track:11dFghVXANMlKmJXsNCbNl";
const FAKE = "fake:track:0:Midnight%20Fries";

test("a phone can hear its song and choose where it starts before locking it in", async ({ browser, serverUrl }, info) => {
  const { tv, code } = await openRoom(browser, serverUrl);
  const phones = [];
  for (const n of ["Ana", "Bo", "Cy"]) phones.push(await join(browser, serverUrl, code, n));
  const ana = phones[0]!;
  // The test server only has made-up songs, so Ana's phone is shown a real song's id. Spotify itself is replaced.
  let picked = "";
  await ana.routeWebSocket(/socket\.io/, (ws) => {
    const server = ws.connectToServer();
    ws.onMessage((m) => { if (String(m).includes("player:pick")) picked = String(m); server.send(String(m).replaceAll(REAL, FAKE)); });
    server.onMessage((m) => ws.send(String(m).replaceAll(FAKE, REAL)));
  });
  let players = 0;
  await ana.context().route("https://open.spotify.com/**", (route) => { players++; return route.fulfill({ contentType: "text/html", body: "<body style='background:#282828;color:#fff'>Spotify player" }); });
  await ana.reload();
  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByTestId("prompt")).toBeVisible();
  await tv.request.post("/test/advance/4000");

  await ana.getByLabel("Search for a song").fill("midnight fries");
  await ana.locator(".search li button").first().click();
  await expect(ana.frameLocator("iframe.preview").getByText("Spotify player")).toBeVisible();
  expect(players).toBe(1);
  const slider = ana.getByRole("slider");
  await expect(ana.getByText("The TV plays 1:00 to 1:20 of 3:20")).toBeVisible();
  // The end of the slider is the last moment a whole clip fits.
  await slider.fill("179000");
  await expect(ana.getByText("The TV plays 2:59 to 3:19 of 3:20")).toBeVisible();
  await expect(ana.getByRole("button", { name: "1 second later" })).toBeDisabled();
  await slider.fill("95000");
  await ana.getByRole("button", { name: "5 seconds later" }).click();
  await ana.getByRole("button", { name: "1 second earlier" }).click();
  await expect(ana.getByText("The TV plays 1:39 to 1:59 of 3:20")).toBeVisible();
  // Dragging the yellow part, as a finger would.
  const bar = (await slider.boundingBox())!;
  const at = (share: number) => [bar.x + bar.width * share, bar.y + bar.height / 2] as const;
  await ana.mouse.move(...at(0.57));
  await ana.mouse.down();
  await ana.mouse.move(...at(0.27), { steps: 8 });
  await ana.mouse.up();
  await expect(ana.getByText(/The TV plays 0:(3[5-9]|4[0-3]) to/)).toBeVisible();
  // And a tap next to it moves it there.
  await ana.touchscreen.tap(...at(0.8));
  await expect(ana.getByText(/The TV plays 2:(2\d|3\d) to/)).toBeVisible();
  await slider.fill("90000");
  await expect(ana.getByRole("button", { name: "Lock it in" })).toBeInViewport({ ratio: 1 });
  await ana.screenshot({ path: info.outputPath("12-preview-phone.png") });

  // Phones often reload a page after a visit to another app.
  await ana.reload();
  await expect(ana.getByRole("heading", { name: "Midnight Fries" })).toBeVisible();
  await expect(ana.getByText("The TV plays 1:30 to 1:50 of 3:20")).toBeVisible();
  await ana.getByRole("button", { name: "Lock it in" }).click();
  await expect(ana.getByText("Locked in")).toBeVisible();
  await expect(ana.locator("iframe")).toHaveCount(0);
  expect(picked).toContain('"startMs":90000');
  await expect(tv.locator("iframe")).toHaveCount(0);
  await expect(tv.getByText("Midnight Fries")).toHaveCount(0);
});
