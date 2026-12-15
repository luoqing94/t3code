import { describe, expect, it } from "vite-plus/test";
import { buildScmFlatRows, splitFilePath } from "./sourceControlFileTree";

describe("sourceControlFileTree", () => {
  it("splits file paths into fileName and dirName", () => {
    expect(splitFilePath("README.md")).toEqual({ fileName: "README.md", dirName: "" });
    expect(splitFilePath("workspace/agrt/archive/report.md")).toEqual({
      fileName: "report.md",
      dirName: "workspace/agrt/archive",
    });
  });

  it("compacts single-child directory chains like VS Code Compact Folders", () => {
    const rows = buildScmFlatRows({
      staged: [],
      unstaged: [
        { path: "workspace/agrt/archive-20261214/a.txt", status: "untracked" },
        { path: "workspace/agrt/archive-20261214/b.txt", status: "untracked" },
        { path: "README.md", status: "modified" },
      ],
      viewMode: "tree",
      stagedExpanded: true,
      unstagedExpanded: true,
      collapsedDirs: new Set(),
    });

    const unstagedRows = rows.filter((r) => r.scope === "unstaged" && r.kind !== "section");
    expect(unstagedRows).toHaveLength(4);
    expect(unstagedRows[0]).toMatchObject({
      kind: "dir",
      label: "workspace/agrt/archive-20261214",
      dirPath: "workspace/agrt/archive-20261214",
      depth: 0,
      fileCount: 2,
      actionPaths: [
        "workspace/agrt/archive-20261214/a.txt",
        "workspace/agrt/archive-20261214/b.txt",
      ],
    });
    expect(unstagedRows[1]).toMatchObject({ kind: "file", fileName: "a.txt", depth: 1 });
    expect(unstagedRows[2]).toMatchObject({ kind: "file", fileName: "b.txt", depth: 1 });
    expect(unstagedRows[3]).toMatchObject({ kind: "file", fileName: "README.md", depth: 0 });
  });

  it("hides descendants when a directory is collapsed and isolates keys by scope", () => {
    const file = { path: "src/app/index.ts", status: "modified" as const };
    const rows = buildScmFlatRows({
      staged: [file],
      unstaged: [file],
      viewMode: "tree",
      stagedExpanded: true,
      unstagedExpanded: true,
      collapsedDirs: new Set(["staged:dir:src/app"]),
    });

    const stagedFiles = rows.filter((r) => r.scope === "staged" && r.kind === "file");
    const unstagedFiles = rows.filter((r) => r.scope === "unstaged" && r.kind === "file");
    expect(stagedFiles).toHaveLength(0);
    expect(unstagedFiles).toHaveLength(1);
    expect(unstagedFiles[0]?.key).toBe("unstaged:file:src/app/index.ts");
  });

  it("includes oldPath in directory actionPaths for renamed files", () => {
    const rows = buildScmFlatRows({
      staged: [{ path: "src/new.ts", oldPath: "src/old.ts", status: "renamed" }],
      unstaged: [],
      viewMode: "tree",
      stagedExpanded: true,
      unstagedExpanded: true,
      collapsedDirs: new Set(),
    });

    const dirRow = rows.find((r) => r.kind === "dir");
    expect(dirRow).toBeDefined();
    if (dirRow?.kind === "dir") {
      expect(dirRow.actionPaths).toContain("src/old.ts");
      expect(dirRow.actionPaths).toContain("src/new.ts");
    }
  });
});
