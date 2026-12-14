// @effect-diagnostics nodeBuiltinImport:off -- git integration tests operate on temporary repositories on disk.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { buildPartialPatch } from "./partialPatch.ts";

function initTempRepo(initialFiles: Record<string, string>): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-partial-patch-"));
  NodeChildProcess.execFileSync("git", ["init", "-q"], { cwd: dir });
  NodeChildProcess.execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  NodeChildProcess.execFileSync("git", ["config", "user.name", "Test User"], { cwd: dir });
  for (const [rel, content] of Object.entries(initialFiles)) {
    const abs = NodePath.join(dir, rel);
    NodeFS.mkdirSync(NodePath.dirname(abs), { recursive: true });
    NodeFS.writeFileSync(abs, content, "utf8");
  }
  NodeChildProcess.execFileSync("git", ["add", "."], { cwd: dir });
  NodeChildProcess.execFileSync("git", ["commit", "-q", "-m", "initial"], { cwd: dir });
  return dir;
}

describe("buildPartialPatch (end-to-end with real git apply)", () => {
  it("stages only selected added lines in unified mode", () => {
    const dir = initTempRepo({ "a.txt": "line1\nline2\nline3\n" });
    try {
      NodeFS.writeFileSync(
        NodePath.join(dir, "a.txt"),
        "line1\naddA\naddB\nline2\nline3\n",
        "utf8",
      );
      const fullPatch = NodeChildProcess.execFileSync("git", ["diff", "--", "a.txt"], {
        cwd: dir,
        encoding: "utf8",
      });

      const result = buildPartialPatch({
        fullPatch,
        selection: { start: 2, end: 2, side: "additions", endSide: "additions" },
        viewMode: "unified",
        action: "stage",
      });
      expect(result).not.toBeNull();
      expect(result!.selectedChangeCount).toBe(1);

      NodeChildProcess.execFileSync("git", ["apply", "--cached", "--unidiff-zero", "--recount"], {
        cwd: dir,
        input: result!.patch,
      });

      const stagedContent = NodeChildProcess.execFileSync("git", ["show", ":a.txt"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(stagedContent).toBe("line1\naddA\nline2\nline3\n");
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("pairs deleted line automatically when selecting replacement line in split mode (VS Code alignment)", () => {
    const dir = initTempRepo({ "a.txt": "const a = 1\nconst b = 2\nconst c = 3\n" });
    try {
      NodeFS.writeFileSync(
        NodePath.join(dir, "a.txt"),
        "const a = 10\nconst b = 2\nconst c = 3\nconst d = 4\n",
        "utf8",
      );
      const fullPatch = NodeChildProcess.execFileSync("git", ["diff", "--", "a.txt"], {
        cwd: dir,
        encoding: "utf8",
      });

      const result = buildPartialPatch({
        fullPatch,
        selection: { start: 1, end: 1, side: "additions", endSide: "additions" },
        viewMode: "split",
        action: "stage",
      });
      expect(result).not.toBeNull();

      NodeChildProcess.execFileSync("git", ["apply", "--cached", "--unidiff-zero", "--recount"], {
        cwd: dir,
        input: result!.patch,
      });

      const stagedContent = NodeChildProcess.execFileSync("git", ["show", ":a.txt"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(stagedContent).toBe("const a = 10\nconst b = 2\nconst c = 3\n");
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("unstages only selected lines from staged changes", () => {
    const dir = initTempRepo({ "a.txt": "one\ntwo\nthree\n" });
    try {
      NodeFS.writeFileSync(
        NodePath.join(dir, "a.txt"),
        "one\nfirstAdd\nsecondAdd\ntwo\nthree\n",
        "utf8",
      );
      NodeChildProcess.execFileSync("git", ["add", "a.txt"], { cwd: dir });
      const stagedPatch = NodeChildProcess.execFileSync(
        "git",
        ["diff", "--cached", "--", "a.txt"],
        {
          cwd: dir,
          encoding: "utf8",
        },
      );

      const result = buildPartialPatch({
        fullPatch: stagedPatch,
        selection: { start: 3, end: 3, side: "additions", endSide: "additions" },
        viewMode: "unified",
        action: "unstage",
      });
      expect(result).not.toBeNull();

      NodeChildProcess.execFileSync(
        "git",
        ["apply", "--cached", "--reverse", "--unidiff-zero", "--recount"],
        {
          cwd: dir,
          input: result!.patch,
        },
      );

      const stagedContent = NodeChildProcess.execFileSync("git", ["show", ":a.txt"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(stagedContent).toBe("one\nfirstAdd\ntwo\nthree\n");
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("discards only selected lines from working tree while preserving unselected edits", () => {
    const dir = initTempRepo({ "a.txt": "one\ntwo\nthree\n" });
    try {
      NodeFS.writeFileSync(
        NodePath.join(dir, "a.txt"),
        "one\nkeepMe\ndiscardMe\ntwo\nthree\n",
        "utf8",
      );
      const fullPatch = NodeChildProcess.execFileSync("git", ["diff", "--", "a.txt"], {
        cwd: dir,
        encoding: "utf8",
      });

      const result = buildPartialPatch({
        fullPatch,
        selection: { start: 3, end: 3, side: "additions", endSide: "additions" },
        viewMode: "unified",
        action: "discard",
      });
      expect(result).not.toBeNull();

      NodeChildProcess.execFileSync("git", ["apply", "--reverse", "--unidiff-zero", "--recount"], {
        cwd: dir,
        input: result!.patch,
      });

      expect(NodeFS.readFileSync(NodePath.join(dir, "a.txt"), "utf8")).toBe(
        "one\nkeepMe\ntwo\nthree\n",
      );
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("returns null when selection covers only unchanged context lines", () => {
    const dir = initTempRepo({ "a.txt": "one\ntwo\nthree\n" });
    try {
      NodeFS.writeFileSync(NodePath.join(dir, "a.txt"), "one\ntwo\nthree\nfour\n", "utf8");
      const fullPatch = NodeChildProcess.execFileSync("git", ["diff", "--", "a.txt"], {
        cwd: dir,
        encoding: "utf8",
      });

      const result = buildPartialPatch({
        fullPatch,
        selection: { start: 1, end: 2, side: "additions", endSide: "additions" },
        viewMode: "unified",
        action: "stage",
      });
      expect(result).toBeNull();
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("handles files without trailing newline", () => {
    const dir = initTempRepo({ "a.txt": "alpha\nbeta" });
    try {
      NodeFS.writeFileSync(NodePath.join(dir, "a.txt"), "alpha\nbeta\ngamma", "utf8");
      const fullPatch = NodeChildProcess.execFileSync("git", ["diff", "--", "a.txt"], {
        cwd: dir,
        encoding: "utf8",
      });

      const result = buildPartialPatch({
        fullPatch,
        selection: { start: 2, end: 3, side: "additions", endSide: "additions" },
        viewMode: "split",
        action: "stage",
      });
      expect(result).not.toBeNull();

      NodeChildProcess.execFileSync("git", ["apply", "--cached", "--unidiff-zero", "--recount"], {
        cwd: dir,
        input: result!.patch,
      });

      const stagedContent = NodeChildProcess.execFileSync("git", ["show", ":a.txt"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(stagedContent).toBe("alpha\nbeta\ngamma");
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("unstages a subset of lines from a newly staged file without deleting the file from index", () => {
    const dir = initTempRepo({ "existing.txt": "keep\n" });
    try {
      NodeFS.writeFileSync(NodePath.join(dir, "brand-new.txt"), "one\ntwo\nthree\n", "utf8");
      NodeChildProcess.execFileSync("git", ["add", "brand-new.txt"], { cwd: dir });
      const fullPatch = NodeChildProcess.execFileSync(
        "git",
        ["diff", "--cached", "--", "brand-new.txt"],
        {
          cwd: dir,
          encoding: "utf8",
        },
      );

      const result = buildPartialPatch({
        fullPatch,
        selection: { start: 2, end: 2, side: "additions", endSide: "additions" },
        viewMode: "unified",
        action: "unstage",
      });
      expect(result).not.toBeNull();

      NodeChildProcess.execFileSync(
        "git",
        ["apply", "--cached", "--reverse", "--unidiff-zero", "--recount"],
        { cwd: dir, input: result!.patch },
      );

      const stagedContent = NodeChildProcess.execFileSync("git", ["show", ":brand-new.txt"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(stagedContent).toBe("one\nthree\n");
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  });

  it("unstages only the second hunk in a multi-hunk staged diff", () => {
    const baseLines = Array.from({ length: 20 }, (_, i) => `line${i + 1}`).join("\n") + "\n";
    const dir = initTempRepo({ "multi.txt": baseLines });
    try {
      const updatedLines = baseLines
        .replace("line2\n", "line2\ninsertedA\ninsertedB\n")
        .replace("line18\n", "line18-edited\n");
      NodeFS.writeFileSync(NodePath.join(dir, "multi.txt"), updatedLines, "utf8");
      NodeChildProcess.execFileSync("git", ["add", "multi.txt"], { cwd: dir });
      const fullPatch = NodeChildProcess.execFileSync(
        "git",
        ["diff", "--cached", "--", "multi.txt"],
        {
          cwd: dir,
          encoding: "utf8",
        },
      );

      // line18-edited is now at line 20 in the new file (+2 inserted above).
      const result = buildPartialPatch({
        fullPatch,
        selection: { start: 20, end: 20, side: "additions", endSide: "additions" },
        viewMode: "split",
        action: "unstage",
      });
      expect(result).not.toBeNull();

      NodeChildProcess.execFileSync(
        "git",
        ["apply", "--cached", "--reverse", "--unidiff-zero", "--recount"],
        { cwd: dir, input: result!.patch },
      );

      const stagedContent = NodeChildProcess.execFileSync("git", ["show", ":multi.txt"], {
        cwd: dir,
        encoding: "utf8",
      });
      expect(stagedContent).toContain("insertedA\ninsertedB\n");
      expect(stagedContent).toContain("line18\n");
      expect(stagedContent).not.toContain("line18-edited");
    } finally {
      NodeFS.rmSync(dir, { recursive: true, force: true });
    }
  });
});
