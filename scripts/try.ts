import { spawn } from "node:child_process";
import { join } from "node:path";
import { main } from "./lib/run.ts";
import { checkoutVersion, mainCheckout, portFor, versions } from "./lib/versions.ts";

const HELP = `pnpm try                          lists every version
pnpm try v0.5                     runs that version with made-up songs, next to whatever else is running
pnpm try v0.5 --spotify           the same with your real Spotify (v0.3 and later). Stop other games first
pnpm try v0.5 --branch idea/tiny  starts a new branch from that version, in its own folder, to build on it
What each version added: VERSIONS.md`;

const answers = (port: number) => fetch(`http://127.0.0.1:${port}/healthz`, { signal: AbortSignal.timeout(1_000) }).then((r) => r.ok, () => false);

await main(HELP, { spotify: { type: "boolean" }, branch: { type: "string" } }, async ([tag, ...extra], { spotify, branch }) => {
  const all = versions();
  if (!tag) {
    for (const v of all) console.log(`${v.tag.padEnd(7)}${v.title.padEnd(40)}${v.date}`);
    console.log("\nRun one with, for example: pnpm try v0.5");
    return 0;
  }
  if (extra.length) throw new Error("give one version, for example: pnpm try v0.5");
  const port = portFor(tag);
  if (await answers(port)) {
    console.log(`${tag} is already running: http://127.0.0.1:${port}/tv`);
    return 0;
  }
  if (spotify) {
    // Two games would use up each other's login and fight over one pair of speakers.
    for (const p of [3100, 3200, ...all.map((v) => portFor(v.tag))]) if (await answers(p)) throw new Error(`another game is running on port ${p}. Stop it first (Ctrl+C in its Terminal tab)`);
  }
  console.log(`Getting ${tag} ready…`);
  const folder = checkoutVersion(tag, typeof branch === "string" ? branch : undefined);
  console.log(`${tag}: ${all.find((v) => v.tag === tag)!.title}\nFolder: ${folder}\nOpen http://127.0.0.1:${port}/tv in Chrome. Stop with Ctrl+C.\n`);
  const env: NodeJS.ProcessEnv = { ...process.env, PORT: String(port), ...(spotify ? { TRACKLASH_DATA: join(mainCheckout(), ".data") } : { SPOTIFY: "fake" }) };
  const game = spawn("pnpm", ["start"], { cwd: folder, env, stdio: "inherit" });
  for (const signal of ["SIGINT", "SIGTERM"] as const) process.on(signal, () => game.kill(signal));
  return new Promise((done) => game.once("exit", (code) => done(code ?? 0)));
});
