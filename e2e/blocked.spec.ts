import { expect, test } from "./helpers.ts";

test("the TV works in a browser that refuses all storage", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    for (const name of ["localStorage", "sessionStorage"]) Object.defineProperty(window, name, { get: () => { throw new Error("blocked"); } });
  });
  await page.goto("/tv");
  await page.getByRole("button", { name: "Open a room" }).click();
  await expect(page.getByTestId("room-code")).toHaveText(/^[A-Z]{4}$/);
  await page.getByRole("button", { name: "Lobby music on" }).click();
  await expect(page.getByRole("button", { name: "Lobby music off" })).toBeVisible();
  expect(errors).toEqual([]);
});
