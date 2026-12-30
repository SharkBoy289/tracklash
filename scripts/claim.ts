import { currentBranch, gh, git, lines, main, uncommitted } from "./lib/run.ts";
import { branchFor, issueOf } from "./lib/rules.ts";

const HELP = `pnpm claim <issue> [--from <ref>]
Marks a ready issue in progress, comments the claim and switches to a new <type>/<issue>-<slug> branch.
The branch starts at origin/main, or at --from when stacking on unmerged work.
Refuses if the issue is not status:ready, already has a branch, or this checkout has uncommitted work.`;

await main(HELP, { from: { type: "string" } }, ([arg, ...extra], { from }) => {
  if (!/^\d+$/.test(arg ?? "") || extra.length) throw new Error("give one issue number, for example: pnpm claim 12");
  const number = Number(arg);
  const issue = JSON.parse(gh("issue", "view", String(number), "--json", "title,state,labels")) as { title: string; state: string; labels: { name: string }[] };
  const labels = issue.labels.map((l) => l.name);
  if (issue.state !== "OPEN") throw new Error(`#${number} is closed`);
  if (labels.includes("status:in-progress")) throw new Error(`#${number} is already claimed. See: gh issue view ${number} --comments`);
  if (!labels.includes("status:ready")) throw new Error(`#${number} is not status:ready, so it can't be picked up yet (SOP §3)`);
  if (uncommitted().length) throw new Error("this checkout has uncommitted work");

  git("fetch", "--quiet", "origin");
  const taken = [
    ...lines(git("for-each-ref", "refs/heads", "--format=%(refname:lstrip=2)")),
    ...lines(git("ls-remote", "--heads", "origin")).map((l) => l.replace(/^.*refs\/heads\//, "")),
  ].find((b) => issueOf(b) === number);
  if (taken) throw new Error(`#${number} already has a branch: ${taken}`);
  const start = git("rev-parse", "--verify", "--end-of-options", `${typeof from === "string" ? from : "origin/main"}^{commit}`);
  const branch = branchFor(number, issue.title, labels);

  gh("issue", "edit", String(number), "--add-label", "status:in-progress", "--remove-label", "status:ready");
  const session = process.env.CLAUDE_CODE_SESSION_ID;
  gh("issue", "comment", String(number), "--body", `Claimed by ${session ? `Claude session ${session}` : "a local checkout"} on branch \`${branch}\`.`);
  git("switch", "--no-track", "-c", branch, start);
  console.log(`Claimed #${number}. Now on ${currentBranch()}`);
  return 0;
});
