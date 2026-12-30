import { main } from "./lib/run.ts";
import { staleness } from "./lib/rules.ts";
import { snapshot } from "./lib/snapshot.ts";

const HELP = `pnpm stale
Lists stale work with a suggested command for each. Read-only: it never deletes, closes or pushes.
Flags: in-progress issues quiet for 24h, open PRs with red CI or conflicts,
local branches and worktrees whose PR is merged, and STATE.md older than the newest merged PR.
Exit code: 0 nothing stale, 1 something is stale, 2 the check itself failed.`;

await main(HELP, {}, async () => {
  const findings = staleness(await snapshot(), Date.now());
  for (const f of findings) console.log(`! ${f.problem}\n    ${f.suggest}`);
  if (!findings.length) console.log("Nothing stale.");
  return findings.length ? 1 : 0;
});
