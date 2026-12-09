import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentId, ThreadId } from "@t3tools/contracts";
import { beforeEach, describe, expect, it } from "vite-plus/test";

import {
  clearFilePreviewHistory,
  recordFilePreviewLocation,
  runWithoutRecordingFilePreviewHistory,
  stepFilePreviewHistory,
} from "./filePreviewHistoryStore";

const threadRef = (threadId: string, environmentId = "env-1") =>
  scopeThreadRef(environmentId as EnvironmentId, threadId as ThreadId);

describe("filePreviewHistoryStore", () => {
  beforeEach(() => {
    clearFilePreviewHistory();
  });

  it("navigates back and forward across files and rendered docs", () => {
    const ref = threadRef("t-1");
    recordFilePreviewLocation(ref, "README.md", null);
    recordFilePreviewLocation(ref, "src/app.ts", 40);
    recordFilePreviewLocation(ref, "docs/guide.md", null);

    expect(stepFilePreviewHistory(ref, "back")).toEqual({ relativePath: "src/app.ts", line: 40 });
    expect(stepFilePreviewHistory(ref, "back")).toEqual({ relativePath: "README.md", line: null });
    expect(stepFilePreviewHistory(ref, "back")).toBeNull();

    expect(stepFilePreviewHistory(ref, "forward")).toEqual({
      relativePath: "src/app.ts",
      line: 40,
    });
    expect(stepFilePreviewHistory(ref, "forward")).toEqual({
      relativePath: "docs/guide.md",
      line: null,
    });
    expect(stepFilePreviewHistory(ref, "forward")).toBeNull();
  });

  it("supports same-file line jumps and merges nearby lines within 5 lines", () => {
    const ref = threadRef("t-1");
    recordFilePreviewLocation(ref, "src/app.ts", null);
    // Enriches null -> 20 in place without creating an extra step
    recordFilePreviewLocation(ref, "src/app.ts", 20);
    // Nearby line (<= 5) merges in place
    recordFilePreviewLocation(ref, "src/app.ts", 24);
    // Distant line (> 5) creates a new history step
    recordFilePreviewLocation(ref, "src/app.ts", 280);

    expect(stepFilePreviewHistory(ref, "back")).toEqual({ relativePath: "src/app.ts", line: 24 });
    expect(stepFilePreviewHistory(ref, "back")).toBeNull();
    expect(stepFilePreviewHistory(ref, "forward")).toEqual({
      relativePath: "src/app.ts",
      line: 280,
    });
  });

  it("truncates forward history when navigating to a new location after going back", () => {
    const ref = threadRef("t-1");
    recordFilePreviewLocation(ref, "a.ts", 10);
    recordFilePreviewLocation(ref, "b.ts", 20);
    recordFilePreviewLocation(ref, "c.ts", 30);

    expect(stepFilePreviewHistory(ref, "back")).toEqual({ relativePath: "b.ts", line: 20 });
    recordFilePreviewLocation(ref, "d.ts", 40);

    expect(stepFilePreviewHistory(ref, "forward")).toBeNull();
    expect(stepFilePreviewHistory(ref, "back")).toEqual({ relativePath: "b.ts", line: 20 });
    expect(stepFilePreviewHistory(ref, "back")).toEqual({ relativePath: "a.ts", line: 10 });
  });

  it("caps history at 50 entries per thread and isolates threads", () => {
    const ref1 = threadRef("t-1");
    const ref2 = threadRef("t-2");

    for (let i = 1; i <= 55; i += 1) {
      recordFilePreviewLocation(ref1, `file-${i}.ts`, i);
    }
    recordFilePreviewLocation(ref2, "other.ts", 1);

    let steps = 0;
    while (stepFilePreviewHistory(ref1, "back") !== null) {
      steps += 1;
    }
    expect(steps).toBe(49);
    expect(stepFilePreviewHistory(ref2, "back")).toBeNull();
  });

  it("suppresses recording during history navigation", () => {
    const ref = threadRef("t-1");
    recordFilePreviewLocation(ref, "a.ts", 10);
    recordFilePreviewLocation(ref, "b.ts", 20);

    const target = stepFilePreviewHistory(ref, "back");
    expect(target).toEqual({ relativePath: "a.ts", line: 10 });
    runWithoutRecordingFilePreviewHistory(() => {
      recordFilePreviewLocation(ref, target!.relativePath, target!.line);
    });

    // Forward should still point to b.ts
    expect(stepFilePreviewHistory(ref, "forward")).toEqual({ relativePath: "b.ts", line: 20 });
  });
});
