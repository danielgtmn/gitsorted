export type Webhook = {
  kind: "webhook";
  id: number;
  repo: string;
  /** Host the webhook sends to – never the full URL, it may contain secrets. */
  target: string;
  active: boolean;
  events: string[];
  /** HTTP status of the last delivery, null if unknown. */
  lastStatus: number | null;
  createdAt: string;
};

export type DeployKey = {
  kind: "deployKey";
  id: number;
  repo: string;
  title: string;
  readOnly: boolean;
  createdAt: string;
  lastUsedAt: string | null;
};

export type Integration = Webhook | DeployKey;
export type IntegrationRef = Pick<Integration, "kind" | "id" | "repo">;

export type OrgApp = {
  id: number;
  org: string;
  name: string;
  /** Settings page on GitHub where the app can be uninstalled. */
  url: string;
  allRepos: boolean;
  canWrite: boolean;
  suspended: boolean;
  createdAt: string;
};

export type OrgAppsResult = {
  /** The current sign-in lacks the permission to read organisations. */
  needsSignIn: boolean;
  apps: OrgApp[];
  failedOrgs: string[];
};

/** Repos per request when loading integrations. */
export const INTEGRATION_CHUNK = 20;

export const KEY_UNUSED_AFTER_DAYS = 365;
const DAY = 86_400_000;

/** Hook and key ids come from separate sequences, so the kind is part of it. */
export function integrationKey(i: IntegrationRef): string {
  return `${i.kind}:${i.repo}:${i.id}`;
}

export function integrationName(i: Integration): string {
  return i.kind === "webhook" ? i.target : i.title;
}

export type Issue = "inactive" | "failing" | "unused";

/** Why an integration is probably no longer needed, or null. */
export function findIssue(i: Integration, now = Date.now()): Issue | null {
  if (i.kind === "webhook") {
    if (!i.active) return "inactive";
    return i.lastStatus !== null && i.lastStatus >= 400 ? "failing" : null;
  }
  const lastSeen = Date.parse(i.lastUsedAt ?? i.createdAt);
  return now - lastSeen > KEY_UNUSED_AFTER_DAYS * DAY ? "unused" : null;
}

export function chunk<T>(items: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    out.push(items.slice(i, i + size));
  }
  return out;
}
