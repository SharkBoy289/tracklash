/** Pure decisions behind the project scripts. No git, network or clock in here, so all of it is unit-tested. */

export interface Issue { number: number; title: string; labels: string[]; createdAt: string; lastCommentAt: string | null }
export interface OpenPr {
  number: number; title: string; base: string; branch: string; issues: number[];
  updatedAt: string; committedAt: string; ci: string; mergeable: string;
}
export interface MergedPr { number: number; base: string; branch: string; headOid: string; mergedAt: string }
export interface Branch { name: string; oid: string; committedAt: string; local: boolean }
export interface Worktree { path: string; branch: string | null }
export interface Snapshot {
  issues: Issue[]; openPrs: OpenPr[]; mergedPrs: MergedPr[]; branches: Branch[];
  /** The main checkout comes first, as git lists it. */
  worktrees: Worktree[];
  stateUpdatedAt: string | null;
}
export interface Finding { problem: string; suggest: string }

const HOUR = 3_600_000;
export const STALE_HOURS = 24;

const TYPES: Record<string, string> = { feature: "feat", bug: "fix", spike: "spike", uat: "test", chore: "chore", docs: "docs" };

export function slugify(title: string): string {
  const words = title.replace(/^\s*\[[^\]]*\]/, "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[a-z0-9]+/g) ?? [];
  let slug = "";
  for (const word of words) {
    const next = slug ? `${slug}-${word}` : word.slice(0, 40);
    if (next.length > 40) break;
    slug = next;
  }
  return slug || "work";
}

export function branchFor(issue: number, title: string, labels: string[]): string {
  const type = labels.find((l) => l.startsWith("type:"))?.slice("type:".length) ?? "";
  return `${TYPES[type] ?? "chore"}/${issue}-${slugify(title)}`;
}

export function issueOf(branch: string): number | null {
  const match = /^[a-z]+\/(\d+)-/.exec(branch);
  return match ? Number(match[1]) : null;
}

/** The PR title for a commit message, or null when it is not a Conventional Commit. */
export function prTitle(message: string): string | null {
  const subject = message.trim().split("\n")[0] ?? "";
  return /^(feat|fix|test|docs|chore|refactor|perf|ci|build|style|revert)(\([^)]+\))?!?: \S/.test(subject) ? subject : null;
}

export function parseWorktrees(porcelain: string): Worktree[] {
  return porcelain.split("\n\n").flatMap((block) => {
    const path = /^worktree (.+)$/m.exec(block)?.[1];
    return path ? [{ path, branch: /^branch refs\/heads\/(.+)$/m.exec(block)?.[1] ?? null }] : [];
  });
}

export const isRed = (ci: string) => ci === "FAILURE" || ci === "ERROR";

export function staleness(s: Snapshot, now: number): Finding[] {
  return [...staleIssues(s, now), ...brokenPrs(s), ...mergedBranches(s), ...staleState(s)];
}

function staleIssues(s: Snapshot, now: number): Finding[] {
  return s.issues.filter((i) => i.labels.includes("status:in-progress")).flatMap((i) => {
    const prs = s.openPrs.filter((p) => issueOf(p.branch) === i.number || p.issues.includes(i.number));
    const activity = [
      i.createdAt, i.lastCommentAt,
      ...prs.flatMap((p) => [p.updatedAt, p.committedAt]),
      ...s.branches.filter((b) => issueOf(b.name) === i.number).map((b) => b.committedAt),
    ];
    const hours = Math.floor((now - Math.max(...activity.map((at) => (at ? Date.parse(at) : 0)))) / HOUR);
    if (hours < STALE_HOURS) return [];
    return [{
      problem: `issue #${i.number} is in progress but quiet for ${hours}h: ${i.title}`,
      suggest: `gh issue view ${i.number} --comments   # then comment progress, or set it back to status:ready`,
    }];
  });
}

function brokenPrs(s: Snapshot): Finding[] {
  return s.openPrs.flatMap((p) => [
    ...(isRed(p.ci) ? [{ problem: `PR #${p.number} has red CI: ${p.title}`, suggest: `gh pr checks ${p.number}` }] : []),
    ...(p.mergeable === "CONFLICTING"
      ? [{ problem: `PR #${p.number} conflicts with ${p.base}: ${p.title}`, suggest: `git fetch origin && git merge origin/${p.base}   # on ${p.branch}` }]
      : []),
  ]);
}

function mergedBranches(s: Snapshot): Finding[] {
  return s.branches.filter((b) => b.local && !s.openPrs.some((p) => p.branch === b.name)).flatMap((b) => {
    const prs = s.mergedPrs.filter((p) => p.branch === b.name);
    const pr = prs.find((p) => p.headOid === b.oid) ?? prs[0];
    if (!pr) return [];
    const at = s.worktrees.findIndex((w) => w.branch === b.name);
    const path = s.worktrees[at]?.path;
    const where = path ? ` (worktree ${path})` : "";
    if (pr.headOid !== b.oid) {
      return [{ problem: `branch ${b.name}${where} differs from what PR #${pr.number} merged; check before deleting`, suggest: `git log ${pr.headOid}..${b.name}` }];
    }
    const quoted = path && `'${path.replaceAll("'", `'\\''`)}'`;
    const free = !quoted ? "" : at === 0 ? `git -C ${quoted} switch main && ` : `git worktree remove ${quoted} && `;
    return [{ problem: `branch ${b.name}${where} is already merged in PR #${pr.number}`, suggest: `${free}git branch -D ${b.name}` }];
  });
}

function staleState(s: Snapshot): Finding[] {
  const newest = s.mergedPrs.filter((p) => p.base === "main").sort((a, b) => Date.parse(b.mergedAt) - Date.parse(a.mergedAt))[0];
  if (!newest || Date.parse(s.stateUpdatedAt ?? "1970-01-01") >= Date.parse(newest.mergedAt)) return [];
  return [{ problem: `.planning/STATE.md is older than merged PR #${newest.number}`, suggest: `gh pr view ${newest.number}   # then update .planning/STATE.md` }];
}
