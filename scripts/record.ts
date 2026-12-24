import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { chromium, devices, type Page } from "@playwright/test";
import { main } from "./lib/run.ts";
import { checkoutVersion, versionsHome } from "./lib/versions.ts";

const HELP = `pnpm record v0.5     films a whole game of that version, TV and phone side by side, on made-up music
pnpm record now      the same for the code in this folder (run pnpm build first)
  --mode <text>      chooses this in the VIP's "Prompts" or "Game" list first
Songs are cut to a few seconds. Needs ffmpeg. Films land next to the repo, in tracklash-versions/films.`;

/** Plays one phone for one step, only through what is on its screen, so it works on every version. */
async function play(phone: Page, i: number, step: number) {
  await phone.evaluate(({ i, step }) => {
    const seen = (el: Element) => (el as HTMLElement).offsetParent !== null;
    const buttons = [...document.querySelectorAll("button")].filter((b) => seen(b) && !b.disabled);
    const press = (text: string) => buttons.find((b) => b.textContent!.trim() === text);
    const type = (el: HTMLInputElement | HTMLTextAreaElement, text: string) => {
      if (el.value) return;
      Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), "value")!.set!.call(el, text);
      el.dispatchEvent(new Event("input", { bubbles: true }));
    };
    const songs = ["midnight fries", "slow goodbye", "robot heart", "banana parade", "thunder socks", "moonlight taxes", "karaoke ghost", "sad volcano"];
    const lines = ["A song for losing your keys again", "The elevator stops between floors", "Grandma just found the group chat"];
    const lock = press("Lock it in") ?? press("Send it");
    const text = document.querySelector("textarea") as HTMLTextAreaElement | null;
    if (text && seen(text)) type(text, lines[i]!);
    if (lock) return lock.click();
    const search = [...document.querySelectorAll("input")].find((el) => seen(el) && !["checkbox", "radio", "range"].includes(el.type));
    const hit = [...document.querySelectorAll(".search li button")].find((b) => !(b as HTMLButtonElement).disabled) as HTMLButtonElement | undefined;
    if (hit) return hit.click();
    if (search) return type(search, songs[(i * 3 + step) % songs.length]!);
    const choices = [...document.querySelectorAll(".choices button")] as HTMLButtonElement[];
    const open = choices.filter((b) => !b.disabled);
    const need = Math.min(open.length, document.body.innerText.includes("Tap your top") ? 3 : 1);
    if (open.filter((b) => b.ariaPressed === "true").length < need) return open.filter((b) => b.ariaPressed !== "true")[(i + step) % open.filter((b) => b.ariaPressed !== "true").length]?.click();
    const suspects = [...document.querySelectorAll(".suspects")].find((g) => !g.querySelector("[aria-pressed=true]"));
    if (suspects) ([...suspects.querySelectorAll("button:not(:disabled)")][step % 2] as HTMLButtonElement | undefined)?.click();
  }, { i, step });
}

/** Old versions print the port they were given, so 0 won't do. */
const freePort = () => new Promise<number>((done) => {
  const probe = createServer().listen(0, () => {
    const { port } = probe.address() as { port: number };
    probe.close(() => done(port));
  });
});

