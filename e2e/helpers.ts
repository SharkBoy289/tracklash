import { spawn } from "node:child_process";
import { test as base, devices, expect, type Browser, type Page } from "@playwright/test";

/** Each worker gets its own server on a free port, because tests fast-forward that server's clock. */
export const test = base.extend<object, { serverUrl: string }>({
  serverUrl: [
    async ({}, use) => {
      const server = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], {
        cwd: "apps/server",
        env: { ...process.env, PORT: "0", SPOTIFY: "fake", TRACKLASH_TEST_CLOCK: "1" },
        stdio: ["ignore", "pipe", "inherit"],
      });
      const url = await new Promise<string>((resolve, reject) => {
        server.once("exit", (code) => reject(new Error(`server exited with ${code}`)));
        server.stdout.on("data", (d) => {
          const m = /TV:\s+(http:\/\/127\.0\.0\.1:\d+)/.exec(String(d));
          if (m) resolve(m[1]!);
        });
      });
      await use(url);
      server.kill();
    },
    { scope: "worker" },
  ],
  baseURL: async ({ serverUrl }, use) => use(serverUrl),
});
export { expect };

export const pixel = devices["Pixel 7"];

export async function openRoom(browser: Browser, baseURL: string) {
  const tv = await (await browser.newContext({ baseURL, viewport: { width: 1920, height: 1080 } })).newPage();
  await tv.goto("/tv");
  await tv.getByRole("button", { name: "Open a room" }).click();
  const code = await tv.getByTestId("room-code").innerText();
  expect(code).toMatch(/^[A-Z]{4}$/);
  return { tv, code };
}
export async function join(browser: Browser, baseURL: string, code: string, name: string): Promise<Page> {
  const phone = await (await browser.newContext({ ...pixel, baseURL })).newPage();
  await phone.goto(`/?code=${code}`);
  await expect(phone.getByLabel("Room code")).toHaveValue(code);
  await phone.getByLabel("Your name").fill(name);
  await phone.getByRole("button", { name: "Join" }).click();
  await expect(phone.getByTestId("my-name")).toHaveText(name);
  return phone;
}
