"use client";

import { useState } from "react";
import {
  deleteIntegrations,
  type IntegrationActionResult,
  loadOrgApps,
  loadRepoIntegrations,
} from "@/app/actions";
import { formatDate, formatRelative } from "@/lib/format";
import {
  chunk,
  findIssue,
  INTEGRATION_CHUNK,
  type Integration,
  type Issue,
  integrationKey,
  integrationName,
  type OrgAppsResult,
} from "@/lib/integrations";
import type { Repo } from "@/lib/repo";
import { SignInButton } from "./auth-buttons";
import { Badge } from "./badges";
import { ConfirmDialog } from "./confirm-dialog";

type Filter = "all" | "webhook" | "deployKey" | "issue";

const FILTERS: { key: Filter; label: string }[] = [
  { key: "all", label: "Alle" },
  { key: "webhook", label: "Webhooks" },
  { key: "deployKey", label: "Deploy Keys" },
  { key: "issue", label: "Vermutlich überflüssig" },
];

const ISSUES: Record<Issue, string> = {
  inactive: "Ausgeschaltet",
  failing: "Zustellung schlägt fehl",
  unused: "Seit über einem Jahr unbenutzt",
};

const GITHUB_PAGES = [
  {
    href: "https://github.com/settings/installations",
    title: "Apps in deinem persönlichen Konto",
    hint: "Installierte Apps ansehen, einschränken oder deinstallieren.",
  },
  {
    href: "https://github.com/settings/applications",
    title: "„Mit GitHub anmelden“",
    hint: "Dienste, denen du Zugriff auf dein Konto gegeben hast.",
  },
  {
    href: "https://github.com/settings/apps",
    title: "Von dir erstellte Apps",
    hint: "Eigene Apps bearbeiten oder löschen.",
  },
];

