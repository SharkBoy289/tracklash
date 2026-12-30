import { runChecks } from "./lib/checks.ts";
import { main } from "./lib/run.ts";

const HELP = `pnpm check
Runs lint, typecheck, unit tests, gitleaks (history and staged changes) and Playwright e2e at the same time.
Prints one line per check, and logs only for failures. Exit code: 0 all passed, 1 something failed.`;

await main(HELP, {}, async () => ((await runChecks()) ? 0 : 1));
