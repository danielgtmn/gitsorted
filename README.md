# gitsorted

[![CI](https://github.com/danielgtmn/gitsorted/actions/workflows/ci.yml/badge.svg)](https://github.com/danielgtmn/gitsorted/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Clean up your GitHub account.** Sign in with GitHub, see all your personal and
organisation repositories with when they were created and last touched, find
duplicates and forgotten repos, and archive or delete them in bulk.

👉 Live at **[gitsorted.eu](https://gitsorted.eu)** (UI in German).

## Features

- **Overview** – every repo you own or administer: created, last activity, size,
  stars, visibility, fork/archived/template badges. Sort, search and filter;
  a "last active per year" chart doubles as a filter.
- **Duplicate detection** – groups repos whose names only differ by copy markers
  (`-old`, `-v2`, `copy`, `backup`…), generated IDs (`app-03912df4c6de`),
  timestamps, a single typo, or that share the same description.
- **Cleanup candidates** – empty repos, nearly empty repos (README only),
  repos uploaded once and never touched again, untouched forks, and repos
  inactive for more than two years.
- **Branches** – finds branches across all repos you can write to that are
  already merged (including squash merges) or untouched for six months, and
  deletes them in bulk. Default and protected branches and those used by open
  pull requests are never offered; a branch that changed since is not deleted.
  Typical long-lived names (`release/…`, `develop`, `staging`, `gh-pages`…) are
  hidden by default, with a checklist to include them per group.
- **Actions storage** – shows how much space artifacts and caches of GitHub
  Actions take per repo and clears them, optionally only what is older than
  30 days.
- **Integrations** – lists webhooks and deploy keys of every repo you
  administer, flags inactive, failing or long unused ones and deletes them in
  bulk. Also shows the GitHub Apps installed in organisations you own, with a
  link to uninstall them on GitHub (GitHub has no API for doing that on a
  user's behalf, nor for listing personal installations via an OAuth App).
- **Public stats** – the landing page shows anonymous totals: repos deleted,
  storage freed, repos archived and accounts cleaned up (optional, needs MongoDB).
- **Bulk actions** – archive, unarchive or delete many repos at once. Deleting
  requires typing a confirmation word; failures are reported per repo.

## Privacy

gitsorted runs in one of two modes:

|                    | Without database (default) | With stats                        |
| ------------------ | -------------------------- | --------------------------------- |
| Enabled by         | no Mongo connection string | connection string set (see below) |
| Stored server-side | **nothing**                | anonymous totals only (see below) |
| Landing page       | no stats                   | "cleaned up so far" totals        |

Everything else – sign-in, overview, duplicate detection, bulk actions – works
identically in both modes.

gitsorted has **no user database**. Your session and GitHub access token live
only in encrypted, HTTP-only cookies in your browser
([Better Auth](https://better-auth.com) stateless mode). Repository data is
fetched from the GitHub API on demand and never stored.

The only thing persisted (if a Mongo connection string is set) are **anonymous totals** for
the landing page: number of repos deleted and archived, and the summed size of
deleted repos. To count distinct accounts, an HMAC-SHA256 of the GitHub user id
(keyed with `BETTER_AUTH_SECRET`) is stored – no ids, names, repo names or
tokens. See [`src/lib/stats.ts`](src/lib/stats.ts).

The app requests the `repo` and `delete_repo` scopes – needed to list private
repositories, archive and delete them, and to manage their webhooks and deploy
keys – plus `read:org` to list the apps installed in your organisations. You can revoke access any time under
[GitHub → Settings → Applications](https://github.com/settings/applications).

## Self-hosting

1. Create a GitHub OAuth App at <https://github.com/settings/developers>:
   - Homepage URL: your URL, e.g. `https://gitsorted.example.com`
   - Callback URL: `https://gitsorted.example.com/api/auth/callback/github`
   - Leave **"Expire user access tokens" unchecked** (rotating refresh tokens
     cannot be written back to the cookie during page renders).
2. Set the environment variables (see [`.env.example`](.env.example)):

   | Variable                                                        | Description                                                                                                      |
   | --------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
   | `BETTER_AUTH_SECRET`                                            | random, ≥ 32 chars – `openssl rand -base64 32`                                                                   |
   | `BETTER_AUTH_URL`                                               | public base URL, e.g. `https://gitsorted.example.com`                                                            |
   | `GITHUB_CLIENT_ID`                                              | from the OAuth App                                                                                               |
   | `GITHUB_CLIENT_SECRET`                                          | from the OAuth App                                                                                               |
   | `MONGODB_URL_MONGODB_URI` / `MONGODB_URL`                       | _optional_ – enables anonymous landing-page stats; the first one wins, `MONGODB_URL` is the fallback             |
   | `LEGAL_NAME`, `LEGAL_ADDRESS`, `LEGAL_EMAIL`                    | _optional_ – enable `/impressum` and `/datenschutz` with your operator details (address lines separated by `\|`) |
   | `LEGAL_PHONE`, `LEGAL_NOTE`, `LEGAL_HOSTING`, `LEGAL_AUTHORITY` | _optional_ – phone, extra imprint line, hosting provider, data protection authority                              |

   > MongoDB 8.x refuses to start on Linux kernel 6.19+
   > ([SERVER-121912](https://jira.mongodb.org/browse/SERVER-121912)); use `mongo:7`
   > on such hosts.

3. Run the Docker image:

   ```bash
   docker build -t gitsorted .
   docker run -p 3000:3000 --env-file .env gitsorted
   ```

   The image is a standalone Next.js server on port 3000 and works as-is on
   Coolify, Dokku, Fly.io & co. Secrets are only needed at runtime.

## Development

Requires Node.js 24 and pnpm (`corepack enable`).

```bash
cp .env.example .env.local   # fill in values; callback http://localhost:3000/api/auth/callback/github
pnpm install                 # also installs git hooks
pnpm dev                     # http://localhost:3000
```

| Command          |                           |
| ---------------- | ------------------------- |
| `pnpm lint`      | Biome lint + format check |
| `pnpm typecheck` | route types + `tsc`       |
| `pnpm test`      | Vitest                    |
| `pnpm build`     | production build          |

### Project layout

```
src/app/            Next.js App Router – page, server actions, auth route
src/components/     UI (repo table, cleanup view, dialogs, chart)
src/lib/auth.ts     Better Auth config (stateless, GitHub provider)
src/lib/github.ts   GitHub REST client (server-only)
src/lib/branches.ts  which branches may be deleted, merged/stale detection (+ tests)
src/lib/storage.ts  grouping of GitHub Actions files (+ tests)
src/lib/integrations.ts  webhook, deploy key & app types, issue detection (+ tests)
src/lib/cleanup.ts  duplicate & cleanup-candidate detection (+ tests)
src/lib/stats.ts    anonymous totals in MongoDB (optional)
src/lib/legal.ts    operator details for imprint & privacy policy (from env)
src/lib/legal.ts    operator details for imprint & privacy policy (from env)
```

## Contributing

Contributions are welcome! Please read [CONTRIBUTING.md](CONTRIBUTING.md).
Commits follow [Conventional Commits](https://www.conventionalcommits.org),
enforced by lefthook + commitlint locally and in CI.

Found a security issue? See [SECURITY.md](SECURITY.md) – please don't open a
public issue.

## License

[MIT](LICENSE) © Daniel Gietmann