export function IntegrationsView({ repos }: { repos: Repo[] }) {
  const [status, setStatus] = useState<"idle" | "loading" | "done">("idle");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [items, setItems] = useState<Integration[]>([]);
  const [failedRepos, setFailedRepos] = useState<string[]>([]);
  const [orgApps, setOrgApps] = useState<OrgAppsResult | "error" | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [failures, setFailures] = useState<IntegrationActionResult[]>([]);
  const [deletedCount, setDeletedCount] = useState(0);

  const adminRepos = repos.filter((r) => r.canAdmin);
  // Repos deleted in another tab take their webhooks and keys with them.
  const repoNames = new Set(repos.map((r) => r.fullName));
  const current = items.filter((i) => repoNames.has(i.repo));
  const visible = current.filter((i) => {
    if (filter === "all") return true;
    if (filter === "issue") return findIssue(i) !== null;
    return i.kind === filter;
  });
  const selectedItems = current.filter((i) => selected.has(integrationKey(i)));
  const allSelected =
    visible.length > 0 && visible.every((i) => selected.has(integrationKey(i)));

  async function load() {
    const names = adminRepos.map((r) => r.fullName);
    setStatus("loading");
    setProgress({ done: 0, total: names.length });
    setItems([]);
    setFailedRepos([]);
    setOrgApps(null);
    setSelected(new Set());
    setFailures([]);
    setDeletedCount(0);
    try {
      setOrgApps(await loadOrgApps());
    } catch {
      setOrgApps("error");
    }
    for (const part of chunk(names, INTEGRATION_CHUNK)) {
      try {
        const res = await loadRepoIntegrations(part);
        setItems((prev) => [...prev, ...res.items]);
        setFailedRepos((prev) => [...prev, ...res.failedRepos]);
      } catch {
        setFailedRepos((prev) => [...prev, ...part]);
      }
      setProgress((p) => ({ ...p, done: p.done + part.length }));
    }
    setStatus("done");
  }

  function toggle(keys: string[], on: boolean) {
    setSelected((prev) => {
      const next = new Set(prev);
      for (const key of keys) {
        if (on) next.add(key);
        else next.delete(key);
      }
      return next;
    });
  }

  async function runDelete() {
    setDeleting(true);
    let results: IntegrationActionResult[];
    try {
      results = await deleteIntegrations(
        selectedItems.map(({ kind, id, repo }) => ({ kind, id, repo })),
      );
    } catch {
      results = selectedItems.map((i) => ({
        key: integrationKey(i),
        ok: false,
        error: "Aktion fehlgeschlagen – bist du noch angemeldet?",
      }));
    }
    const ok = new Set(results.filter((r) => r.ok).map((r) => r.key));
    setItems((prev) => prev.filter((i) => !ok.has(integrationKey(i))));
    toggle([...ok], false);
    setDeletedCount(ok.size);
    setFailures(results.filter((r) => !r.ok));
    setDeleting(false);
    setConfirming(false);
  }

  function labelOf(key: string): string {
    const item = items.find((i) => integrationKey(i) === key);
    return item ? `${item.repo} · ${integrationName(item)}` : key;
  }

  return (
    <div className="flex flex-col gap-10">
      <section>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">
              Webhooks &amp; Deploy Keys
            </h2>
            <p className="mt-0.5 max-w-2xl text-sm text-zinc-500">
              Webhooks melden Änderungen an andere Dienste, Deploy Keys geben
              Servern Zugriff auf ein einzelnes Repo. Wir prüfen alle Repos, in
              denen du Admin-Rechte hast.
            </p>
          </div>
          <button
            type="button"
            onClick={load}
            disabled={status === "loading" || deleting}
            className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-60 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            {status === "loading"
              ? `Prüfe Repos… ${progress.done} von ${progress.total}`
              : status === "done"
                ? "Neu laden"
                : "Integrationen laden"}
          </button>
        </div>

        <div className="mt-4 flex flex-col gap-3">
          {deletedCount > 0 && (
            <output className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
              {deletedCount} {deletedCount === 1 ? "Eintrag" : "Einträge"}{" "}
              gelöscht.
            </output>
          )}
          {failures.length > 0 && (
            <div
              role="alert"
              className="rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
            >
              <ul className="list-disc pl-5">
                {failures.map((f) => (
                  <li key={f.key}>
                    <span className="font-mono">{labelOf(f.key)}</span>:{" "}
                    {f.error}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {failedRepos.length > 0 && (
            <details className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
              <summary>
                {failedRepos.length} Repo(s) konnten nicht geprüft werden.
              </summary>
              <p className="mt-2 font-mono text-xs">{failedRepos.join(", ")}</p>
            </details>
          )}

          {status !== "idle" && (
            <>
              <div className="flex flex-wrap gap-1.5">
                {FILTERS.map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    aria-pressed={filter === f.key}
                    onClick={() => setFilter(f.key)}
                    className={`rounded-full px-3 py-1 text-xs transition ${
                      filter === f.key
                        ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
                        : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              {visible.length === 0 ? (
                <p className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-700">
                  {status === "loading"
                    ? "Noch nichts gefunden…"
                    : "Nichts gefunden."}
                </p>
              ) : (
                <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
                  <table className="w-full text-sm">
                    <thead className="bg-zinc-50 text-left text-xs text-zinc-500 dark:bg-zinc-900/50">
                      <tr>
                        <th className="w-10 px-3 py-2">
                          <input
                            type="checkbox"
                            aria-label="Alle Einträge auswählen"
                            checked={allSelected}
                            onChange={(e) =>
                              toggle(
                                visible.map(integrationKey),
                                e.target.checked,
                              )
                            }
                          />
                        </th>
                        <th className="px-3 py-2 font-medium">Eintrag</th>
                        <th className="hidden px-3 py-2 font-medium md:table-cell">
                          Erstellt
                        </th>
                        <th className="hidden px-3 py-2 font-medium sm:table-cell">
                          Zuletzt benutzt
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                      {visible.map((i) => (
                        <IntegrationRow
                          key={integrationKey(i)}
                          item={i}
                          checked={selected.has(integrationKey(i))}
                          onToggle={(on) => toggle([integrationKey(i)], on)}
                        />
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}
        </div>
      </section>

      <section>
        <h2 className="text-base font-semibold">
          Apps in deinen Organisationen
        </h2>
        <p className="mt-0.5 max-w-2xl text-sm text-zinc-500">
          Apps aus Organisationen, die dir gehören. Deinstallieren geht nur
          direkt bei GitHub, der Link führt dich an die richtige Stelle.
        </p>
        <div className="mt-4">
          <OrgApps result={orgApps} loading={status === "loading"} />
        </div>
      </section>

      <section>
        <h2 className="text-base font-semibold">Weitere Zugriffe</h2>
        <p className="mt-0.5 text-sm text-zinc-500">
          Diese Listen zeigt GitHub nur auf den eigenen Seiten.
        </p>
        <ul className="mt-4 grid gap-3 text-sm sm:grid-cols-3">
          {GITHUB_PAGES.map((p) => (
            <li key={p.href}>
              <a
                href={p.href}
                target="_blank"
                rel="noreferrer"
                className="block h-full rounded-xl border border-zinc-200 p-4 transition hover:border-zinc-400 dark:border-zinc-800 dark:hover:border-zinc-600"
              >
                <strong className="block">{p.title} ↗</strong>
                <span className="text-zinc-500">{p.hint}</span>
              </a>
            </li>
          ))}
        </ul>
      </section>

      {selectedItems.length > 0 && (
        <div className="fixed inset-x-0 bottom-4 z-10 flex justify-center px-4">
          <div className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white/95 px-4 py-2.5 text-sm shadow-lg backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
            <span className="font-medium">
              {selectedItems.length} ausgewählt
            </span>
            <button
              type="button"
              onClick={() => setSelected(new Set())}
              className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            >
              Auswahl aufheben
            </button>
            <button
              type="button"
              disabled={status === "loading"}
              onClick={() => setConfirming(true)}
              className="rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-50"
            >
              Löschen
            </button>
          </div>
        </div>
      )}

      {confirming && (
        <ConfirmDialog
          kind="deleteIntegrations"
          items={selectedItems.map((i) => ({
            key: integrationKey(i),
            label: labelOf(integrationKey(i)),
          }))}
          running={deleting}
          onCancel={() => setConfirming(false)}
          onConfirm={runDelete}
        />
      )}
    </div>
  );
}

function IntegrationRow({
  item,
  checked,
  onToggle,
}: {
  item: Integration;
  checked: boolean;
  onToggle: (on: boolean) => void;
}) {
  const issue = findIssue(item);
  const name = integrationName(item);
  const settings = `https://github.com/${item.repo}/settings/${
    item.kind === "webhook" ? `hooks/${item.id}` : "keys"
  }`;
  return (
    <tr
      className={`align-top transition ${
        checked
          ? "bg-sky-50/60 dark:bg-sky-950/20"
          : "hover:bg-zinc-50 dark:hover:bg-zinc-900/40"
      }`}
    >
      <td className="px-3 py-3">
        <input
          type="checkbox"
          aria-label={`${name} in ${item.repo} auswählen`}
          checked={checked}
          onChange={(e) => onToggle(e.target.checked)}
        />
      </td>
      <td className="px-3 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <a
            href={settings}
            target="_blank"
            rel="noreferrer"
            className="break-all font-medium hover:underline"
          >
            {name}
          </a>
          <Badge tone={item.kind === "webhook" ? "sky" : "violet"}>
            {item.kind === "webhook" ? "Webhook" : "Deploy Key"}
          </Badge>
          {item.kind === "deployKey" && (
            <Badge>{item.readOnly ? "Nur lesen" : "Lesen & schreiben"}</Badge>
          )}
          {issue && <Badge tone="amber">{ISSUES[issue]}</Badge>}
        </div>
        <p className="mt-0.5 break-all text-xs text-zinc-500">{item.repo}</p>
      </td>
      <td className="hidden whitespace-nowrap px-3 py-3 tabular-nums md:table-cell">
        {formatDate(item.createdAt)}
      </td>
      <td className="hidden whitespace-nowrap px-3 py-3 sm:table-cell">
        {item.kind === "deployKey" ? formatRelative(item.lastUsedAt) : "–"}
      </td>
    </tr>
  );
}

function OrgApps({
  result,
  loading,
}: {
  result: OrgAppsResult | "error" | null;
  loading: boolean;
}) {
  if (result === null) {
    return (
      <p className="text-sm text-zinc-500">
        {loading
          ? "Lade Apps…"
          : "Erscheinen hier, sobald du die Integrationen lädst."}
      </p>
    );
  }
  if (result === "error") {
    return (
      <p role="alert" className="text-sm text-red-700 dark:text-red-400">
        Die Apps konnten nicht geladen werden. Versuch es gleich noch einmal.
      </p>
    );
  }
  if (result.needsSignIn) {
    return (
      <div className="flex flex-col items-start gap-3 rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
        <p>
          Dafür braucht gitsorted zusätzlich Leserechte für deine
          Organisationen. Melde dich einmal neu an, um sie zu erteilen.
        </p>
        <SignInButton />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3">
      {result.failedOrgs.length > 0 && (
        <p className="text-sm text-amber-700 dark:text-amber-400">
          Nicht einsehbar: {result.failedOrgs.join(", ")}. Vielleicht hat die
          Organisation den Zugriff für gitsorted noch nicht freigegeben.
        </p>
      )}
      {result.apps.length === 0 ? (
        <p className="text-sm text-zinc-500">Keine Apps gefunden.</p>
      ) : (
        <ul className="divide-y divide-zinc-100 rounded-xl border border-zinc-200 text-sm dark:divide-zinc-900 dark:border-zinc-800">
          {result.apps.map((a) => (
            <li
              key={a.id}
              className="flex flex-wrap items-center justify-between gap-3 px-3 py-3"
            >
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-medium">{a.name}</span>
                  <Badge tone="violet">{a.org}</Badge>
                  <Badge>
                    {a.allRepos ? "Alle Repos" : "Ausgewählte Repos"}
                  </Badge>
                  <Badge>
                    {a.canWrite ? "Lesen & schreiben" : "Nur lesen"}
                  </Badge>
                  {a.suspended && <Badge tone="amber">Pausiert</Badge>}
                </div>
                <p className="mt-0.5 text-xs text-zinc-500">
                  Installiert am {formatDate(a.createdAt)}
                </p>
              </div>
              <a
                href={a.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-lg border border-zinc-200 px-3 py-1.5 hover:bg-zinc-100 dark:border-zinc-800 dark:hover:bg-zinc-900"
              >
                Bei GitHub verwalten ↗
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
