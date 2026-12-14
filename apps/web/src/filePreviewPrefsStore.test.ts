import { afterEach, describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_FILE_PREVIEW_THREAD_PREFS,
  selectFilePreviewThreadPrefs,
  useFilePreviewPrefsStore,
} from "./filePreviewPrefsStore";

describe("filePreviewPrefsStore", () => {
  afterEach(() => {
    useFilePreviewPrefsStore.getState().resetAll();
  });

  it("returns default preferences for threads without saved state", () => {
    const prefs = selectFilePreviewThreadPrefs(
      useFilePreviewPrefsStore.getState().byThreadKey,
      "env-1:thread-1",
    );
    expect(prefs).toEqual(DEFAULT_FILE_PREVIEW_THREAD_PREFS);
  });

  it("isolates preview mode, explorer state, and word wrap per thread", () => {
    const store = useFilePreviewPrefsStore.getState();
    store.patchThreadPrefs("env-1:thread-1", {
      explorerOpen: false,
      renderMarkdown: true,
      splitMarkdown: true,
      wordWrapOverride: true,
    });

    const thread1 = selectFilePreviewThreadPrefs(
      useFilePreviewPrefsStore.getState().byThreadKey,
      "env-1:thread-1",
    );
    const thread2 = selectFilePreviewThreadPrefs(
      useFilePreviewPrefsStore.getState().byThreadKey,
      "env-1:thread-2",
    );

    expect(thread1).toEqual({
      ...DEFAULT_FILE_PREVIEW_THREAD_PREFS,
      explorerOpen: false,
      renderMarkdown: true,
      splitMarkdown: true,
      wordWrapOverride: true,
    });
    expect(thread2).toEqual(DEFAULT_FILE_PREVIEW_THREAD_PREFS);
  });

  it("preserves sequential partial updates on the same thread", () => {
    const store = useFilePreviewPrefsStore.getState();
    store.patchThreadPrefs("env-1:thread-1", { splitMarkdown: true });
    store.patchThreadPrefs("env-1:thread-1", { splitMarkdown: false });
    store.patchThreadPrefs("env-1:thread-1", { renderMarkdown: true });

    const prefs = selectFilePreviewThreadPrefs(
      useFilePreviewPrefsStore.getState().byThreadKey,
      "env-1:thread-1",
    );
    expect(prefs.splitMarkdown).toBe(false);
    expect(prefs.renderMarkdown).toBe(true);
    expect(prefs.explorerOpen).toBe(true);
  });

  it("caps persisted threads to the most recent 100 entries (LRU)", () => {
    const store = useFilePreviewPrefsStore.getState();
    for (let i = 0; i < 120; i += 1) {
      store.patchThreadPrefs(`env-1:thread-${i}`, { renderMarkdown: true });
    }
    const keys = Object.keys(useFilePreviewPrefsStore.getState().byThreadKey);
    expect(keys).toHaveLength(100);
    expect(keys[0]).toBe("env-1:thread-20");
    expect(keys[keys.length - 1]).toBe("env-1:thread-119");
  });
});
