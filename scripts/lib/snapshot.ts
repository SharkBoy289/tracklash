import { setTimeout as sleep } from "node:timers/promises";
import { gh, git, lines } from "./run.ts";
import { parseWorktrees, type Snapshot } from "./rules.ts";

const QUERY = `query($owner:String!,$name:String!){repository(owner:$owner,name:$name){
  issues(states:OPEN,first:100,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number title createdAt labels(first:20){nodes{name}} comments(last:1){nodes{createdAt}}}}
  open:pullRequests(states:OPEN,first:50){nodes{number title mergeable baseRefName headRefName updatedAt
    closingIssuesReferences(first:10){nodes{number}} commits(last:1){nodes{commit{committedDate statusCheckRollup{state}}}}}}
  merged:pullRequests(states:MERGED,first:100,orderBy:{field:UPDATED_AT,direction:DESC}){nodes{number baseRefName headRefName headRefOid mergedAt mergeCommit{committedDate}}}
  refs(refPrefix:"refs/heads/",first:100){nodes{name target{oid ... on Commit{committedDate}}}}
  main:object(expression:"main"){... on Commit{history(first:1,path:".planning/STATE.md"){nodes{committedDate}}}}
}}`;

interface List<T> { nodes: T[] }
interface Repo {
  issues: List<{ number: number; title: string; createdAt: string; labels: List<{ name: string }>; comments: List<{ createdAt: string }> }>;
  open: List<{
    number: number; title: string; mergeable: string; baseRefName: string; headRefName: string; updatedAt: string;
    closingIssuesReferences: List<{ number: number }>;
    commits: List<{ commit: { committedDate: string; statusCheckRollup: { state: string } | null } }>;
  }>;
  merged: List<{ number: number; baseRefName: string; headRefName: string; headRefOid: string; mergedAt: string; mergeCommit: { committedDate: string } | null }>;
  refs: List<{ name: string; target: { oid: string; committedDate: string } }>;
  main: { history: List<{ committedDate: string }> } | null;
}

const fetchRepo = () => (JSON.parse(gh("api", "graphql", "-F", "owner={owner}", "-F", "name={repo}", "-f", `query=${QUERY}`)) as { data: { repository: Repo } }).data.repository;

/** One GitHub request plus local git reads. Never fetches, so it changes nothing on disk. */
export async function snapshot(): Promise<Snapshot> {
  let repo = fetchRepo();
  if (repo.open.nodes.some((p) => p.mergeable === "UNKNOWN")) {
    // GitHub works out conflicts only once asked, so the first answer can be "don't know yet".
    await sleep(3000);
    repo = fetchRepo();
  }
  const local = lines(git("for-each-ref", "refs/heads", "--format=%(refname:lstrip=2) %(objectname) %(committerdate:iso-strict)")).map((line) => {
    const [name = "", oid = "", committedAt = ""] = line.split(" ");
    return { name, oid, committedAt, local: true };
  });
  return {
    issues: repo.issues.nodes.map((i) => ({
      number: i.number, title: i.title, createdAt: i.createdAt, labels: i.labels.nodes.map((l) => l.name), lastCommentAt: i.comments.nodes[0]?.createdAt ?? null,
    })),
    openPrs: repo.open.nodes.map((p) => {
      const commit = p.commits.nodes[0]?.commit;
      return {
        number: p.number, title: p.title, base: p.baseRefName, branch: p.headRefName, issues: p.closingIssuesReferences.nodes.map((i) => i.number),
        updatedAt: p.updatedAt, committedAt: commit?.committedDate ?? p.updatedAt, ci: commit?.statusCheckRollup?.state ?? "NONE", mergeable: p.mergeable,
      };
    }),
    // The merge commit's own date, so a PR that also updated STATE.md compares as equal.
    mergedPrs: repo.merged.nodes.map((p) => ({
      number: p.number, base: p.baseRefName, branch: p.headRefName, headOid: p.headRefOid, mergedAt: p.mergeCommit?.committedDate ?? p.mergedAt,
    })),
    branches: [...local, ...repo.refs.nodes.map((r) => ({ name: r.name, oid: r.target.oid, committedAt: r.target.committedDate, local: false }))],
    worktrees: parseWorktrees(git("worktree", "list", "--porcelain")),
    stateUpdatedAt: repo.main?.history.nodes[0]?.committedDate ?? null,
  };
}
