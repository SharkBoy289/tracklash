import { devices, expect, test, type Browser, type Page } from "@playwright/test";

const pixel = devices["Pixel 7"];

async function openRoom(browser: Browser) {
  const tv = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage();
  await tv.goto("/tv");
  await tv.getByRole("button", { name: "Open a room" }).click();
  const code = await tv.getByTestId("room-code").innerText();
  expect(code).toMatch(/^[A-Z]{4}$/);
  return { tv, code };
}
async function join(browser: Browser, code: string, name: string): Promise<Page> {
  const phone = await (await browser.newContext(pixel)).newPage();
  await phone.goto(`/?code=${code}`);
  await expect(phone.getByLabel("Room code")).toHaveValue(code);
  await phone.getByLabel("Your name").fill(name);
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.getByTestId("my-name")).toHaveText(name);
  return phone;
}

test("friends join, one phone drops and returns, the VIP starts, a late friend watches", async ({ browser }) => {
  const { tv, code } = await openRoom(browser);
  const ana = await join(browser, code, "Ana");
  await expect(ana.getByRole("button", { name: "Everybody's in" })).toBeDisabled();
  const bo = await join(browser, code, "Bo");
  await join(browser, code, "Cy");
  await expect(tv.getByTestId("seat")).toHaveText(["AnaVIP", "Bo", "Cy"]);

  await bo.goto("about:blank");
  await expect(tv.getByTestId("seat").nth(1)).toContainText("reconnecting");
  await bo.goto("/");
  await expect(bo.getByTestId("my-name")).toHaveText("Bo");
  await expect(tv.getByTestId("seat")).toHaveText(["AnaVIP", "Bo", "Cy"]);

  await tv.reload();
  await expect(tv.getByTestId("room-code")).toHaveText(code);

  await ana.getByRole("button", { name: "Everybody's in" }).click();
  await expect(tv.getByRole("heading", { name: "Everybody's in!" })).toBeVisible();
  await expect(bo.getByText("Look at the TV")).toBeVisible();
  const late = await join(browser, code, "Dee");
  await expect(late.getByText("You're in the audience")).toBeVisible();
});

test("a full lobby fits on the TV, and the ninth phone is audience", async ({ browser }, info) => {
  const { tv, code } = await openRoom(browser);
  let last: Page | undefined;
  for (let i = 1; i <= 9; i++) last = await join(browser, code, `WWWWWWWWWW${i}`);
  await expect(tv.getByTestId("seat")).toHaveCount(8);
  await expect(tv.getByText("1 in the audience")).toBeVisible();
  await expect(last!.getByText("All 8 seats are taken")).toBeVisible();
  for (const [width, height] of [[1920, 1080], [1280, 720]] as const) {
    await tv.setViewportSize({ width, height });
    await expect(tv.getByTestId("hint")).toBeInViewport({ ratio: 1 });
    await expect(tv.getByTestId("room-code")).toBeInViewport({ ratio: 1 });
    await expect(tv.getByRole("img", { name: "QR code to join" })).toBeInViewport({ ratio: 1 });
  }
  await tv.screenshot({ path: info.outputPath("tv.png"), animations: "disabled" });
  await last!.screenshot({ path: info.outputPath("phone.png") });
});

test("clear messages for a wrong code and a taken name", async ({ browser }) => {
  const { code } = await openRoom(browser);
  await join(browser, code, "Ana");
  const phone = await (await browser.newContext(pixel)).newPage();
  await phone.goto("/");
  await phone.getByLabel("Room code").fill("ZZZZ" === code ? "XXXX" : "ZZZZ");
  await phone.getByLabel("Your name").fill("ana");
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.getByRole("alert")).toContainText("No room with that code");
  await phone.getByLabel("Room code").fill(code);
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.getByRole("alert")).toContainText("already has that name");
});
