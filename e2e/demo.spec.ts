import { spawn } from "node:child_process";
import { expect, test as base } from "@playwright/test";

const test = base.extend<{ demoUrl: string }>({
  demoUrl: async ({}, use) => {
    const server = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], {
      cwd: "apps/server", env: { ...process.env, PORT: "0", DEMO: "1", TRACKLASH_TEST_CLOCK: "1" }, stdio: ["ignore", "pipe", "inherit"],
    });
    const url = await new Promise<string>((resolve) => server.stdout.on("data", (d) => {
      const m = /TV:\s+(http:\/\/127\.0\.0\.1:\d+)/.exec(String(d));
      if (m) resolve(m[1]!);
    }));
    await use(url);
    server.kill();
  },
});

for (const [name, viewport] of [["laptop", { width: 1440, height: 810 }], ["phone", { width: 390, height: 844 }]] as const) {
  test(`a visitor plays the demo alone on a ${name}`, async ({ page, demoUrl }, info) => {
    const problems: string[] = [];
    page.on("pageerror", (e) => problems.push(e.message));
    // Listens in on everything the page sends to the speakers.
    await page.addInitScript(() => {
      const w = window as unknown as { loudest: () => number };
      let ear: AnalyserNode | null = null;
      const connect = AudioNode.prototype.connect as (this: AudioNode, to: AudioNode) => AudioNode;
      AudioNode.prototype.connect = function (this: AudioNode, to: AudioNode) {
        if (to instanceof AudioDestinationNode) connect.call(this, (ear ??= new AnalyserNode(to.context, { fftSize: 32768 })));
        return connect.call(this, to);
      } as typeof AudioNode.prototype.connect;
      w.loudest = () => {
        if (!ear) return 0;
        const wave = new Float32Array(ear.fftSize);
        ear.getFloatTimeDomainData(wave);
        return wave.reduce((max, x) => Math.max(max, Math.abs(x)), 0);
      };
    });
    const heard = () => page.frames().find((f) => f.url().includes("/tv"))!.evaluate(() => (window as unknown as { loudest: () => number }).loudest());
    await page.setViewportSize(viewport);
    await page.goto(demoUrl);
    await expect(page).toHaveURL(/\/demo$/);
    const shot = (step: string) => page.screenshot({ path: info.outputPath(`${step}.png`) });
    await shot("1-start");
    await page.getByRole("button", { name: "Play the demo" }).click();
    const tv = page.frameLocator('iframe[title="The TV"]');
    const phone = page.frameLocator('iframe[title="Your phone"]');
    await expect(tv.getByTestId("seat")).toHaveCount(3);
    await phone.getByLabel("Your name").fill("Visitor");
    await phone.getByRole("button", { name: "Join" }).click();
    await expect(tv.getByTestId("seat")).toHaveCount(4);
    await phone.getByRole("button", { name: "+ Add a bot" }).click();
    await expect(tv.getByTestId("seat")).toHaveCount(5);
    await shot("2-lobby");
    // The phone is the remote now, so the TV has no buttons for bots.
    await expect(tv.getByRole("button", { name: /bot|Remove/ })).toHaveCount(0);
    await phone.getByRole("button", { name: "Remove Pickle" }).click();
    await expect(tv.getByTestId("seat")).toHaveCount(4);
    await expect.poll(heard).toBeGreaterThan(0.05);
    console.log("theme", await heard());
    await phone.getByRole("button", { name: "Everybody's in" }).click();
    await expect(tv.getByTestId("prompt")).toBeVisible();
    await page.request.post(`${demoUrl}/test/advance/4500`);
    await phone.getByLabel("Search for a song").fill("midnight pizza");
    await phone.getByRole("button", { name: /Midnight Pizza All Night/ }).click();
    await shot("3-pick");
    // The theme is over long before anybody sings.
    await expect.poll(heard).toBe(0);
    await phone.getByRole("button", { name: "Lock it in" }).click();
    await expect(tv.locator(".chip.done")).toHaveCount(4, { timeout: 15_000 });
    await expect(phone.getByRole("heading", { name: "Listen up" })).toBeVisible();
    await expect.poll(heard, { timeout: 10_000 }).toBeGreaterThan(0.05);
    console.log("song", await heard());
    await shot("4-listen");
    expect(problems).toEqual([]);
  });
}
