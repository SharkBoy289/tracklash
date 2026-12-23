# SOP: How we handle tickets (GitHub Issues)

This SOP applies to every contributor: the owner, any Claude Code session, on any account.
If you are an AI agent picking up this repo cold, read `CLAUDE.md` first, then this file.

## 1. Every piece of work is an issue

- No code change without an issue. A typo fix can share an issue with related work, but it still needs one.
- Make issues from the templates in `.github/ISSUE_TEMPLATE/`: **Feature**, **Bug**, **Spike** (research or experiment) and **UAT** (a manual test run by the owner).
- Title format: `[area] short imperative`, for example `[spotify] Refresh host token before expiry`.

## 2. Labels

| Label group | Values | Meaning |
|---|---|---|
| `type:` | feature, bug, spike, uat, chore, docs | What kind of work |
| `area:` | server, host-ui, player-ui, spotify, protocol, infra, testing, game-design | Where it lives |
| `prio:` | p0, p1, p2, p3 | p0 = blocks play or is broken in prod; p3 = nice to have |
| `status:` | needs-triage, ready, in-progress, needs-uat, blocked | Workflow state (see below) |
| `phase:` | phase-N | Which roadmap phase it belongs to (`.planning/ROADMAP.md`) |
| `risk` | | Touches a "ball that could hit us" from `.planning/RISKS.md` |

## 3. Workflow states

```
needs-triage → ready → in-progress → needs-uat → closed
                   ↘ blocked ↗
```

1. **needs-triage**: just opened. Triage adds type, area, prio and phase labels, plus acceptance criteria.
2. **ready**: has clear acceptance criteria that can be tested. Only `ready` issues get picked up.
3. **in-progress**: someone (a person or an agent) owns it. Assign it, or comment `Claimed by <session/account>` so two sessions never work the same ticket.
4. **needs-uat**: code is merged and automated tests pass, but the owner still has to try it by hand. The PR description lists the exact steps to test.
5. **closed**: the owner confirmed UAT passed (or no UAT applies), and that is recorded in a comment.
6. **blocked**: comment what blocks it and link the blocking issue.

## 4. Definition of Ready

- The problem or goal is stated in one or two sentences.
- Acceptance criteria are written as checkboxes, each one testable.
- The test layers are named: unit / integration / e2e (Playwright) / bot / UAT.
- Dependencies are linked.

## 5. Definition of Done

- [ ] All acceptance criteria are met.
- [ ] Tests added at the right layers, and CI is green.
- [ ] No secrets committed (`.env` is gitignored; the Spotify refresh token never enters git).
- [ ] Docs and `.planning/` updated if behaviour or architecture changed.
- [ ] PR links the issue (`Closes #N`) and includes **UAT steps** if the change is user-facing.
- [ ] Owner UAT passed (for `needs-uat` issues), recorded as a comment on the issue.

## 6. Branches, commits, PRs

- Branch: `<type>/<issue#>-<slug>`, for example `feat/12-room-codes`.
- Commits: Conventional Commits (`feat:`, `fix:`, `test:`, `docs:`, `chore:`), referencing `#N`.
- One issue per PR where possible. Squash-merge into `main`.
- `main` must always be deployable.

## 7. Bugs found during UAT or by bots

- Open a **Bug** issue with: steps to reproduce, expected vs actual, device/browser, room code, logs or a Playwright trace if available.
- Every fixed bug gets a regression test (unit, e2e or bot scenario) **before** the fix (TDD). Link the test in the PR.

## 8. Handoff between sessions and accounts

- State lives in git, not in anyone's chat history: `.planning/STATE.md` (GSD) plus open issues.
- Before stopping work: push your branch, comment on the issue with what's done, what's next and any gotchas, then update `.planning/STATE.md`.
- When starting: run `pnpm status`, then read `CLAUDE.md` → `.planning/STATE.md` → the issues labelled `status:in-progress`, then `status:ready` sorted by priority.

## 9. Scripts for repeated steps

**Anything done by hand three times becomes a script** in `scripts/`, with a pnpm alias, `--help`, and unit tests for its rules.

| Command | Use it to |
|---|---|
| `pnpm status` | Start every session: see the branch, PRs, issues, what waits on the owner, and what is stale |
| `pnpm stale` | Check for stale work. Exits 1 if there is any, 2 if the check itself failed. It only suggests commands |
| `pnpm claim <issue>` | Claim a `ready` issue (§3) and create its branch. Add `--from <ref>` to stack on unmerged work |
| `pnpm check` | Run lint, types, unit tests, secret scan and e2e together before pushing |
| `pnpm ship "<message>"` | Check, commit what is staged, push, and open the PR if there is none. Never merges |

Read a suggested command before you run it: another session may still be using that branch or worktree.
