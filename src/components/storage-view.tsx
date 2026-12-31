"use client";

import { useRef, useState } from "react";
import {
  deleteStorage,
  type ItemActionResult,
  loadStorage,
} from "@/app/actions";
import { formatBytes, formatDate, formatRelative } from "@/lib/format";
import { chunk } from "@/lib/integrations";
import type { Repo } from "@/lib/repo";
import {
  groupStorage,
  isOld,
  STORAGE_CHUNK,
  STORAGE_DELETE_CHUNK,
  STORAGE_OLD_AFTER_DAYS,
  type StorageGroup,
  type StorageKind,
  storageKey,
  sumBytes,
} from "@/lib/storage";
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

const KINDS: Record<StorageKind, string> = {
  artifact: "Build-Dateien",
  cache: "Zwischenspeicher",
};

type Filter = "old" | "all";
const FILTERS: { key: Filter; label: string }[] = [
  { key: "old", label: `Älter als ${STORAGE_OLD_AFTER_DAYS} Tage` },
  { key: "all", label: "Alle" },
];

export function StorageView({ repos }: { repos: Repo[] }) {
  const { status, progress, items, setItems, failedRepos, scan } = useRepoScan(
    loadStorage,
    STORAGE_CHUNK,
  );
  const { selected, toggle, clear } = useSelection();
  const [filter, setFilter] = useState<Filter>("all");
  const [confirming, setConfirming] = useState(false);
  const [deleting, setDeleting] = useState<number | null>(null);
  const [freed, setFreed] = useState({ count: 0, bytes: 0 });
  const [failures, setFailures] = useState<
    { key: string; label: string; error?: string }[]
  >([]);
  const stop = useRef(false);

  const active = new Set(
    repos.filter((r) => !r.archived).map((r) => r.fullName),
  );
  const current = items.filter((i) => active.has(i.repo));
  const groups = groupStorage(
    filter === "old" ? current.filter((i) => isOld(i)) : current,
  );
  const chosen = groups.filter((g) => selected.has(g.key));
  const files = chosen.flatMap((g) => g.items);
  const allSelected =
    groups.length > 0 && groups.every((g) => selected.has(g.key));

  function load() {
    clear();
    setFailures([]);
    setFreed({ count: 0, bytes: 0 });
    scan(
      repos
        .filter((r) => r.canPush && !r.archived)
        .map(({ fullName }) => ({ fullName })),
    );
  }

  async function run() {
    stop.current = false;
    setFailures([]);
    setFreed({ count: 0, bytes: 0 });
    setDeleting(0);
    for (const part of chunk(files, STORAGE_DELETE_CHUNK)) {
      if (stop.current) break;
      let results: ItemActionResult[];
      try {
        results = await deleteStorage(
          part.map(({ kind, repo, id }) => ({ kind, repo, id })),
        );
      } catch {
        results = part.map((i) => ({
          key: storageKey(i),
          ok: false,
          error: "Aktion fehlgeschlagen – bist du noch angemeldet?",
        }));
        stop.current = true;
      }
      const ok = new Set(results.filter((r) => r.ok).map((r) => r.key));
      const failed = results.filter((r) => !r.ok);
      if (failed.some((f) => f.abort)) stop.current = true;
      const gone = part.filter((i) => ok.has(storageKey(i)));
      setItems((prev) => prev.filter((i) => !ok.has(storageKey(i))));
      setFreed((f) => ({
        count: f.count + gone.length,
        bytes: f.bytes + sumBytes(gone),
      }));
      const reasons = new Map(failed.map((f) => [f.key, f.error]));
      setFailures((prev) => {
        // One line per repo and reason instead of one per file.
        const next = new Map(prev.map((f) => [f.key, f]));
        for (const i of part) {
          if (!reasons.has(storageKey(i))) continue;
          const error = reasons.get(storageKey(i));
          const key = `${i.kind}:${i.repo}:${error}`;
          next.set(key, { key, label: `${i.repo} · ${KINDS[i.kind]}`, error });
        }
        return [...next.values()];
      });
      setDeleting((n) => (n ?? 0) + part.length);
    }
    clear();
    setDeleting(null);
    setConfirming(false);
  }

  return (
    <section>
      <ScanHeader
        title="Speicher von GitHub Actions"
        hint="Automatische Abläufe hinterlassen Build-Dateien und Zwischenspeicher. Hier siehst du, welche Repos wie viel belegen, und kannst sie leeren."
        label="Speicher prüfen"
        status={status}
        progress={progress}
        disabled={deleting !== null}
        onLoad={load}
      />
      <div className="mt-4 flex flex-col gap-3">
        {freed.count > 0 && (
          <SuccessNote>
            {freed.count} Datei(en) gelöscht, {formatBytes(freed.bytes)} frei.
          </SuccessNote>
        )}
        <FailureList failures={failures} />
        <FailedRepos names={failedRepos} />
        {status !== "idle" && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <FilterChips
                options={FILTERS}
                value={filter}
                onChange={(f) => {
                  clear();
                  setFilter(f);
                }}
              />
              <p className="text-sm text-zinc-500">
                Zusammen{" "}
                <strong className="text-zinc-900 dark:text-zinc-100">
                  {formatBytes(sumBytes(groups))}
                </strong>
              </p>
            </div>
            {groups.length === 0 ? (
              <EmptyResult loading={status === "loading"} />
            ) : (
              <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-sm">
                  <thead className="bg-zinc-50 text-left text-xs text-zinc-500 dark:bg-zinc-900/50">
                    <tr>
                      <th className="w-10 px-3 py-2">
                        <input
                          type="checkbox"
                          aria-label="Alles auswählen"
                          checked={allSelected}
                          onChange={(e) =>
                            toggle(
                              groups.map((g) => g.key),
                              e.target.checked,
                            )
                          }
                        />
                      </th>
                      <th className="px-3 py-2 font-medium">Repository</th>
                      <th className="hidden px-3 py-2 text-right font-medium sm:table-cell">
                        Dateien
                      </th>
                      <th className="hidden px-3 py-2 font-medium sm:table-cell">
                        Neueste
                      </th>
                      <th className="px-3 py-2 text-right font-medium">
                        Größe
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-900">
                    {groups.map((g) => (
                      <StorageRow
                        key={g.key}
                        group={g}
                        checked={selected.has(g.key)}
                        onToggle={(on) => toggle([g.key], on)}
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
          label={`${files.length} Datei(en), ${formatBytes(sumBytes(files))}`}
          disabled={status === "loading"}
          onClear={clear}
          onDelete={() => setConfirming(true)}
        />
      )}
      {confirming && (
        <ConfirmDialog
          kind="deleteStorage"
          items={chosen.map((g) => ({
            key: g.key,
            label: `${g.repo} · ${KINDS[g.kind]}: ${g.items.length} (${formatBytes(g.bytes)})`,
          }))}
          count={files.length}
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

function StorageRow({
  group: g,
  checked,
  onToggle,
}: {
  group: StorageGroup;
  checked: boolean;
  onToggle: (on: boolean) => void;
}) {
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
          aria-label={`${KINDS[g.kind]} von ${g.repo} auswählen`}
          checked={checked}
          onChange={(e) => onToggle(e.target.checked)}
        />
      </td>
      <td className="px-3 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <a
            href={`https://github.com/${g.repo}/actions${g.kind === "cache" ? "/caches" : ""}`}
            target="_blank"
            rel="noreferrer"
            className="break-all font-medium hover:underline"
          >
            {g.repo}
          </a>
          <Badge tone={g.kind === "cache" ? "sky" : "violet"}>
            {KINDS[g.kind]}
          </Badge>
        </div>
      </td>
      <td className="hidden px-3 py-3 text-right tabular-nums sm:table-cell">
        {g.items.length}
      </td>
      <td
        className="hidden whitespace-nowrap px-3 py-3 sm:table-cell"
        title={formatDate(g.newest)}
      >
        {formatRelative(g.newest)}
      </td>
      <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums">
        {formatBytes(g.bytes)}
      </td>
    </tr>
  );
}
