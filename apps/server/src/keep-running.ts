import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

/** Runs the game and starts it again if it crashes. The rooms come back from the save file. */
const TOO_SOON_MS = 5_000;
let stopping = false;
let child: ReturnType<typeof spawn>;

function run() {
  const startedAt = Date.now();
  child = spawn(process.execPath, ["--import", "tsx", fileURLToPath(new URL("./main.ts", import.meta.url))], { stdio: "inherit" });
  child.once("exit", (code) => {
    if (stopping || code === 0) process.exit(code ?? 0);
    // Crashing right at the start means it can't run at all, for example because the port is taken.
    if (Date.now() - startedAt < TOO_SOON_MS) process.exit(code ?? 1);
    console.error("The game crashed. Starting it again with the same rooms.");
    run();
  });
}
for (const signal of ["SIGINT", "SIGTERM"] as const) {
  process.on(signal, () => {
    // Ctrl+C can reach the game directly as well. A second signal does no harm.
    stopping = true;
    child.kill(signal);
  });
}
run();
