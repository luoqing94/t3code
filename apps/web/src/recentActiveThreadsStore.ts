import { resolveThreadActivityTimestamp } from "@t3tools/client-runtime/state/thread-sort";
import { create } from "zustand";

import type { SidebarThreadSummary } from "./types";

const STORAGE_KEY = "t3code.recentActiveThreads";
const MAX_MANUAL_ACTIVE_KEYS = 200;

export const DEFAULT_RECENT_ACTIVE_WINDOW_MINUTES = 30;
export const MIN_RECENT_ACTIVE_WINDOW_MINUTES = 1;
export const MAX_RECENT_ACTIVE_WINDOW_MINUTES = 1440;

export type ThreadRecentActivityReason = "manual" | "live" | "recent" | null;

type PersistedState = {
  readonly activeWindowMinutes: number;
  readonly filterActiveOnly: boolean;
  readonly manualActiveThreadKeys: readonly string[];
};

export function clampRecentActiveWindowMinutes(minutes: number): number {
  if (!Number.isFinite(minutes)) return DEFAULT_RECENT_ACTIVE_WINDOW_MINUTES;
  return Math.min(
    MAX_RECENT_ACTIVE_WINDOW_MINUTES,
    Math.max(MIN_RECENT_ACTIVE_WINDOW_MINUTES, Math.round(minutes)),
  );
}

function readStorage(): PersistedState {
  const fallback: PersistedState = {
    activeWindowMinutes: DEFAULT_RECENT_ACTIVE_WINDOW_MINUTES,
    filterActiveOnly: false,
    manualActiveThreadKeys: [],
  };
  if (typeof window === "undefined") return fallback;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return fallback;
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return fallback;
    const record = parsed as Record<string, unknown>;
    const activeWindowMinutes =
      typeof record.activeWindowMinutes === "number"
        ? clampRecentActiveWindowMinutes(record.activeWindowMinutes)
        : DEFAULT_RECENT_ACTIVE_WINDOW_MINUTES;
    const filterActiveOnly =
      typeof record.filterActiveOnly === "boolean" ? record.filterActiveOnly : false;
    const manualActiveThreadKeys = Array.isArray(record.manualActiveThreadKeys)
      ? Array.from(
          new Set(
            record.manualActiveThreadKeys.filter(
              (item): item is string => typeof item === "string" && item.length > 0,
            ),
          ),
        ).slice(0, MAX_MANUAL_ACTIVE_KEYS)
      : [];
    return { activeWindowMinutes, filterActiveOnly, manualActiveThreadKeys };
  } catch {
    return fallback;
  }
}

function writeStorage(state: PersistedState): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // Ignore storage quota or privacy-mode errors.
  }
}

const LIVE_RUNTIME_STATUSES = new Set([
  "preparing",
  "queued",
  "starting",
  "running",
  "waiting",
  "idle",
]);

function isThreadLiveStatus(thread: RecentActivityThreadInput): boolean {
  if (
    thread.hasPendingApprovals ||
    thread.pendingSubagentRequest === "approval" ||
    thread.hasPendingUserInput ||
    thread.pendingSubagentRequest === "user_input" ||
    (thread.pendingGuestMessageCount ?? 0) > 0 ||
    thread.remoteWorking === true
  ) {
    return true;
  }
  return thread.runtime !== null && LIVE_RUNTIME_STATUSES.has(thread.runtime.status);
}

export type RecentActivityThreadInput = Pick<
  SidebarThreadSummary,
  | "latestUserMessageAt"
  | "latestRun"
  | "updatedAt"
  | "hasPendingApprovals"
  | "hasPendingUserInput"
  | "pendingSubagentRequest"
  | "pendingGuestMessageCount"
  | "runtime"
  | "blockedOnThreadWait"
  | "connectionPhase"
  | "remoteWorking"
> & {
  readonly pendingBackgroundTasks?: SidebarThreadSummary["pendingBackgroundTasks"];
};

export function resolveThreadRecentActivityReason(
  thread: RecentActivityThreadInput,
  nowMs: number,
  options: {
    readonly activeWindowMinutes: number;
    readonly isManualActive: boolean;
  },
): ThreadRecentActivityReason {
  if (options.isManualActive) {
    return "manual";
  }
  if (isThreadLiveStatus(thread)) {
    return "live";
  }
  const timestamp = resolveThreadActivityTimestamp(thread);
  if (timestamp === null) {
    return null;
  }
  const activityMs = Date.parse(timestamp);
  if (!Number.isFinite(activityMs)) {
    return null;
  }
  const windowMs = clampRecentActiveWindowMinutes(options.activeWindowMinutes) * 60_000;
  return nowMs - activityMs <= windowMs ? "recent" : null;
}

export function isThreadRecentActive(
  thread: RecentActivityThreadInput,
  nowMs: number,
  options: {
    readonly activeWindowMinutes: number;
    readonly isManualActive: boolean;
  },
): boolean {
  return resolveThreadRecentActivityReason(thread, nowMs, options) !== null;
}

interface RecentActiveThreadsStore extends PersistedState {
  setActiveWindowMinutes: (minutes: number) => void;
  setFilterActiveOnly: (enabled: boolean) => void;
  toggleFilterActiveOnly: () => void;
  setManualActiveThread: (threadKey: string, active: boolean) => void;
  resetForTest: () => void;
}

const initialState = readStorage();

export const useRecentActiveThreadsStore = create<RecentActiveThreadsStore>((set, get) => ({
  ...initialState,
  setActiveWindowMinutes: (minutes) => {
    const activeWindowMinutes = clampRecentActiveWindowMinutes(minutes);
    const next: PersistedState = {
      activeWindowMinutes,
      filterActiveOnly: get().filterActiveOnly,
      manualActiveThreadKeys: get().manualActiveThreadKeys,
    };
    writeStorage(next);
    set({ activeWindowMinutes });
  },
  setFilterActiveOnly: (filterActiveOnly) => {
    const next: PersistedState = {
      activeWindowMinutes: get().activeWindowMinutes,
      filterActiveOnly,
      manualActiveThreadKeys: get().manualActiveThreadKeys,
    };
    writeStorage(next);
    set({ filterActiveOnly });
  },
  toggleFilterActiveOnly: () => {
    get().setFilterActiveOnly(!get().filterActiveOnly);
  },
  setManualActiveThread: (threadKey, active) => {
    const current = get().manualActiveThreadKeys;
    const exists = current.includes(threadKey);
    if (active === exists) return;
    const manualActiveThreadKeys = active
      ? [threadKey, ...current].slice(0, MAX_MANUAL_ACTIVE_KEYS)
      : current.filter((key) => key !== threadKey);
    const next: PersistedState = {
      activeWindowMinutes: get().activeWindowMinutes,
      filterActiveOnly: get().filterActiveOnly,
      manualActiveThreadKeys,
    };
    writeStorage(next);
    set({ manualActiveThreadKeys });
  },
  resetForTest: () => {
    const reset: PersistedState = {
      activeWindowMinutes: DEFAULT_RECENT_ACTIVE_WINDOW_MINUTES,
      filterActiveOnly: false,
      manualActiveThreadKeys: [],
    };
    writeStorage(reset);
    set(reset);
  },
}));
