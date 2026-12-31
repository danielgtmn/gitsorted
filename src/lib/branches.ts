export type Branch = {
  repo: string;
  name: string;
  /** Commit the branch pointed to when loaded; checked again before deleting. */
  sha: string;
  committedAt: string | null;
  /** Everything on it is in the default branch or came in via a merged PR. */
  merged: boolean;
  /** Commits missing from the default branch, null if unknown. */
  ownCommits: number | null;
};

export type BranchRef = Pick<Branch, "repo" | "name" | "sha">;

/** Repos per request when loading branches. */
export const BRANCH_CHUNK = 10;
export const BRANCH_STALE_AFTER_DAYS = 180;
const DAY = 86_400_000;

/** Names that usually stay around on purpose, however old or merged. */
const LONG_LIVED =
  /^(main|master|trunk|dev|devel|develop|development|next|canary|beta|alpha|stable|stage|staging|test|testing|qa|prod|production|live|gh-pages|pages|docs|website|v?\d+(\.(\d+|x))*|(release|releases|support|maintenance|env)[/-].+)$/i;

export function isLongLived(name: string): boolean {
  return LONG_LIVED.test(name);
}

export type BranchState = "merged" | "stale" | "longLived" | "active";

export function branchState(b: Branch, now = Date.now()): BranchState {
  if (isLongLived(b.name)) return "longLived";
  if (b.merged) return "merged";
  if (
    b.committedAt &&
    now - Date.parse(b.committedAt) > BRANCH_STALE_AFTER_DAYS * DAY
  )
    return "stale";
  return "active";
}

export function branchKey(b: Pick<Branch, "repo" | "name">): string {
  return `${b.repo}:${b.name}`;
}

/** Shape of one ref in the GraphQL answer (see `listBranches`). */
export type RefNode = {
  name: string;
  branchProtectionRule: { id: string } | null;
  target: { oid: string; committedDate?: string };
  /** Base is the branch, head the default branch. */
  compare: { behindBy: number } | null;
  associatedPullRequests: {
    nodes: { state: string; headRefOid: string; baseRefName: string }[];
  };
};

/**
 * Turns a ref into a deletable branch, or null if it must stay: the default
 * branch, protected ones, and any an open pull request still relies on.
 */
export function toBranch(
  repo: string,
  ref: RefNode,
  defaultBranch: string,
  usedByOpenPr: Set<string>,
): Branch | null {
  const prs = ref.associatedPullRequests.nodes;
  if (
    ref.name === defaultBranch ||
    ref.branchProtectionRule ||
    usedByOpenPr.has(ref.name) ||
    prs.some((p) => p.state === "OPEN")
  )
    return null;
  const ownCommits = ref.compare?.behindBy ?? null;
  // Squash merges leave "own" commits behind. The PR only counts if nothing
  // was pushed afterwards and it went into the default branch.
  const viaPr = prs.some(
    (p) =>
      p.state === "MERGED" &&
      p.headRefOid === ref.target.oid &&
      p.baseRefName === defaultBranch,
  );
  return {
    repo,
    name: ref.name,
    sha: ref.target.oid,
    committedAt: ref.target.committedDate ?? null,
    merged: ownCommits === 0 || viaPr,
    ownCommits,
  };
}
