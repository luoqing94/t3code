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

  it("skips current thread without popping and pops the first non-current thread", () => {
    const d = ref("thread-d");
    const a = ref("thread-a");
    const c = ref("thread-c");

    recordActiveThread(d);
    recordActiveThread(a);
    recordActiveThread(c);
    // Stack: [C, A, D]

    // On C -> skips C (keeps it), pops A -> stack becomes [C, D]
    expect(findPreviousActiveThread(c, () => true)).toEqual(a);
    // On A without interacting -> pops C -> stack becomes [D]
    expect(findPreviousActiveThread(a, () => true)).toEqual(c);
    // On C without interacting -> pops D -> stack becomes []
    expect(findPreviousActiveThread(c, () => true)).toEqual(d);
    // Stack is now empty
    expect(findPreviousActiveThread(d, () => true)).toBeNull();
  });

  it("preserves non-consecutive duplicates and suppresses consecutive top-of-stack duplicates", () => {
    const a = ref("thread-a");
    const c = ref("thread-c");

    recordActiveThread(a);
    recordActiveThread(a); // consecutive duplicate ignored
    recordActiveThread(c);
    recordActiveThread(a); // non-consecutive duplicate kept -> stack: [A, C, A]

    // On A -> skips A, pops C -> stack: [A, A]
    expect(findPreviousActiveThread(a, () => true)).toEqual(c);
    // On C -> pops first A -> stack: [A]
    expect(findPreviousActiveThread(c, () => true)).toEqual(a);
    // On A -> only A remains -> returns null
    expect(findPreviousActiveThread(a, () => true)).toBeNull();
  });

  it("skips visited threads that never had interaction (C1)", () => {
    const a = ref("thread-a");
    const b = ref("thread-b");
    const c = ref("thread-c");

    recordActiveThread(a);
    // User interacts on C (C2) after visiting B without interacting -> stack: [C, A]
    recordActiveThread(c);
    // On B (uninteracted) -> pops C
    expect(findPreviousActiveThread(b, () => true)).toEqual(c);
    // On C -> pops A
    expect(findPreviousActiveThread(c, () => true)).toEqual(a);
  });

  it("skips and prunes deleted threads", () => {
    const a = ref("thread-a");
    const b = ref("thread-b");
    const c = ref("thread-c");

    recordActiveThread(a);
    recordActiveThread(b);
    recordActiveThread(c);
    // Stack: [C, B, A]

    // B was deleted -> should prune B and pop A -> stack becomes [C]
    const existing = new Set(["thread-a", "thread-c"]);
    expect(findPreviousActiveThread(c, (item) => existing.has(item.threadId))).toEqual(a);
    // After pruning B and popping A, only C remains in history
    expect(findPreviousActiveThread(c, () => true)).toBeNull();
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
