import type { Page } from "@playwright/test";
import { spawn } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join as path } from "node:path";
import { expect, join, openRoom, test } from "./helpers.ts";

test("the game crashes mid-round, restarts itself, and every screen comes back alone", async ({ browser }, info) => {
  const probe = createServer().listen(0, "127.0.0.1");
  await new Promise((r) => probe.once("listening", r));
  const { port } = probe.address() as AddressInfo;
  await new Promise((r) => probe.close(r));
  const data = await mkdtemp(path(tmpdir(), "tracklash-"));
  const url = `http://127.0.0.1:${port}`;
  const startedAt = Date.now();
  const game = spawn(process.execPath, ["--import", "tsx", "src/keep-running.ts"], {
    cwd: "apps/server",
    env: { ...process.env, PORT: String(port), SPOTIFY: "fake", TRACKLASH_TEST_CLOCK: "1", TRACKLASH_DATA: data },
    stdio: "ignore",
  });
  const up = () => expect.poll(() => fetch(`${url}/healthz`).then((r) => r.ok, () => false), { timeout: 15_000 }).toBe(true);
  try {
    await up();
    const { tv, code } = await openRoom(browser, url);
    const phones: Page[] = [];
    for (const n of ["Ana", "Bo", "Cy"]) phones.push(await join(browser, url, code, n));
    await phones[0]!.getByRole("button", { name: "Everybody's in" }).click();
    await expect(tv.getByTestId("prompt")).toBeVisible();
    const prompt = await tv.getByTestId("prompt").innerText();
    await tv.request.post("/test/advance/4000");
    await phones[1]!.getByLabel("Search for a song").fill("tune");
    await phones[1]!.getByRole("listitem").getByRole("button").first().click();
    await phones[1]!.getByRole("button", { name: "Lock it in" }).click();
    await expect(phones[1]!.getByText("Locked in")).toBeVisible();

    // Crashing within five seconds of starting counts as "can't run", so wait that out.
    await tv.waitForTimeout(Math.max(0, 5_500 - (Date.now() - startedAt)));
    for (const p of phones) await p.evaluate(() => { (window as unknown as { same?: boolean }).same = true; });
    await phones[2]!.evaluate(() => document.querySelector('script[type="module"]')!.setAttribute("src", "/assets/older.js"));
    await tv.request.post("/test/crash").catch(() => {});
    await expect(tv.getByText("We're back")).toBeVisible({ timeout: 15_000 });
    await expect(phones[2]!.getByText("Nothing is lost")).toBeVisible({ timeout: 15_000 });
    await expect(phones[0]!.getByRole("button", { name: "Continue" })).toBeVisible({ timeout: 15_000 });
    await expect.poll(() => phones[2]!.evaluate(() => (window as unknown as { same?: boolean }).same).catch(() => true), "Cy's page was from an older version, so it loaded again").toBeUndefined();
    expect(await phones[1]!.evaluate(() => (window as unknown as { same?: boolean }).same), "Bo's was not").toBe(true);
    await expect(tv.getByText("Reconnecting…")).toHaveCount(0);
    await tv.waitForTimeout(500);
    await tv.screenshot({ path: info.outputPath("10-restart-tv.png") });
    await phones[0]!.screenshot({ path: info.outputPath("10-restart-phone.png") });
    await phones[0]!.getByRole("button", { name: "Continue" }).click();
    await expect(tv.getByText("We're back")).toHaveCount(0);
    await expect(tv.getByTestId("prompt")).toHaveText(prompt);
    await expect(phones[1]!.getByText("Locked in")).toBeVisible();
    await expect(phones[2]!.getByLabel("Search for a song")).toBeVisible();
  } finally {
    const gone = new Promise((r) => game.once("exit", r));
    game.kill();
    await gone;
    await rm(data, { recursive: true, force: true });
  }
});
