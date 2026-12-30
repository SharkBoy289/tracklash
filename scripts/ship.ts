import { runChecks } from "./lib/checks.ts";
import { currentBranch, gh, git, main, uncommitted } from "./lib/run.ts";
import { issueOf, prTitle } from "./lib/rules.ts";

const HELP = `pnpm ship "<conventional commit message>" [--body "<PR description>"]
Runs pnpm check, commits what is staged, pushes the current branch and opens a PR to main if there is none.
With nothing staged it pushes the commits already made (for example, after a failed push).
Refuses on main, and when there are unstaged or untracked files: the checks would test code that is not shipped.
Never force-pushes or merges. "Closes #N" is added from the branch name.`;

await main(HELP, { body: { type: "string" } }, async ([message, ...extra], { body }) => {
  const title = prTitle(message ?? "");
  if (!message || !title || extra.length) throw new Error('give one quoted Conventional Commit message, for example "feat: room codes (#12)"');
  const branch = currentBranch();
  if (!branch || branch === "main") throw new Error("not on a work branch. Start one with: pnpm claim <issue>");
  const changes = uncommitted();
  if (changes.some((line) => line[1] !== " ")) {
    throw new Error("unstaged or untracked files. Stage what belongs in this commit and set the rest aside");
  }
  const staged = changes.length > 0;
  if (!staged && git("rev-list", "--count", "origin/main..HEAD") === "0") throw new Error("nothing staged and no commits to push");

  if (!(await runChecks())) return 1;
  if (staged) git("commit", "-m", message);
  else console.log("Nothing staged: pushing existing commits.");
  git("push", "--set-upstream", "origin", `refs/heads/${branch}:refs/heads/${branch}`);

  const existing = gh("pr", "list", "--head", branch, "--state", "open", "--json", "url", "--jq", ".[].url");
  if (existing) {
    console.log(`Pushed to ${existing}`);
    return 0;
  }
  const issue = issueOf(branch);
  const text = [
    body, issue && `Closes #${issue}`,
    process.env.CLAUDECODE && "🤖 Generated with [Claude Code](https://claude.com/claude-code)",
  ].filter(Boolean).join("\n\n");
  console.log(`Opened ${gh("pr", "create", "--base", "main", "--head", branch, "--title", title, "--body", text)}`);
  return 0;
});
