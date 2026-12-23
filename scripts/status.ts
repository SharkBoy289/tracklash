import { currentBranch, git, main, uncommitted } from "./lib/run.ts";
import { isRed, staleness, type Issue } from "./lib/rules.ts";
import { snapshot } from "./lib/snapshot.ts";

const HELP = `pnpm status
One screen for a session starting cold: branch, uncommitted work, open PRs with CI,
issues in progress, ready and waiting on the owner, and staleness warnings. Read-only.`;

const section = (title: string, rows: string[]) => console.log(`\n${title}${rows.length ? "" : ": none"}${rows.map((r) => `\n  ${r}`).join("")}`);

await main(HELP, {}, async () => {
  const s = await snapshot();
  const dirty = uncommitted();
  console.log(`Branch: ${currentBranch() || "(detached)"} at ${git("log", "-1", "--format=%h %s")}`);
  console.log(`Uncommitted: ${dirty.length ? `${dirty.length} file(s)` : "none"}`);
  for (const file of dirty.slice(0, 8)) console.log(`  ${file}`);

  const priority = (i: Issue) => i.labels.find((l) => l.startsWith("prio:"))?.slice(5) ?? "p?";
  const withStatus = (status: string) => s.issues.filter((i) => i.labels.includes(`status:${status}`) && !i.labels.includes("epic"))
    .sort((a, b) => priority(a).localeCompare(priority(b)) || a.number - b.number)
    .map((i) => `#${i.number} ${priority(i)} ${i.title}`);

  section("Open PRs", s.openPrs.map((p) => {
    const ci = isRed(p.ci) ? "RED" : p.ci === "SUCCESS" ? "green" : p.ci === "NONE" ? "no CI" : "running";
    return `#${p.number} CI ${ci}${p.mergeable === "CONFLICTING" ? ", CONFLICTS" : ""}  ${p.title}  [${p.branch}]`;
  }));
  section("Waiting on the owner (needs-uat)", withStatus("needs-uat"));
  section("In progress", withStatus("in-progress"));
  section("Ready", withStatus("ready"));
  section("Stale", staleness(s, Date.now()).map((f) => `! ${f.problem}\n      ${f.suggest}`));
  return 0;
});
