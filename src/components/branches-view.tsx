"use client";

import { useRef, useState } from "react";
import {
  deleteBranches,
  type ItemActionResult,
  loadBranches,
} from "@/app/actions";
import {
  BRANCH_CHUNK,
  BRANCH_STALE_AFTER_DAYS,
  type Branch,
  type BranchState,
  branchKey,
  branchState,
} from "@/lib/branches";
import { formatDate, formatRelative } from "@/lib/format";
import { chunk } from "@/lib/integrations";
import type { Repo } from "@/lib/repo";
import { Badge } from "./badges";
import { ConfirmDialog } from "./confirm-dialog";
import {
  EmptyResult,
  FailedRepos,
  FailureList,
  FilterChips,
  ScanHeader,
  SelectionBar,
  SuccessNote,
  useRepoScan,
  useSelection,
} from "./scan";

const STALE_MONTHS = Math.round(BRANCH_STALE_AFTER_DAYS / 30);

type Filter = "merged" | "stale" | "all";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "merged", label: "Bereits übernommen" },
  { key: "stale", label: `Seit über ${STALE_MONTHS} Monaten unbenutzt` },
  { key: "all", label: "Alle" },
];

const HINTS: Record<Filter, string> = {
  merged:
    "Alle Änderungen stecken schon im Hauptbranch. Beim Löschen geht nichts verloren.",
  stale:
    "Enthalten Änderungen, die nicht im Hauptbranch sind. Sie gehen beim Löschen verloren.",
  all: "Prüfe vor dem Löschen, ob ein Branch noch gebraucht wird, zum Beispiel für eine Website.",
};

const STATES: Record<
  BranchState,
  { label: string; tone?: "amber" | "sky" } | null
> = {
  merged: { label: "Übernommen", tone: "sky" },
  stale: { label: "Lange unbenutzt", tone: "amber" },
  longLived: { label: "Vermutlich dauerhaft gebraucht" },
  active: null,
};

/** Branches per delete request, keeps each request short. */
const DELETE_CHUNK = 10;

