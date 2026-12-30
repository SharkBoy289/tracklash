import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { git, lines } from "./run.ts";

/** Next to the repo, not inside it, so checks and other sessions never trip over old code. */
export const versionsHome = () => join(dirname(dirname(resolve(git("rev-parse", "--git-common-dir")))), "tracklash-versions");
export const mainCheckout = () => dirname(resolve(git("rev-parse", "--git-common-dir")));

export function versions(): { tag: string; title: string; date: string }[] {
  return lines(git("for-each-ref", "refs/tags/v*", "--sort=version:refname", "--format=%(refname:short)%09%(contents:subject)%09%(*committerdate:format:%b %d, %H:%M)"))
    .map((l) => l.split("\t")).map(([tag, title, date]) => ({ tag: tag!, title: title!, date: date! }));
}
/** Each version gets its own port, so several can run at the same time: v0.5 is 3305, v1.2 is 3402, v1.2.1 is 4402. */
export function portFor(tag: string): number {
  const [, major, minor, patch = "0"] = /^v(\d+)\.(\d+)(?:\.(\d+))?$/.exec(tag) ?? [];
  if (!major || !minor) throw new Error(`"${tag}" is not a version like v0.5 or v1.2.1`);
  return 3300 + Number(major) * 100 + Number(minor) + Number(patch) * 1000;
}

/** A real copy of that version in its own folder, ready to run. */
export function checkoutVersion(tag: string, branch?: string): string {
  if (!versions().some((v) => v.tag === tag)) throw new Error(`there is no ${tag}. See the list with: pnpm try`);
  const folder = join(versionsHome(), branch ? branch.replaceAll("/", "-") : tag);
  if (!existsSync(folder)) {
    git("worktree", "prune");
    if (branch) git("worktree", "add", "--quiet", "-b", branch, folder, `refs/tags/${tag}`);
    else git("worktree", "add", "--quiet", "--detach", folder, `refs/tags/${tag}`);
  }
  for (const args of [["install", "--frozen-lockfile", "--silent"], ["build"]]) {
    const done = spawnSync("pnpm", args, { cwd: folder, encoding: "utf8" });
    if (done.status !== 0) throw new Error(`pnpm ${args[0]} failed in ${folder}:\n${done.stdout}${done.stderr}`);
  }
  return folder;
}
