"use server";

import { updateTag } from "next/cache";
import {
  BRANCH_CHUNK,
  type Branch,
  type BranchRef,
  branchKey,
} from "@/lib/branches";
import {
  deleteBranch,
  deleteRepo,
  deleteRepoIntegration,
  deleteStorageItem,
  GitHubError,
  getRepoSizeKb,
  getViewer,
  listBranches,
  listOrgApps,
  listRepoIntegrations,
  listStorage,
  setArchived,
} from "@/lib/github";
import {
  INTEGRATION_CHUNK,
  type Integration,
  type IntegrationRef,
  integrationKey,
  type OrgAppsResult,
} from "@/lib/integrations";
import { getGitHubToken } from "@/lib/session";
import { recordCleanup, STATS_TAG, statsEnabled } from "@/lib/stats";
import {
  STORAGE_CHUNK,
  type StorageItem,
  type StorageRef,
  storageKey,
} from "@/lib/storage";

export type RepoActionResult = {
  fullName: string;
  ok: boolean;
  error?: string;
};

const FULL_NAME = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

/** Runs `op` per repo; returns per-repo results and the sum of op's numbers. */
async function runForEach(
  fullNames: string[],
  op: (fullName: string) => Promise<number>,
): Promise<{ results: RepoActionResult[]; okCount: number; sum: number }> {
  const results: RepoActionResult[] = [];
  let okCount = 0;
  let sum = 0;
  // Sequential on purpose: GitHub's secondary rate limits punish bursts of writes.
  for (const fullName of fullNames) {
    if (!FULL_NAME.test(fullName)) {
      results.push({ fullName, ok: false, error: "Ungültiger Name" });
      continue;
    }
    try {
      sum += await op(fullName);
      okCount++;
      results.push({ fullName, ok: true });
    } catch (e) {
      results.push({ fullName, ok: false, error: describe(e) });
    }
  }
  return { results, okCount, sum };
}

async function requireToken(): Promise<string> {
  const token = await getGitHubToken();
  if (!token) throw new Error("Nicht angemeldet.");
  return token;
}

function describe(e: unknown): string {
  if (e instanceof GitHubError) {
    if (e.status === 403)
      return "Keine Berechtigung – du brauchst Admin-Rechte für dieses Repo.";
    if (e.status === 404) return "Repo nicht gefunden oder kein Zugriff.";
    return e.message;
  }
  return "Unbekannter Fehler";
}

/** Adds to the anonymous totals; stats problems never fail the action. */
async function record(
  token: string,
  counts: { deleted?: number; archived?: number; freedKb?: number },
) {
  if (!statsEnabled()) return;
  try {
    const { id } = await getViewer(token);
    if (await recordCleanup({ githubUserId: id, ...counts })) {
      updateTag(STATS_TAG);
    }
  } catch (e) {
    console.error("[stats] could not record cleanup", e);
  }
}

export async function deleteRepos(fullNames: string[]) {
  const token = await requireToken();
  const { results, okCount, sum } = await runForEach(
    fullNames,
    async (name) => {
      // Size is read server-side before deleting – never trusted from the client.
      const sizeKb = statsEnabled() ? await getRepoSizeKb(token, name) : 0;
      await deleteRepo(token, name);
      return sizeKb;
    },
  );
  await record(token, { deleted: okCount, freedKb: sum });
  return results;
}

export async function archiveRepos(fullNames: string[], archived: boolean) {
  const token = await requireToken();
  const { results, okCount } = await runForEach(fullNames, async (name) => {
    await setArchived(token, name, archived);
    return 0;
  });
  if (archived) await record(token, { archived: okCount });
  return results;
}

export type RepoIntegrationsResult = {
  items: Integration[];
  failedRepos: string[];
};

/** Webhooks and deploy keys for up to INTEGRATION_CHUNK repos. */
export async function loadRepoIntegrations(
  fullNames: string[],
): Promise<RepoIntegrationsResult> {
  const token = await requireToken();
  const names = fullNames
    .slice(0, INTEGRATION_CHUNK)
    .filter((n) => FULL_NAME.test(n));
  const settled = await Promise.allSettled(
    names.map((name) => listRepoIntegrations(token, name)),
  );
  const items: Integration[] = [];
  const failedRepos: string[] = [];
  settled.forEach((s, i) => {
    if (s.status === "fulfilled") items.push(...s.value);
    else failedRepos.push(names[i]);
  });
  return { items, failedRepos };
}

export async function loadOrgApps(): Promise<OrgAppsResult> {
  return listOrgApps(await requireToken());
}

export type IntegrationActionResult = {
  key: string;
  ok: boolean;
  error?: string;
};

