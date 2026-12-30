import { describe, expect, it } from "vitest";
import { branchFor, issueOf, parseWorktrees, prTitle, slugify, staleness, type Snapshot } from "../lib/rules.ts";

const now = Date.parse("2026-12-23T12:00:00Z");
const hoursAgo = (h: number) => new Date(now - h * 3_600_000).toISOString();
const empty: Snapshot = { issues: [], openPrs: [], mergedPrs: [], branches: [], worktrees: [], stateUpdatedAt: hoursAgo(0) };
const check = (part: Partial<Snapshot>) => staleness({ ...empty, ...part }, now);

const issue = { number: 7, title: "x", labels: ["status:in-progress"], createdAt: hoursAgo(100), lastCommentAt: null };
const pr = { number: 9, title: "x", base: "main", branch: "feat/7-x", issues: [], updatedAt: hoursAgo(50), committedAt: hoursAgo(50), ci: "SUCCESS", mergeable: "MERGEABLE" };
const merged = { number: 9, base: "main", branch: "feat/7-x", headOid: "aaa", mergedAt: hoursAgo(5) };
const branch = { name: "feat/7-x", oid: "aaa", committedAt: hoursAgo(50), local: true };

describe("branch naming", () => {
  it("drops the area tag and maps the type label", () => {
    expect(branchFor(12, "[server] Room codes: 4 letters!", ["type:feature"])).toBe("feat/12-room-codes-4-letters");
    expect(branchFor(3, "[x] Crash", ["type:bug"])).toBe("fix/3-crash");
  });
  it("defaults to chore and survives a title with no usable letters", () => {
    expect(branchFor(3, "[x] 🎵", [])).toBe("chore/3-work");
  });
  it("cuts long slugs at a word and strips accents", () => {
    expect(slugify("Beyoncé plays a very long song title on the speakers")).toBe("beyonce-plays-a-very-long-song-title-on");
  });
  it("reads the issue back, and only from a branch that follows the convention", () => {
    expect(issueOf("feat/12-room-codes")).toBe(12);
    expect(issueOf("main")).toBeNull();
    expect(issueOf("worktree-agent-a7195")).toBeNull();
  });
});

describe("prTitle", () => {
  it("takes the first line of a conventional commit", () => {
    expect(prTitle("feat(server)!: codes (#12)\n\nbody")).toBe("feat(server)!: codes (#12)");
    expect(prTitle("added stuff")).toBeNull();
  });
});

describe("in-progress issues", () => {
  it("flags one with no activity for 24 hours", () => {
    expect(check({ issues: [issue] })).toHaveLength(1);
    expect(check({ issues: [{ ...issue, labels: ["status:ready"] }] })).toEqual([]);
  });
  it.each<[string, Partial<Snapshot>]>([
    ["comment", { issues: [{ ...issue, lastCommentAt: hoursAgo(23) }] }],
    ["commit", { issues: [issue], branches: [{ ...branch, committedAt: hoursAgo(1) }] }],
    ["PR by branch", { issues: [issue], openPrs: [{ ...pr, updatedAt: hoursAgo(1) }] }],
    ["PR by closing link", { issues: [issue], openPrs: [{ ...pr, branch: "other", issues: [7], updatedAt: hoursAgo(1) }] }],
    ["new issue", { issues: [{ ...issue, createdAt: hoursAgo(2) }] }],
  ])("accepts a recent %s", (_name, part) => expect(check(part)).toEqual([]));
  it("ignores activity that belongs to another issue", () => {
    expect(check({ issues: [issue], branches: [{ ...branch, name: "feat/70-x", committedAt: hoursAgo(1) }] })).toHaveLength(1);
  });
});

describe("open PRs", () => {
  it("flags red CI and conflicts, not pending CI", () => {
    expect(check({ openPrs: [{ ...pr, ci: "FAILURE", mergeable: "CONFLICTING" }] })).toHaveLength(2);
    expect(check({ openPrs: [{ ...pr, ci: "PENDING", mergeable: "UNKNOWN" }] })).toEqual([]);
  });
});

describe("merged branches", () => {
  const found = (part: Partial<Snapshot>) => check({ mergedPrs: [merged], ...part });
  it("suggests deleting a local branch that is exactly what was merged", () => {
    expect(found({ branches: [branch] })[0]?.suggest).toBe("git branch -D feat/7-x");
  });
  it("never suggests deleting commits that were not in the PR", () => {
    expect(found({ branches: [{ ...branch, oid: "bbb" }] })[0]?.suggest).toBe("git log aaa..feat/7-x");
  });
  it("removes the worktree first", () => {
    const worktrees = [{ path: "/repo", branch: "main" }, { path: "/w t", branch: "feat/7-x" }];
    expect(found({ branches: [branch], worktrees })[0]?.suggest).toBe("git worktree remove '/w t' && git branch -D feat/7-x");
  });
  it("switches the main checkout away instead of removing it", () => {
    expect(found({ branches: [branch], worktrees: [{ path: "/repo", branch: "feat/7-x" }] })[0]?.suggest)
      .toBe("git -C '/repo' switch main && git branch -D feat/7-x");
  });
  it("ignores remote-only branches and names reused by an open PR", () => {
    expect(found({ branches: [{ ...branch, local: false }] })).toEqual([]);
    expect(found({ branches: [branch], openPrs: [pr] })).toEqual([]);
  });
});

describe("STATE.md", () => {
  it("is stale only when older than the newest merge into main", () => {
    expect(check({ mergedPrs: [merged], stateUpdatedAt: hoursAgo(6) })).toHaveLength(1);
    expect(check({ mergedPrs: [merged], stateUpdatedAt: merged.mergedAt })).toEqual([]);
    expect(check({ mergedPrs: [{ ...merged, base: "feat/1-x" }], stateUpdatedAt: hoursAgo(6) })).toEqual([]);
  });
});

it("parses worktrees, including detached ones and paths with spaces", () => {
  expect(parseWorktrees("worktree /a b\nHEAD 1\nbranch refs/heads/feat/7-x\nlocked\n\nworktree /c\nHEAD 2\ndetached\n"))
    .toEqual([{ path: "/a b", branch: "feat/7-x" }, { path: "/c", branch: null }]);
});
