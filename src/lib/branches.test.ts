import { describe, expect, it } from "vitest";
import {
  type Branch,
  branchState,
  keepGroup,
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
});

describe("keepGroup", () => {
  it("recognises names that usually stay", () => {
    const cases = {
      release: ["release/1.2", "release-2024", "releases/v3", "v2", "1.x"],
      main: ["master"],
      develop: ["develop", "Dev"],
      staging: ["staging", "beta"],
      production: ["production", "env/eu"],
      website: ["gh-pages"],
    };
    for (const [group, names] of Object.entries(cases))
      for (const n of names) expect(keepGroup(n), n).toBe(group);
  });

  it("leaves ordinary work branches alone", () => {
    for (const n of ["feat/release-notes", "test-login", "fix/v2", "released"])
      expect(keepGroup(n), n).toBeNull();
  });
});
