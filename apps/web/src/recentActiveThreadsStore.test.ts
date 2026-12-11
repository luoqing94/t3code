import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  clampRecentActiveWindowMinutes,
  DEFAULT_RECENT_ACTIVE_WINDOW_MINUTES,
  isThreadRecentActive,
  MAX_RECENT_ACTIVE_WINDOW_MINUTES,
  MIN_RECENT_ACTIVE_WINDOW_MINUTES,
  resolveThreadRecentActivityReason,
  useRecentActiveThreadsStore,
  type RecentActivityThreadInput,
} from "./recentActiveThreadsStore";

function makeThread(overrides: Partial<RecentActivityThreadInput> = {}): RecentActivityThreadInput {
  return {
    latestUserMessageAt: "2026-12-11T04:00:00.000Z",
    latestRun: null,
    updatedAt: "2026-12-11T04:00:00.000Z",
    hasPendingApprovals: false,
    hasPendingUserInput: false,
    pendingSubagentRequest: null,
    pendingGuestMessageCount: 0,
    runtime: null,
    blockedOnThreadWait: false,
    connectionPhase: undefined,
    remoteWorking: false,
    ...overrides,
  };
}

describe("recentActiveThreadsStore", () => {
  beforeEach(() => {
    useRecentActiveThreadsStore.getState().resetForTest();
  });

  it("clamps active window minutes to valid bounds", () => {
    expect(clampRecentActiveWindowMinutes(0)).toBe(MIN_RECENT_ACTIVE_WINDOW_MINUTES);
    expect(clampRecentActiveWindowMinutes(-10)).toBe(MIN_RECENT_ACTIVE_WINDOW_MINUTES);
    expect(clampRecentActiveWindowMinutes(9999)).toBe(MAX_RECENT_ACTIVE_WINDOW_MINUTES);
    expect(clampRecentActiveWindowMinutes(Number.NaN)).toBe(DEFAULT_RECENT_ACTIVE_WINDOW_MINUTES);
    expect(clampRecentActiveWindowMinutes(25.6)).toBe(26);
  });

  it("marks recent threads within the active window as recent and older threads as null", () => {
    const nowMs = Date.parse("2026-12-11T04:25:00.000Z");
    const thread = makeThread({ latestUserMessageAt: "2026-12-11T04:00:00.000Z" });

    expect(
      resolveThreadRecentActivityReason(thread, nowMs, {
        activeWindowMinutes: 30,
        isManualActive: false,
      }),
    ).toBe("recent");

    expect(
      resolveThreadRecentActivityReason(thread, nowMs, {
        activeWindowMinutes: 20,
        isManualActive: false,
      }),
    ).toBeNull();
  });

  it("treats timestamps slightly ahead of the minute clock as recent", () => {
    const nowMs = Date.parse("2026-12-11T04:00:00.000Z");
    const thread = makeThread({ latestUserMessageAt: "2026-12-11T04:00:45.000Z" });

    expect(
      resolveThreadRecentActivityReason(thread, nowMs, {
        activeWindowMinutes: 30,
        isManualActive: false,
      }),
    ).toBe("recent");
  });

  it("prioritizes manual active and live statuses over elapsed time", () => {
    const nowMs = Date.parse("2026-12-11T10:00:00.000Z");
    const oldThread = makeThread({ latestUserMessageAt: "2026-12-11T01:00:00.000Z" });

    expect(
      resolveThreadRecentActivityReason(oldThread, nowMs, {
        activeWindowMinutes: 30,
        isManualActive: true,
      }),
    ).toBe("manual");

    expect(
      resolveThreadRecentActivityReason(
        makeThread({
          latestUserMessageAt: "2026-12-11T01:00:00.000Z",
          hasPendingApprovals: true,
        }),
        nowMs,
        { activeWindowMinutes: 30, isManualActive: false },
      ),
    ).toBe("live");

    expect(
      isThreadRecentActive(
        makeThread({
          latestUserMessageAt: "2026-12-11T01:00:00.000Z",
          runtime: {
            status: "running",
            activeRunId: null,
            providerInstanceId: "inst-1" as never,
            providerName: "claude",
            lastError: null,
            lastErrorClass: null,
            updatedAt: "2026-12-11T01:00:00.000Z",
          },
        }),
        nowMs,
        { activeWindowMinutes: 30, isManualActive: false },
      ),
    ).toBe(true);
  });

  it("updates store state for window, filter, and manual active keys", () => {
    const store = useRecentActiveThreadsStore.getState();
    store.setActiveWindowMinutes(45);
    store.setFilterActiveOnly(true);
    store.setManualActiveThread("env-1/thread-a", true);
    store.setManualActiveThread("env-1/thread-a", true);

    expect(useRecentActiveThreadsStore.getState().activeWindowMinutes).toBe(45);
    expect(useRecentActiveThreadsStore.getState().filterActiveOnly).toBe(true);
    expect(useRecentActiveThreadsStore.getState().manualActiveThreadKeys).toEqual([
      "env-1/thread-a",
    ]);

    store.setManualActiveThread("env-1/thread-a", false);
    expect(useRecentActiveThreadsStore.getState().manualActiveThreadKeys).toEqual([]);
  });
});
