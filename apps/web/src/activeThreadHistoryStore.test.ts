import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  clearActiveThreadHistory,
  findPreviousActiveThread,
  recordActiveThread,
  resetActiveThreadHistoryCacheForTests,
} from "./activeThreadHistoryStore";

const env = (id: string) => id as EnvironmentId;
const thread = (id: string) => id as ThreadId;
const ref = (threadId: string, environmentId = "env-1") =>
  scopeThreadRef(env(environmentId), thread(threadId));

describe("activeThreadHistoryStore", () => {
  beforeEach(() => {
    clearActiveThreadHistory();
  });

  it("pings back and forth between two active threads", () => {
    const a = ref("thread-a");
    const c = ref("thread-c");

    recordActiveThread(a);
    recordActiveThread(c);

    // On C -> jumps to A
    expect(findPreviousActiveThread(c, () => true)).toEqual(a);
    // On A without interacting -> jumps back to C
    expect(findPreviousActiveThread(a, () => true)).toEqual(c);
    // Interact on A -> jumps back to C
    recordActiveThread(a);
    expect(findPreviousActiveThread(a, () => true)).toEqual(c);
  });

  it("skips visited threads that never had interaction (C1)", () => {
    const a = ref("thread-a");
    const b = ref("thread-b");
    const c = ref("thread-c");

    recordActiveThread(a);
    // User visits B without interacting (C1)
    expect(findPreviousActiveThread(b, () => true)).toEqual(a);

    // User then interacts on C (C2) -> previous active is still A, skipping B
    recordActiveThread(c);
    expect(findPreviousActiveThread(c, () => true)).toEqual(a);
  });

  it("skips and prunes deleted threads", () => {
    const a = ref("thread-a");
    const b = ref("thread-b");
    const c = ref("thread-c");

    recordActiveThread(a);
    recordActiveThread(b);
    recordActiveThread(c);

    // B was deleted -> should skip B and return A
    const existing = new Set(["thread-a", "thread-c"]);
    expect(findPreviousActiveThread(c, (item) => existing.has(item.threadId))).toEqual(a);
    // After pruning, even if B is added back to existing set, it was pruned from history
    expect(findPreviousActiveThread(c, () => true)).toEqual(a);
  });

  it("caps history at 30 entries", () => {
    for (let i = 1; i <= 35; i += 1) {
      recordActiveThread(ref(`thread-${i}`));
    }
    const latest = ref("thread-35");
    expect(findPreviousActiveThread(latest, () => true)).toEqual(ref("thread-34"));
    // Oldest entries (1..5) should have been evicted
    expect(
      findPreviousActiveThread(latest, (item) => item.threadId === thread("thread-1")),
    ).toBeNull();
  });

  it("returns the most recent active thread when currentRef is null", () => {
    const a = ref("thread-a");
    recordActiveThread(a);
    expect(findPreviousActiveThread(null, () => true)).toEqual(a);
  });

  it("rehydrates from sessionStorage when available", () => {
    const store = new Map<string, string>();
    const originalWindow = globalThis.window;
    Object.defineProperty(globalThis, "window", {
      configurable: true,
      value: {
        sessionStorage: {
          getItem: (key: string) => store.get(key) ?? null,
          setItem: (key: string, value: string) => {
            store.set(key, value);
          },
          removeItem: (key: string) => {
            store.delete(key);
          },
        },
      },
    });
    try {
      clearActiveThreadHistory();
      recordActiveThread(ref("thread-a"));
      recordActiveThread(ref("thread-b"));
      resetActiveThreadHistoryCacheForTests();
      expect(findPreviousActiveThread(ref("thread-b"), () => true)).toEqual(ref("thread-a"));
    } finally {
      Object.defineProperty(globalThis, "window", {
        configurable: true,
        value: originalWindow,
      });
    }
  });
});
