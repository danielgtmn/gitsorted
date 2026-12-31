import { describe, expect, it } from "vitest";
import {
  type Branch,
  branchState,
  isLongLived,
  type RefNode,
  toBranch,
} from "./branches";

const now = Date.parse("2026-12-31T00:00:00Z");

function ref(extra: Partial<RefNode> = {}): RefNode {
  return {
    name: "feat/x",
    branchProtectionRule: null,
    target: { oid: "aaa", committedDate: "2026-12-01T00:00:00Z" },
    compare: { behindBy: 2 },
    associatedPullRequests: { nodes: [] },
    ...extra,
  };
}
const convert = (r: RefNode, used: string[] = []) =>
  toBranch("me/app", r, "main", new Set(used));
const pr = (state: string, headRefOid = "aaa", baseRefName = "main") => ({
  associatedPullRequests: { nodes: [{ state, headRefOid, baseRefName }] },
});

describe("toBranch", () => {
  it("never offers default, protected or open-PR branches", () => {
    expect(convert(ref({ name: "main" }))).toBeNull();
    expect(convert(ref({ branchProtectionRule: { id: "1" } }))).toBeNull();
    expect(convert(ref(), ["feat/x"])).toBeNull();
    expect(convert(ref(pr("OPEN")))).toBeNull();
  });

  it("recognises merged branches, including squash merges", () => {
    expect(convert(ref({ compare: { behindBy: 0 } }))?.merged).toBe(true);
    expect(convert(ref(pr("MERGED")))?.merged).toBe(true);
  });

  it("does not call a branch merged when work could be lost", () => {
    expect(convert(ref())?.merged).toBe(false);
    expect(convert(ref({ compare: null }))?.merged).toBe(false);
    // Pushed to after the merge, or merged into another branch.
    expect(convert(ref(pr("MERGED", "old")))?.merged).toBe(false);
    expect(convert(ref(pr("MERGED", "aaa", "develop")))?.merged).toBe(false);
  });
});

describe("branchState", () => {
  const branch: Branch = {
    repo: "me/app",
    name: "feat/x",
    sha: "aaa",
    committedAt: "2026-12-01T00:00:00Z",
    merged: false,
    ownCommits: 2,
  };
  it("tells merged, stale and active apart", () => {
    expect(branchState(branch, now)).toBe("active");
    expect(branchState({ ...branch, merged: true }, now)).toBe("merged");
    expect(
      branchState({ ...branch, committedAt: "2026-01-01T00:00:00Z" }, now),
    ).toBe("stale");
  });
  it("sets long-lived branches apart even when merged", () => {
    expect(branchState({ ...branch, name: "develop", merged: true }, now)).toBe(
      "longLived",
    );
    for (const n of ["gh-pages", "release/1.2", "v2", "1.x", "staging"])
      expect(isLongLived(n)).toBe(true);
    for (const n of ["feat/develop", "test-login", "fix/v2"])
      expect(isLongLived(n)).toBe(false);
  });
});
