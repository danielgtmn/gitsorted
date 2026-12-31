"use client";

import { useState } from "react";
import { chunk } from "@/lib/integrations";

export type ScanResult<T> = { items: T[]; failedRepos: string[] };

/** Loads something for many repos in chunks, keeping partial results. */
export function useRepoScan<T, R extends { fullName: string }>(
  loadChunk: (repos: R[]) => Promise<ScanResult<T>>,
  size: number,
) {
  const [status, setStatus] = useState<"idle" | "loading" | "done">("idle");
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [items, setItems] = useState<T[]>([]);
  const [failedRepos, setFailedRepos] = useState<string[]>([]);

  async function scan(repos: R[]) {
    setStatus("loading");
    setProgress({ done: 0, total: repos.length });
    setItems([]);
    setFailedRepos([]);
    for (const part of chunk(repos, size)) {
      try {
        const res = await loadChunk(part);
        setItems((prev) => [...prev, ...res.items]);
        setFailedRepos((prev) => [...prev, ...res.failedRepos]);
      } catch {
        setFailedRepos((prev) => [...prev, ...part.map((r) => r.fullName)]);
      }
      setProgress((p) => ({ ...p, done: p.done + part.length }));
    }
    setStatus("done");
  }

  return { status, progress, items, setItems, failedRepos, scan };
}

/** Set of selected keys with a bulk toggle. */
export function useSelection() {
  const [selected, setSelected] = useState<Set<string>>(new Set());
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
  return { selected, toggle, clear: () => setSelected(new Set()) };
}

export function ScanHeader({
  title,
  hint,
  label,
  status,
  progress,
  disabled,
  onLoad,
}: {
  title: string;
  hint: string;
  label: string;
  status: "idle" | "loading" | "done";
  progress: { done: number; total: number };
  disabled: boolean;
  onLoad: () => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="text-base font-semibold">{title}</h2>
        <p className="mt-0.5 max-w-2xl text-sm text-zinc-500">{hint}</p>
      </div>
      <button
        type="button"
        onClick={onLoad}
        disabled={status === "loading" || disabled}
        className="rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-700 disabled:opacity-60 dark:bg-white dark:text-zinc-900 dark:hover:bg-zinc-200"
      >
        {status === "loading"
          ? `Prüfe Repos… ${progress.done} von ${progress.total}`
          : status === "done"
            ? "Neu laden"
            : label}
      </button>
    </div>
  );
}

export function FilterChips<K extends string>({
  options,
  value,
  onChange,
}: {
  options: { key: K; label: string }[];
  value: K;
  onChange: (key: K) => void;
}) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          onClick={() => onChange(o.key)}
          className={`rounded-full px-3 py-1 text-xs transition ${
            value === o.key
              ? "bg-zinc-900 text-white dark:bg-white dark:text-zinc-900"
              : "bg-zinc-100 text-zinc-700 hover:bg-zinc-200 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800"
          }`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function FailedRepos({ names }: { names: string[] }) {
  if (names.length === 0) return null;
  return (
    <details className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
      <summary>{names.length} Repo(s) konnten nicht geprüft werden.</summary>
      <p className="mt-2 font-mono text-xs">{names.join(", ")}</p>
    </details>
  );
}

export function SuccessNote({ children }: { children: React.ReactNode }) {
  return (
    <output className="rounded-xl border border-emerald-300 bg-emerald-50 p-4 text-sm text-emerald-900 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-200">
      {children}
    </output>
  );
}

export function FailureList({
  failures,
}: {
  failures: { key: string; label: string; error?: string }[];
}) {
  if (failures.length === 0) return null;
  return (
    <div
      role="alert"
      className="max-h-64 overflow-auto rounded-xl border border-red-300 bg-red-50 p-4 text-sm text-red-900 dark:border-red-900 dark:bg-red-950/40 dark:text-red-200"
    >
      <ul className="list-disc pl-5">
        {failures.map((f) => (
          <li key={f.key}>
            <span className="font-mono">{f.label}</span>: {f.error}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function EmptyResult({ loading }: { loading: boolean }) {
  return (
    <p className="rounded-xl border border-dashed border-zinc-300 p-8 text-center text-sm text-zinc-500 dark:border-zinc-700">
      {loading ? "Noch nichts gefunden…" : "Nichts gefunden."}
    </p>
  );
}

export function SelectionBar({
  label,
  disabled,
  onClear,
  onDelete,
}: {
  label: string;
  disabled: boolean;
  onClear: () => void;
  onDelete: () => void;
}) {
  return (
    <div className="fixed inset-x-0 bottom-4 z-10 flex justify-center px-4">
      <div className="flex items-center gap-3 rounded-xl border border-zinc-200 bg-white/95 px-4 py-2.5 text-sm shadow-lg backdrop-blur dark:border-zinc-800 dark:bg-zinc-950/95">
        <span className="font-medium">{label}</span>
        <button
          type="button"
          onClick={onClear}
          className="text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
        >
          Auswahl aufheben
        </button>
        <button
          type="button"
          disabled={disabled}
          onClick={onDelete}
          className="rounded-lg bg-red-600 px-3 py-1.5 font-medium text-white hover:bg-red-700 disabled:opacity-50"
        >
          Löschen
        </button>
      </div>
    </div>
  );
}
