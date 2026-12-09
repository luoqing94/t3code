import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ScopedThreadRef, ThreadId } from "@t3tools/contracts";

const STORAGE_KEY = "t3code.activeThreadHistory";
const MAX_ENTRIES = 30;

interface StoredActiveThreadEntry {
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId;
}

let loadedFromStorage = false;
let history: Array<ScopedThreadRef> = [];

function isValidStoredEntry(value: unknown): value is StoredActiveThreadEntry {
  return (
    typeof value === "object" &&
    value !== null &&
    typeof (value as { environmentId?: unknown }).environmentId === "string" &&
    typeof (value as { threadId?: unknown }).threadId === "string" &&
    (value as { environmentId: string }).environmentId.length > 0 &&
    (value as { threadId: string }).threadId.length > 0
  );
}

function readStorage(): Array<ScopedThreadRef> {
  try {
    if (typeof window === "undefined" || typeof window.sessionStorage === "undefined") {
      return [];
    }
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    const entries: Array<ScopedThreadRef> = [];
    for (const item of parsed) {
      if (!isValidStoredEntry(item)) continue;
      const ref = scopeThreadRef(item.environmentId, item.threadId);
      const key = scopedThreadKey(ref);
      if (seen.has(key)) continue;
      seen.add(key);
      entries.push(ref);
      if (entries.length >= MAX_ENTRIES) break;
    }
    return entries;
  } catch {
    return [];
  }
}

function writeStorage(entries: ReadonlyArray<ScopedThreadRef>): void {
  try {
    if (typeof window === "undefined" || typeof window.sessionStorage === "undefined") {
      return;
    }
    window.sessionStorage.setItem(
      STORAGE_KEY,
      JSON.stringify(
        entries.map((entry) => ({
          environmentId: entry.environmentId,
          threadId: entry.threadId,
        })),
      ),
    );
  } catch {
    // Ignore storage failures (e.g. private mode or unavailable sessionStorage).
  }
}

function ensureLoaded(): void {
  if (loadedFromStorage) return;
  loadedFromStorage = true;
  history = readStorage();
}

export function recordActiveThread(ref: ScopedThreadRef): void {
  ensureLoaded();
  const key = scopedThreadKey(ref);
  if (history[0] !== undefined && scopedThreadKey(history[0]) === key) {
    return;
  }
  const next = [ref, ...history.filter((entry) => scopedThreadKey(entry) !== key)].slice(
    0,
    MAX_ENTRIES,
  );
  history = next;
  writeStorage(next);
}

export function findPreviousActiveThread(
  currentRef: ScopedThreadRef | null,
  exists: (ref: ScopedThreadRef) => boolean,
): ScopedThreadRef | null {
  ensureLoaded();
  const currentKey = currentRef ? scopedThreadKey(currentRef) : null;
  let target: ScopedThreadRef | null = null;
  let pruned = false;
  const kept: Array<ScopedThreadRef> = [];

  for (const entry of history) {
    const key = scopedThreadKey(entry);
    if (!exists(entry)) {
      pruned = true;
      continue;
    }
    kept.push(entry);
    if (target === null && key !== currentKey) {
      target = entry;
    }
  }

  if (pruned) {
    history = kept;
    writeStorage(kept);
  }

  return target;
}

export function clearActiveThreadHistory(): void {
  loadedFromStorage = true;
  history = [];
  try {
    if (typeof window !== "undefined" && typeof window.sessionStorage !== "undefined") {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures.
  }
}

export function resetActiveThreadHistoryCacheForTests(): void {
  loadedFromStorage = false;
  history = [];
}
