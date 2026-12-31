import { describe, expect, it } from "vitest";
import { groupStorage, isOld, type StorageItem } from "./storage";

const item = (extra: Partial<StorageItem>): StorageItem => ({
  kind: "cache",
  repo: "me/app",
  id: 1,
  bytes: 10,
  date: "2026-12-01T00:00:00Z",
  ...extra,
});

describe("groupStorage", () => {
  it("groups per repo and kind, largest first", () => {
    const groups = groupStorage([
      item({ id: 1 }),
      item({ id: 2, bytes: 5, date: "2026-12-20T00:00:00Z" }),
      item({ id: 1, kind: "artifact", bytes: 100 }),
      item({ id: 3, repo: "me/other", bytes: 1 }),
    ]);
    expect(groups.map((g) => [g.key, g.items.length, g.bytes])).toEqual([
      ["artifact:me/app", 1, 100],
      ["cache:me/app", 2, 15],
      ["cache:me/other", 1, 1],
    ]);
    expect(groups[1].newest).toBe("2026-12-20T00:00:00Z");
  });
});

describe("isOld", () => {
  it("uses a 30 day limit", () => {
    const now = Date.parse("2026-12-31T12:00:00Z");
    expect(isOld(item({ date: "2026-12-02T00:00:00Z" }), now)).toBe(false);
    expect(isOld(item({ date: "2026-11-30T00:00:00Z" }), now)).toBe(true);
  });
});
