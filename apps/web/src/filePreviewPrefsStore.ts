import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import { resolveStorage } from "./lib/storage";

export interface FilePreviewThreadPrefs {
  readonly explorerOpen: boolean;
  readonly renderMarkdown: boolean;
  readonly splitMarkdown: boolean;
  readonly renderBrowserFile: boolean;
  readonly renderTable: boolean;
  readonly renderMermaid: boolean;
  readonly wordWrapOverride: boolean | null;
}

export const DEFAULT_FILE_PREVIEW_THREAD_PREFS: FilePreviewThreadPrefs = {
  explorerOpen: true,
  renderMarkdown: false,
  splitMarkdown: false,
  renderBrowserFile: true,
  renderTable: true,
  renderMermaid: true,
  wordWrapOverride: null,
};

const STORAGE_KEY = "t3code:file-preview-prefs:v1";
const MAX_PERSISTED_THREADS = 100;

function sanitizeThreadPrefs(value: unknown): FilePreviewThreadPrefs | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  return {
    explorerOpen:
      typeof record.explorerOpen === "boolean"
        ? record.explorerOpen
        : DEFAULT_FILE_PREVIEW_THREAD_PREFS.explorerOpen,
    renderMarkdown:
      typeof record.renderMarkdown === "boolean"
        ? record.renderMarkdown
        : DEFAULT_FILE_PREVIEW_THREAD_PREFS.renderMarkdown,
    splitMarkdown:
      typeof record.splitMarkdown === "boolean"
        ? record.splitMarkdown
        : DEFAULT_FILE_PREVIEW_THREAD_PREFS.splitMarkdown,
    renderBrowserFile:
      typeof record.renderBrowserFile === "boolean"
        ? record.renderBrowserFile
        : DEFAULT_FILE_PREVIEW_THREAD_PREFS.renderBrowserFile,
    renderTable:
      typeof record.renderTable === "boolean"
        ? record.renderTable
        : DEFAULT_FILE_PREVIEW_THREAD_PREFS.renderTable,
    renderMermaid:
      typeof record.renderMermaid === "boolean"
        ? record.renderMermaid
        : DEFAULT_FILE_PREVIEW_THREAD_PREFS.renderMermaid,
    wordWrapOverride:
      typeof record.wordWrapOverride === "boolean" || record.wordWrapOverride === null
        ? record.wordWrapOverride
        : DEFAULT_FILE_PREVIEW_THREAD_PREFS.wordWrapOverride,
  };
}

function pruneAndOrder(
  entries: ReadonlyArray<readonly [string, FilePreviewThreadPrefs]>,
): Record<string, FilePreviewThreadPrefs> {
  const trimmed =
    entries.length > MAX_PERSISTED_THREADS
      ? entries.slice(entries.length - MAX_PERSISTED_THREADS)
      : entries;
  return Object.fromEntries(trimmed);
}

function sanitizeByThreadKey(raw: unknown): Record<string, FilePreviewThreadPrefs> {
  if (!raw || typeof raw !== "object") return {};
  const entries: Array<readonly [string, FilePreviewThreadPrefs]> = [];
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const sanitized = sanitizeThreadPrefs(value);
    if (sanitized !== null) {
      entries.push([key, sanitized]);
    }
  }
  return pruneAndOrder(entries);
}

interface FilePreviewPrefsStoreState {
  byThreadKey: Record<string, FilePreviewThreadPrefs>;
  patchThreadPrefs: (threadKey: string, patch: Partial<FilePreviewThreadPrefs>) => void;
  resetAll: () => void;
}

export function selectFilePreviewThreadPrefs(
  byThreadKey: Readonly<Record<string, FilePreviewThreadPrefs>>,
  threadKey: string,
): FilePreviewThreadPrefs {
  return byThreadKey[threadKey] ?? DEFAULT_FILE_PREVIEW_THREAD_PREFS;
}

export const useFilePreviewPrefsStore = create<FilePreviewPrefsStoreState>()(
  persist(
    (set) => ({
      byThreadKey: {},
      patchThreadPrefs: (threadKey, patch) => {
        set((state) => {
          const current = state.byThreadKey[threadKey] ?? DEFAULT_FILE_PREVIEW_THREAD_PREFS;
          const next: FilePreviewThreadPrefs = {
            explorerOpen: patch.explorerOpen ?? current.explorerOpen,
            renderMarkdown: patch.renderMarkdown ?? current.renderMarkdown,
            splitMarkdown: patch.splitMarkdown ?? current.splitMarkdown,
            renderBrowserFile: patch.renderBrowserFile ?? current.renderBrowserFile,
            renderTable: patch.renderTable ?? current.renderTable,
            renderMermaid: patch.renderMermaid ?? current.renderMermaid,
            wordWrapOverride:
              patch.wordWrapOverride !== undefined
                ? patch.wordWrapOverride
                : current.wordWrapOverride,
          };
          const remaining = Object.entries(state.byThreadKey).filter(([key]) => key !== threadKey);
          remaining.push([threadKey, next]);
          return {
            byThreadKey: pruneAndOrder(remaining),
          };
        });
      },
      resetAll: () => set({ byThreadKey: {} }),
    }),
    {
      name: STORAGE_KEY,
      version: 1,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: (state) => ({ byThreadKey: state.byThreadKey }),
      merge: (persisted, current) => {
        const persistedRecord =
          persisted && typeof persisted === "object"
            ? (persisted as { byThreadKey?: unknown })
            : null;
        return {
          ...current,
          byThreadKey: sanitizeByThreadKey(persistedRecord?.byThreadKey),
        };
      },
    },
  ),
);
