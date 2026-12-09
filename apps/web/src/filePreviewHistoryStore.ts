import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";

const MAX_ENTRIES = 50;
const SAME_FILE_MERGE_LINE_DISTANCE = 5;

export interface FilePreviewHistoryEntry {
  readonly relativePath: string;
  readonly line: number | null;
}

interface ThreadFilePreviewHistory {
  entries: Array<FilePreviewHistoryEntry>;
  index: number;
}

const historyByThreadKey = new Map<string, ThreadFilePreviewHistory>();
let suppressRecordingDepth = 0;

function normalizeLine(line: number | null | undefined): number | null {
  if (typeof line !== "number" || !Number.isFinite(line)) return null;
  const rounded = Math.trunc(line);
  return rounded >= 1 ? rounded : null;
}

export function runWithoutRecordingFilePreviewHistory<T>(fn: () => T): T {
  suppressRecordingDepth += 1;
  try {
    return fn();
  } finally {
    suppressRecordingDepth = Math.max(0, suppressRecordingDepth - 1);
  }
}

export function recordFilePreviewLocation(
  ref: ScopedThreadRef,
  relativePath: string,
  line?: number | null,
): void {
  if (suppressRecordingDepth > 0 || !relativePath || relativePath === ".") return;
  const threadKey = scopedThreadKey(ref);
  const normalizedLine = normalizeLine(line);
  const existing = historyByThreadKey.get(threadKey);

  if (!existing) {
    historyByThreadKey.set(threadKey, {
      entries: [{ relativePath, line: normalizedLine }],
      index: 0,
    });
    return;
  }

  const current = existing.entries[existing.index];
  if (current && current.relativePath === relativePath) {
    if (current.line === normalizedLine) return;
    // Enrich an unlined entry in place so the first click in a newly opened file does not create a no-op back step.
    if (current.line === null && normalizedLine !== null) {
      existing.entries[existing.index] = { relativePath, line: normalizedLine };
      return;
    }
    // Keep same-file small line hops merged in place to avoid flooding the stack.
    if (
      current.line !== null &&
      normalizedLine !== null &&
      Math.abs(normalizedLine - current.line) <= SAME_FILE_MERGE_LINE_DISTANCE
    ) {
      existing.entries[existing.index] = { relativePath, line: normalizedLine };
      return;
    }
    // Re-opening the same file without a line when already on a lined entry does not add a redundant step.
    if (current.line !== null && normalizedLine === null) {
      return;
    }
  }

  const nextEntries = existing.entries.slice(0, existing.index + 1);
  nextEntries.push({ relativePath, line: normalizedLine });
  if (nextEntries.length > MAX_ENTRIES) {
    nextEntries.splice(0, nextEntries.length - MAX_ENTRIES);
  }
  existing.entries = nextEntries;
  existing.index = nextEntries.length - 1;
}

export function stepFilePreviewHistory(
  ref: ScopedThreadRef,
  direction: "back" | "forward",
): FilePreviewHistoryEntry | null {
  const existing = historyByThreadKey.get(scopedThreadKey(ref));
  if (!existing || existing.entries.length === 0) return null;
  const nextIndex = direction === "back" ? existing.index - 1 : existing.index + 1;
  if (nextIndex < 0 || nextIndex >= existing.entries.length) return null;
  existing.index = nextIndex;
  return existing.entries[nextIndex] ?? null;
}

export function clearFilePreviewHistory(ref?: ScopedThreadRef): void {
  if (ref) {
    historyByThreadKey.delete(scopedThreadKey(ref));
    return;
  }
  historyByThreadKey.clear();
}
