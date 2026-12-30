import { execFileSync } from "node:child_process";
import { parseArgs, type ParseArgsConfig } from "node:util";

/** Arguments always travel as an array, so titles and messages can never be read as shell code. */
function run(command: string, args: string[]): string {
  try {
    return execFileSync(command, args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 64 * 1024 * 1024 }).trimEnd();
  } catch (error) {
    const stderr = String((error as { stderr?: unknown }).stderr ?? "").trim();
    throw new Error(`${command} ${args.slice(0, 2).join(" ")} failed: ${stderr || (error as Error).message}`, { cause: error });
  }
}
export const git = (...args: string[]) => run("git", args);
export const gh = (...args: string[]) => run("gh", args);
export const lines = (text: string) => text.split("\n").filter(Boolean);
export const currentBranch = () => git("branch", "--show-current");
/** `git status` lines, leaving out other sessions' worktrees, which sit inside the main checkout. */
export const uncommitted = () => lines(git("status", "--porcelain", "--", ":/", ":(top,exclude).claude/worktrees"));

/** Runs a script: handles --help, and turns any error into one line and exit code 2. */
export async function main<T extends NonNullable<ParseArgsConfig["options"]>>(
  help: string, options: T,
  body: (args: string[], values: Record<string, string | boolean | undefined>) => number | Promise<number>,
): Promise<void> {
  // `pnpm status | head` closes the pipe early. That is not an error, and must not stop a ship halfway.
  process.stdout.on("error", (error: NodeJS.ErrnoException) => { if (error.code !== "EPIPE") throw error; });
  try {
    const { values, positionals } = parseArgs({ options: { ...options, help: { type: "boolean", short: "h" } }, allowPositionals: true });
    const flags = values as Record<string, string | boolean | undefined>;
    if (flags.help) console.log(help);
    else process.exitCode = await body(positionals, flags);
  } catch (error) {
    console.error(`error: ${(error as Error).message}`);
    process.exitCode = 2;
  }
}
