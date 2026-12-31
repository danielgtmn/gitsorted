import "server-only";
import type {
  DeployKey,
  Integration,
  OrgApp,
  OrgAppsResult,
  Webhook,
} from "./integrations";
import type { Repo } from "./repo";

const API = "https://api.github.com";

type GitHubRepo = {
  id: number;
  name: string;
  full_name: string;
  owner: { login: string; type: string };
  description: string | null;
  html_url: string;
  private: boolean;
  fork: boolean;
  archived: boolean;
  is_template?: boolean;
  language: string | null;
  stargazers_count: number;
  forks_count: number;
  size: number;
  default_branch: string;
  created_at: string;
  updated_at: string;
  pushed_at: string | null;
  permissions?: { admin?: boolean };
};

export class GitHubError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

async function gh(token: string, path: string, init?: RequestInit) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...init?.headers,
    },
    cache: "no-store",
  });
  if (!res.ok) {
    let message = res.statusText;
    try {
      const body = (await res.json()) as { message?: string };
      if (body.message) message = body.message;
    } catch {}
    throw new GitHubError(message, res.status);
  }
  return res;
}

export async function getViewer(
  token: string,
): Promise<{ id: number; login: string }> {
  const res = await gh(token, "/user");
  return (await res.json()) as { id: number; login: string };
}

/** All repos the user owns or administers via an organisation. */
export async function listRepos(token: string): Promise<Repo[]> {
  const { login } = await getViewer(token);
  const repos: Repo[] = [];
  for (let page = 1; page <= 50; page++) {
    const res = await gh(
      token,
      `/user/repos?affiliation=owner,organization_member&per_page=100&page=${page}&sort=pushed`,
    );
    const batch = (await res.json()) as GitHubRepo[];
    for (const r of batch) repos.push(toRepo(r, login));
    if (batch.length < 100) break;
  }
  return repos;
}

function toRepo(r: GitHubRepo, login: string): Repo {
  return {
    id: r.id,
    name: r.name,
    fullName: r.full_name,
    owner: r.owner.login,
    description: r.description,
    url: r.html_url,
    private: r.private,
    fork: r.fork,
    archived: r.archived,
    isTemplate: r.is_template ?? false,
    language: r.language,
    stars: r.stargazers_count,
    forks: r.forks_count,
    sizeKb: r.size,
    defaultBranch: r.default_branch,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    pushedAt: r.pushed_at,
    isOrg: r.owner.login.toLowerCase() !== login.toLowerCase(),
    canAdmin: r.permissions?.admin ?? false,
  };
}

/** Size in KB as reported by GitHub (0 if it can't be read). */
export async function getRepoSizeKb(
  token: string,
  fullName: string,
): Promise<number> {
  try {
    const res = await gh(token, `/repos/${fullName}`);
    const repo = (await res.json()) as { size?: number };
    return repo.size ?? 0;
  } catch {
    return 0;
  }
}

export async function deleteRepo(token: string, fullName: string) {
  await gh(token, `/repos/${fullName}`, { method: "DELETE" });
}

export async function setArchived(
  token: string,
  fullName: string,
  archived: boolean,
) {
  await gh(token, `/repos/${fullName}`, {
    method: "PATCH",
    body: JSON.stringify({ archived }),
    headers: { "Content-Type": "application/json" },
  });
}

