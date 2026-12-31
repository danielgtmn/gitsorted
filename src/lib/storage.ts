export type StorageKind = "artifact" | "cache";

/** A file GitHub keeps from automated runs. */
export type StorageItem = {
  kind: StorageKind;
  repo: string;
  id: number;
  bytes: number;
  /** Created (artifact) or last used (cache). */
  date: string;
};

export type StorageRef = Pick<StorageItem, "kind" | "repo" | "id">;

/** Repos per request when loading, files per request when deleting. */
export const STORAGE_CHUNK = 20;
export const STORAGE_DELETE_CHUNK = 20;
export const STORAGE_OLD_AFTER_DAYS = 30;
const DAY = 86_400_000;

export type StorageGroup = {
  key: string;
  repo: string;
  kind: StorageKind;
  items: StorageItem[];
  bytes: number;
  newest: string;
};

export function isOld(item: StorageItem, now = Date.now()): boolean {
  return now - Date.parse(item.date) > STORAGE_OLD_AFTER_DAYS * DAY;
}

/** One group per repo and kind, largest first. */
export function groupStorage(items: StorageItem[]): StorageGroup[] {
  const groups = new Map<string, StorageGroup>();
  for (const item of items) {
    const key = `${item.kind}:${item.repo}`;
    const g = groups.get(key);
    if (g) {
      g.items.push(item);
      g.bytes += item.bytes;
      if (Date.parse(item.date) > Date.parse(g.newest)) g.newest = item.date;
    } else {
      groups.set(key, {
        key,
        repo: item.repo,
        kind: item.kind,
        items: [item],
        bytes: item.bytes,
        newest: item.date,
      });
    }
  }
  return [...groups.values()].sort((a, b) => b.bytes - a.bytes);
}

export function sumBytes(items: { bytes: number }[]): number {
  return items.reduce((sum, i) => sum + i.bytes, 0);
}

/** Ids of the two kinds may overlap, so the kind is part of the key. */
export function storageKey(i: StorageRef): string {
  return `${i.kind}:${i.repo}:${i.id}`;
}
