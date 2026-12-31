import { describe, expect, it } from "vitest";
import {
  chunk,
  type DeployKey,
  findIssue,
  integrationKey,
  type Webhook,
} from "./integrations";

const now = Date.parse("2026-12-31T00:00:00Z");

const hook: Webhook = {
  kind: "webhook",
  id: 1,
  repo: "me/app",
  target: "ci.example.com",
  active: true,
  events: ["push"],
  lastStatus: 200,
  createdAt: "2020-01-01T00:00:00Z",
};

const key: DeployKey = {
  kind: "deployKey",
  id: 1,
  repo: "me/app",
  title: "server",
  readOnly: true,
  createdAt: "2020-01-01T00:00:00Z",
  lastUsedAt: "2026-12-01T00:00:00Z",
};

describe("findIssue", () => {
  it("flags inactive and failing webhooks", () => {
    expect(findIssue(hook, now)).toBeNull();
    expect(findIssue({ ...hook, lastStatus: null }, now)).toBeNull();
    expect(findIssue({ ...hook, lastStatus: 404 }, now)).toBe("failing");
    expect(findIssue({ ...hook, active: false }, now)).toBe("inactive");
  });

  it("flags keys unused for a year, but not fresh unused ones", () => {
    expect(findIssue(key, now)).toBeNull();
    expect(findIssue({ ...key, lastUsedAt: "2024-01-01T00:00:00Z" }, now)).toBe(
      "unused",
    );
    expect(findIssue({ ...key, lastUsedAt: null }, now)).toBe("unused");
    expect(
      findIssue(
        { ...key, lastUsedAt: null, createdAt: "2026-12-20T00:00:00Z" },
        now,
      ),
    ).toBeNull();
  });
});

describe("integrationKey", () => {
  it("keeps a webhook and a key with the same id apart", () => {
    expect(integrationKey(hook)).not.toBe(integrationKey(key));
  });
});

describe("chunk", () => {
  it("splits without losing items", () => {
    expect(chunk([1, 2, 3, 4, 5], 2)).toEqual([[1, 2], [3, 4], [5]]);
    expect(chunk([], 2)).toEqual([]);
  });
});