/** Follows `per_page=100` pagination until a page is not full. */
async function listAll<T>(
  token: string,
  path: string,
  pick: (body: unknown) => T[] = (body) => body as T[],
): Promise<T[]> {
  const all: T[] = [];
  for (let page = 1; page <= 50; page++) {
    const res = await gh(token, `${path}?per_page=100&page=${page}`);
    const batch = pick(await res.json());
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

type GitHubHook = {
  id: number;
  active: boolean;
  events: string[];
  config: { url?: string };
  created_at: string;
  last_response?: { code: number | null };
};

type GitHubDeployKey = {
  id: number;
  title: string;
  read_only: boolean;
  created_at: string;
  last_used?: string | null;
};

/** Webhooks and deploy keys of one repo (needs admin rights on it). */
export async function listRepoIntegrations(
  token: string,
  fullName: string,
): Promise<Integration[]> {
  const [hooks, keys] = await Promise.all([
    listAll<GitHubHook>(token, `/repos/${fullName}/hooks`),
    listAll<GitHubDeployKey>(token, `/repos/${fullName}/keys`),
  ]);
  return [
    ...hooks.map(
      (h): Webhook => ({
        kind: "webhook",
        id: h.id,
        repo: fullName,
        target: hostOf(h.config.url),
        active: h.active,
        events: h.events,
        lastStatus: h.last_response?.code ?? null,
        createdAt: h.created_at,
      }),
    ),
    ...keys.map(
      (k): DeployKey => ({
        kind: "deployKey",
        id: k.id,
        repo: fullName,
        title: k.title,
        readOnly: k.read_only,
        createdAt: k.created_at,
        lastUsedAt: k.last_used ?? null,
      }),
    ),
  ];
}

/** Only the host: webhook URLs often carry secrets in their path or query. */
function hostOf(url: string | undefined): string {
  try {
    return new URL(url ?? "").host || "Unbekanntes Ziel";
  } catch {
    return "Unbekanntes Ziel";
  }
}

export async function deleteRepoIntegration(
  token: string,
  { kind, repo, id }: Pick<Integration, "kind" | "repo" | "id">,
) {
  const segment = kind === "webhook" ? "hooks" : "keys";
  await gh(token, `/repos/${repo}/${segment}/${id}`, { method: "DELETE" });
}

type GitHubMembership = {
  state: string;
  role: string;
  organization: { login: string };
};

type GitHubInstallation = {
  id: number;
  app_slug: string;
  html_url: string;
  repository_selection: "all" | "selected";
  permissions: Record<string, string>;
  created_at: string;
  suspended_at: string | null;
};

/**
 * GitHub Apps installed in organisations the user owns. GitHub offers no way
 * to list personal installations with an OAuth App token, nor to uninstall an
 * app on the user's behalf – hence only a link to its settings page.
 */
export async function listOrgApps(token: string): Promise<OrgAppsResult> {
  const res = await gh(token, "/user");
  const scopes = (res.headers.get("x-oauth-scopes") ?? "")
    .split(",")
    .map((s) => s.trim());
  // Sessions from before `read:org` was requested keep their old scopes.
  if (!scopes.some((s) => s === "read:org" || s === "admin:org")) {
    return { needsSignIn: true, apps: [], failedOrgs: [] };
  }

  const memberships = await listAll<GitHubMembership>(
    token,
    "/user/memberships/orgs",
  );
  const owned = memberships
    .filter((m) => m.role === "admin" && m.state === "active")
    .map((m) => m.organization.login);

  const apps: OrgApp[] = [];
  const failedOrgs: string[] = [];
  await Promise.all(
    owned.map(async (org) => {
      try {
        const installations = await listAll<GitHubInstallation>(
          token,
          `/orgs/${org}/installations`,
          (body) =>
            (body as { installations: GitHubInstallation[] }).installations,
        );
        for (const i of installations) {
          apps.push({
            id: i.id,
            org,
            name: i.app_slug,
            url: i.html_url,
            allRepos: i.repository_selection === "all",
            canWrite: Object.values(i.permissions).some((p) => p !== "read"),
            suspended: i.suspended_at !== null,
            createdAt: i.created_at,
          });
        }
      } catch (e) {
        // An expired sign-in affects everything; a single org may just block us.
        if (e instanceof GitHubError && e.status === 401) throw e;
        failedOrgs.push(org);
      }
    }),
  );
  apps.sort(
    (a, b) => a.org.localeCompare(b.org) || a.name.localeCompare(b.name),
  );
  return { needsSignIn: false, apps, failedOrgs: failedOrgs.sort() };
}