export async function deleteIntegrations(
  refs: IntegrationRef[],
): Promise<IntegrationActionResult[]> {
  const token = await requireToken();
  const results: IntegrationActionResult[] = [];
  // Sequential for the same reason as in runForEach.
  for (const { kind, repo, id } of refs) {
    const key = integrationKey({ kind, repo, id });
    const valid =
      (kind === "webhook" || kind === "deployKey") &&
      FULL_NAME.test(repo) &&
      Number.isSafeInteger(id);
    if (!valid) {
      results.push({ key, ok: false, error: "Ungültiger Eintrag" });
      continue;
    }
    try {
      await deleteRepoIntegration(token, { kind, repo, id });
      results.push({ key, ok: true });
    } catch (e) {
      results.push({ key, ok: false, error: describeIntegration(e) });
    }
  }
  return results;
}

function describeIntegration(e: unknown): string {
  if (e instanceof GitHubError) {
    if (e.status === 403)
      return "Nicht erlaubt – du brauchst Admin-Rechte und das Repo darf nicht archiviert sein.";
    if (e.status === 404) return "Nicht gefunden – vielleicht schon gelöscht.";
  }
  return describe(e);
}

export async function loadBranches(
  repos: { fullName: string; defaultBranch: string }[],
): Promise<{ items: Branch[]; failedRepos: string[] }> {
  const token = await requireToken();
  return loadForEach(repos.slice(0, BRANCH_CHUNK), (r) =>
    listBranches(token, r.fullName, r.defaultBranch),
  );
}

export async function loadStorage(
  repos: { fullName: string }[],
): Promise<{ items: StorageItem[]; failedRepos: string[] }> {
  const token = await requireToken();
  return loadForEach(repos.slice(0, STORAGE_CHUNK), (r) =>
    listStorage(token, r.fullName),
  );
}

async function loadForEach<R extends { fullName: string }, T>(
  repos: R[],
  load: (repo: R) => Promise<T[]>,
): Promise<{ items: T[]; failedRepos: string[] }> {
  const valid = repos.filter((r) => FULL_NAME.test(r.fullName));
  const settled = await Promise.allSettled(valid.map(load));
  const items: T[] = [];
  const failedRepos: string[] = [];
  settled.forEach((s, i) => {
    if (s.status === "fulfilled") items.push(...s.value);
    else failedRepos.push(valid[i].fullName);
  });
  return { items, failedRepos };
}

export type ItemActionResult = {
  key: string;
  ok: boolean;
  error?: string;
  /** Further requests would fail too, so the client should stop. */
  abort?: boolean;
};

/** GitHub allows about 180 deletes per minute before it blocks the account. */
const MIN_DELETE_MS = 350;

async function deleteForEach<T extends { repo: string }>(
  items: T[],
  keyOf: (item: T) => string,
  isValid: (item: T) => boolean,
  op: (item: T) => Promise<void>,
): Promise<ItemActionResult[]> {
  const results: ItemActionResult[] = [];
  let blocked: string | null = null;
  for (const item of items) {
    const key = keyOf(item);
    if (blocked) {
      results.push({ key, ok: false, error: blocked, abort: true });
      continue;
    }
    if (!FULL_NAME.test(item.repo) || !isValid(item)) {
      results.push({ key, ok: false, error: "Ungültiger Eintrag" });
      continue;
    }
    const start = Date.now();
    try {
      await op(item);
      results.push({ key, ok: true });
    } catch (e) {
      blocked = blockedReason(e);
      results.push({
        key,
        ok: false,
        error: blocked ?? describeItem(e),
        abort: blocked !== null,
      });
    }
    const wait = MIN_DELETE_MS - (Date.now() - start);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
  }
  return results;
}

function blockedReason(e: unknown): string | null {
  if (!(e instanceof GitHubError)) return null;
  if (e.status === 401) return "Anmeldung abgelaufen. Melde dich neu an.";
  if (e.status === 429 || (e.status === 403 && /rate limit/i.test(e.message)))
    return "GitHub nimmt gerade keine weiteren Löschungen an. Versuch es in ein paar Minuten noch einmal.";
  return null;
}

function describeItem(e: unknown): string {
  if (e instanceof GitHubError) {
    if (e.status === 403) return "Keine Berechtigung in diesem Repo.";
    if (e.status === 404) return "Nicht gefunden – vielleicht schon gelöscht.";
    if (e.status === 422)
      return "GitHub lässt das nicht zu, vermutlich ist der Branch geschützt.";
  }
  return describe(e);
}

export async function deleteBranches(
  refs: BranchRef[],
): Promise<ItemActionResult[]> {
  const token = await requireToken();
  return deleteForEach(
    refs,
    branchKey,
    // Git forbids these names; in a URL they would point somewhere else.
    ({ name }) => name !== "" && !/(^|\/)\.{0,2}(\/|$)/.test(name),
    (ref) => deleteBranch(token, ref),
  );
}

export async function deleteStorage(
  refs: StorageRef[],
): Promise<ItemActionResult[]> {
  const token = await requireToken();
  return deleteForEach(
    refs,
    storageKey,
    ({ kind, id }) =>
      (kind === "artifact" || kind === "cache") && Number.isSafeInteger(id),
    (ref) => deleteStorageItem(token, ref),
  );
}