export function BranchesView({ repos }: { repos: Repo[] }) {
  const { status, progress, items, setItems, failedRepos, scan } = useRepoScan(
    loadBranches,
    BRANCH_CHUNK,
  );
  const { selected, toggle, clear } = useSelection();
  const [filter, setFilter] = useState<Filter>("merged");
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [failures, setFailures] = useState<ItemActionResult[]>([]);
  const [deletedCount, setDeletedCount] = useState(0);
  const stop = useRef(false);

  const byName = new Map(repos.map((r) => [r.fullName, r]));
  const current = items.filter((b) => {
    const repo = byName.get(b.repo);
    return repo && !repo.archived;
  });
  const visible = current
    .filter((b) => filter === "all" || branchState(b) === filter)
    .sort(
      (a, b) =>
        Date.parse(a.committedAt ?? "1970") -
        Date.parse(b.committedAt ?? "1970"),
    );
  const chosen = current.filter((b) => selected.has(branchKey(b)));
  const allSelected =
    visible.length > 0 && visible.every((b) => selected.has(branchKey(b)));

  function load() {
    clear();
    setFailures([]);
    setDeletedCount(0);
    scan(
      repos
        .filter((r) => r.canPush && !r.archived)
        .map(({ fullName, defaultBranch }) => ({ fullName, defaultBranch })),
    );
  }

  async function run() {
    stop.current = false;
    setFailures([]);
    setDeletedCount(0);
    setDeleting(0);
    for (const part of chunk(chosen, DELETE_CHUNK)) {
      if (stop.current) break;
      let results: ItemActionResult[];
      try {
        results = await deleteBranches(
          part.map(({ repo, name, sha }) => ({ repo, name, sha })),
        );
      } catch {
        results = part.map((b) => ({
          key: branchKey(b),
          ok: false,
          error: "Aktion fehlgeschlagen – bist du noch angemeldet?",
        }));
        stop.current = true;
      }
      const ok = new Set(results.filter((r) => r.ok).map((r) => r.key));
      const failed = results.filter((r) => !r.ok);
      if (failed.some((f) => f.abort)) stop.current = true;
      setItems((prev) => prev.filter((b) => !ok.has(branchKey(b))));
      toggle([...ok], false);
      setDeletedCount((n) => n + ok.size);
      setFailures((prev) => [...prev, ...failed]);
      setDeleting((n) => (n ?? 0) + part.length);
    }
    setDeleting(null);
    setConfirming(false);
  }

  return (
    <section>
      <ScanHeader
        title="Alte Branches"
        hint="Zeigt Branches aus allen Repos, in denen du schreiben darfst. Hauptbranches, geschützte Branches und solche mit offenem Pull Request lassen wir weg."
        label="Branches laden"
        status={status}
        progress={progress}
        disabled={deleting !== null}
        onLoad={load}
      />
      <div className="mt-4 flex flex-col gap-3">
        {deletedCount > 0 && (
          <SuccessNote>{deletedCount} Branch(es) gelöscht.</SuccessNote>
        )}
        <FailureList
          failures={failures.map((f) => ({
            ...f,
            label: f.key.replace(":", " · "),
          }))}
        />
        <FailedRepos names={failedRepos} />
        {status !== "idle" && (
          <>
            <FilterChips
              options={FILTERS.map((f) => ({
                ...f,
                label: `${f.label} (${
                  f.key === "all"
                    ? current.length
                    : current.filter((b) => branchState(b) === f.key).length
                })`,
              }))}
              value={filter}
              onChange={(f) => {
                // Never delete something that is no longer on screen.
                clear();
                setFilter(f);
              }}
            />
            <p className="text-sm text-zinc-500">{HINTS[filter]}</p>
            {visible.length === 0 ? (
              <EmptyResult loading={status === "loading"} />
            ) : (
              <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-sm">
                  <thead className="bg-zinc-50 text-left text-xs text-zinc-500 dark:bg-zinc-900/50">
                    <tr>
                      <th className="w-10 px-3 py-2">
                        <input
                          type="checkbox"
                          aria-label="Alle Branches auswählen"
                          checked={allSelected}
                          onChange={(e) =>
                            toggle(visible.map(branchKey), e.target.checked)
                          }
                        />
                      </th>
                      <th className="px-3 py-2 font-medium">Branch</th>
                      <th className="px-3 py-2 font-medium">Letzte Änderung</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                    {visible.map((b) => (
                      <BranchRow
                        key={branchKey(b)}
                        branch={b}
                        checked={selected.has(branchKey(b))}
                        onToggle={(on) => toggle([branchKey(b)], on)}
                      />
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </div>

      {chosen.length > 0 && (
        <SelectionBar
          label={`${chosen.length} ausgewählt`}
          disabled={status === "loading"}
          onClear={clear}
          onDelete={() => setConfirming(true)}
        />
      )}
      {confirming && (
        <ConfirmDialog
          kind="deleteBranches"
          items={chosen.map((b) => ({
            key: branchKey(b),
            label: `${b.repo} · ${b.name}${b.merged ? "" : " (nicht übernommen)"}`,
          }))}
          running={deleting !== null}
          progress={deleting ? `${deleting} erledigt…` : undefined}
          onStop={() => {
            stop.current = true;
          }}
          onCancel={() => setConfirming(false)}
          onConfirm={run}
        />
      )}
    </section>
  );
}

function BranchRow({
  branch: b,
  checked,
  onToggle,
}: {
  branch: Branch;
  checked: boolean;
  onToggle: (on: boolean) => void;
}) {
  const state = STATES[branchState(b)];
  const path = b.name.split("/").map(encodeURIComponent).join("/");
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
          aria-label={`${b.name} in ${b.repo} auswählen`}
          checked={checked}
          onChange={(e) => onToggle(e.target.checked)}
        />
      </td>
      <td className="px-3 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <a
            href={`https://github.com/${b.repo}/tree/${path}`}
            target="_blank"
            rel="noreferrer"
            className="break-all font-medium hover:underline"
          >
            {b.name}
          </a>
          {state && <Badge tone={state.tone}>{state.label}</Badge>}
          {!b.merged && b.ownCommits !== null && (
            <Badge>
              {b.ownCommits === 1
                ? "1 eigener Commit"
                : `${b.ownCommits} eigene Commits`}
            </Badge>
          )}
        </div>
        <p className="mt-0.5 break-all text-xs text-zinc-500">{b.repo}</p>
      </td>
      <td
        className="whitespace-nowrap px-3 py-3"
        title={formatDate(b.committedAt)}
      >
        {b.committedAt ? formatRelative(b.committedAt) : "–"}
      </td>
    </tr>
  );
}
