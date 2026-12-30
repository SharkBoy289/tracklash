# CLAUDE.md: start here (any Claude session, any account)

Tracklash is a Jackbox-style party game where players pick songs that play through one host Spotify Premium account.

## Orientation, in order
0. Run `pnpm install`, then `pnpm status`: branch, PRs, issues, what waits on the owner, and what is stale.
1. `.planning/STATE.md`: where the project is right now (GSD state).
2. `.planning/ROADMAP.md`: phases and what each delivers.
3. `.planning/research/SUMMARY.md`: the key decisions and why; the full research files sit next to it.
4. `.planning/RISKS.md`: "balls that could hit us". Check before touching Spotify or infra.
5. `.planning/LEDGER.md`: what the owner has actually reviewed or tested vs only agreed to; what is verified vs reported. Keep it honest and current.
6. `docs/SOP-tickets.md`: how to pick up, work and close GitHub issues. **Follow it.**

## Process
- GSD workflow: discuss → plan → execute → verify (UAT) per phase. Use the `/gsd-*` skills if available; otherwise follow the same steps by hand.
- The owner tests every testable step. Each user-facing PR includes UAT steps.
- Use the scripts for repeated steps: `pnpm claim <issue>`, `pnpm check`, `pnpm ship "<message>"`, `pnpm stale` (SOP §9).
- TDD: write the failing test first, especially for bug fixes.

## Hard rules
- Never commit secrets. The Spotify refresh token and client secret live only in env vars or the host's secret store.
- Never drive the owner's real Spotify account from automated tests. Use the fake Spotify adapter; real-API contract tests are manual or nightly only.
- Claim an issue before working on it (see SOP §3) so parallel sessions don't collide.