await main(HELP, { mode: { type: "string" } }, async ([which, ...extra], { mode }) => {
  if (!which || extra.length) throw new Error("say what to film, for example: pnpm record v0.5");
  const folder = which === "now" ? process.cwd() : checkoutVersion(which);
  const films = join(versionsHome(), "films");
  const raw = join(films, `raw-${which}-${process.pid}`);
  mkdirSync(raw, { recursive: true });
  const server = spawn(process.execPath, ["--import", "tsx", "src/main.ts"], {
    cwd: join(folder, "apps/server"), env: { ...process.env, PORT: String(await freePort()), SPOTIFY: "fake", TRACKLASH_TEST_CLOCK: "1" }, stdio: ["ignore", "pipe", "inherit"],
  });
  const browser = await chromium.launch();
  try {
    const url = await new Promise<string>((found, failed) => {
      server.once("exit", (code) => failed(new Error(`the game stopped with code ${code}`)));
      server.stdout.on("data", (d) => { const m = /(http:\/\/127\.0\.0\.1:\d+)\/tv/.exec(String(d)); if (m) found(m[1]!); });
    });
    const film = async (width: number, height: number, name: string, options = {}) => {
      const page = await (await browser.newContext({ ...options, viewport: { width, height }, ...(name && { recordVideo: { dir: raw, size: { width, height } } }) })).newPage();
      // tsx wraps named functions in this helper, which the page doesn't have.
      await page.addInitScript("globalThis.__name = (f) => f");
      page.on("pageerror", (e) => console.error(`${which} page error: ${e}`));
      return page;
    };
    const phoneOnly = { userAgent: devices["Pixel 7"].userAgent, isMobile: true, hasTouch: true };
    const tv = await film(1280, 720, "tv");
    await tv.goto(`${url}/tv`);
    await tv.getByRole("button", { name: "Open a room" }).click();
    const code = await tv.getByTestId("room-code").innerText();
    const phones: Page[] = [];
    for (const [i, name] of ["Ana", "Bo", "Cy"].entries()) {
      const phone = await film(360, 720, i === 0 ? "phone" : "", phoneOnly);
      await phone.goto(`${url}/?code=${code}`);
      await phone.getByLabel("Your name").fill(name);
      await phone.getByRole("button", { name: "Join" }).click();
      await phone.waitForTimeout(700);
      phones.push(phone);
    }
    if (typeof mode === "string") {
      const list = phones[0]!.locator("select").filter({ has: phones[0]!.locator("option", { hasText: mode }) }).first();
      await list.selectOption({ label: await list.locator("option", { hasText: mode }).first().innerText() });
    }
    await tv.waitForTimeout(2_500);
    await phones[0]!.getByRole("button", { name: "Everybody's in" }).click();
    let ended = false, clipSince = 0;
    for (let step = 0; step < 900 && !ended; step++) {
      await tv.waitForTimeout(400);
      await Promise.all(phones.map((p, i) => play(p, i, step)));
      const now = await tv.evaluate(() => ({ clip: document.querySelector(".progress i") !== null, final: /Final|Last|duel/.test(document.querySelector("header")?.textContent ?? ""), over: document.querySelector("[data-testid=champion]") !== null }));
      ended = now.over;
      if (!now.clip) clipSince = 0;
      else if (!clipSince) clipSince = Date.now();
      else if (Date.now() - clipSince > 3_500) {
        await tv.request.post(`${url}/test/advance/${(now.final ? 15_000 : 35_000) - (Date.now() - clipSince)}`);
        clipSince = 0;
      }
      // v0.1 is only the lobby: after "Everybody's in" nothing else happens.
      if (step === 15 && which === "v0.1") break;
    }
    await tv.waitForTimeout(ended ? 10_000 : 500);
    const films2 = [await tv.video()!.path(), await phones[0]!.video()!.path()];
    await browser.close();
    const out = join(films, `${which === "now" ? "now" : which}${typeof mode === "string" ? `-${mode.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : ""}.mp4`);
    const made = spawnSync("ffmpeg", ["-y", "-loglevel", "error", "-sseof", "-600", "-i", films2[0]!, "-sseof", "-600", "-i", films2[1]!, "-filter_complex", "[0:v][1:v]hstack=inputs=2:shortest=1", "-c:v", "libx264", "-preset", "veryfast", "-crf", "27", "-pix_fmt", "yuv420p", "-movflags", "+faststart", out], { encoding: "utf8" });
    if (made.status !== 0) throw new Error(`ffmpeg failed: ${made.stderr}`);
    console.log(`${which}: ${ended || which === "v0.1" ? "reached the end" : "DID NOT REACH A WINNER"}. ${out}`);
    return ended || which === "v0.1" ? 0 : 1;
  } finally {
    await browser.close().catch(() => {});
    server.kill();
    rmSync(raw, { recursive: true, force: true });
  }
});
