import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const CHECKS: [name: string, command: string, args: string[]][] = [
  // The main checkout holds other sessions' worktrees; their files are not ours to lint.
  ["lint", "pnpm", ["lint", "--ignore-pattern", ".claude/worktrees/**"]],
  ["typecheck", "pnpm", ["typecheck"]],
  ["unit tests", "pnpm", ["test"]],
  ["secrets: history", "gitleaks", ["git", ".", "--redact", "--no-banner"]],
  ["secrets: staged", "gitleaks", ["git", ".", "--staged", "--redact", "--no-banner"]],
  ["e2e", "pnpm", ["e2e"]],
];
const LOG_LINES = 120;

function capture(command: string, args: string[]): Promise<{ ok: boolean; log: string }> {
  return new Promise((resolve) => {
    const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined } });
    let log = "";
    child.stdout.on("data", (chunk) => (log += chunk));
    child.stderr.on("data", (chunk) => (log += chunk));
    child.on("error", (error) => resolve({ ok: false, log: error.message }));
    child.on("close", (code) => resolve({ ok: code === 0, log }));
  });
}

/** Runs every check at once: one line each, then the end of the log for failures only. */
export async function runChecks(): Promise<boolean> {
  const results = await Promise.all(CHECKS.map(async ([name, command, args]) => {
    const started = Date.now();
    let result = await capture(command, args);
    // The e2e port is fixed, so another worktree's run can hold it. Wait for a turn instead of failing.
    for (let tries = 0; tries < 12 && !result.ok && result.log.includes("is already used"); tries++) {
      await sleep(10_000);
      result = await capture(command, args);
    }
    console.log(`${result.ok ? "ok  " : "FAIL"}  ${name} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
    return { name, ...result };
  }));
  const failed = results.filter((r) => !r.ok);
  for (const { name, log } of failed) console.log(`\n--- ${name} ---\n${log.trimEnd().split("\n").slice(-LOG_LINES).join("\n")}`);
  return !failed.length;
}
