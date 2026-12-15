// @effect-diagnostics nodeBuiltinImport:off -- git integration tests operate on temporary repositories on disk.
import * as NodeChildProcess from "node:child_process";
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";
import * as Effect from "effect/Effect";
import { describe, expect, it } from "@effect/vitest";
import {
  applyLineSelection,
  commitStaged,
  discardFiles,
  getFileDiff,
  getStatus,
  parsePorcelainV1ZStatus,
  stageFiles,
  unstageFiles,
} from "./SourceControlPanelService.ts";

function initEmptyRepo(): string {
  const dir = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-scm-panel-"));
  NodeChildProcess.execFileSync("git", ["init", "-q"], { cwd: dir });
  NodeChildProcess.execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: dir });
  NodeChildProcess.execFileSync("git", ["config", "user.name", "Test User"], { cwd: dir });
  return dir;
}

describe("parsePorcelainV1ZStatus", () => {
  it("parses branch tracking, dual-state files, renames, conflicts, and untracked files", () => {
    const raw = [
      "## main...origin/main [ahead 2, behind 1]",
      "MM src/App.tsx",
      "R  src/new-name.ts",
      "src/old-name.ts",
      "?? notes/中文笔记.md",
      "UU src/conflict.ts",
      "",
    ].join("\0");

    const parsed = parsePorcelainV1ZStatus(raw);
    expect(parsed.branch).toBe("main");
    expect(parsed.hasUpstream).toBe(true);
    expect(parsed.aheadCount).toBe(2);
    expect(parsed.behindCount).toBe(1);
    expect(parsed.hasConflicts).toBe(true);

    expect(parsed.staged).toEqual([
      { path: "src/App.tsx", status: "modified" },
      { path: "src/new-name.ts", oldPath: "src/old-name.ts", status: "renamed" },
    ]);
    expect(parsed.unstaged).toEqual([
      { path: "src/App.tsx", status: "modified" },
      { path: "notes/中文笔记.md", status: "untracked" },
      { path: "src/conflict.ts", status: "unmerged" },
    ]);
  });
});

describe("SourceControlPanelService (real git repo)", () => {
  it.effect(
    "supports unborn HEAD (initial commit), subdir cwd, stage/unstage, and commitStaged",
    () =>
      Effect.gen(function* () {
        const dir = initEmptyRepo();
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            NodeFS.rmSync(dir, { recursive: true, force: true });
          }),
        );

        const subDir = NodePath.join(dir, "apps", "web");
        NodeFS.mkdirSync(subDir, { recursive: true });
        NodeFS.writeFileSync(NodePath.join(subDir, "hello.ts"), "export const x = 1;\n", "utf8");

        const status1 = yield* getStatus({ cwd: subDir });
        expect(status1.isRepo).toBe(true);
        expect(status1.hasHead).toBe(false);
        expect(status1.unstaged).toEqual([{ path: "apps/web/hello.ts", status: "untracked" }]);

        // Untracked diff works and is marked untracked.
        const untrackedDiff = yield* getFileDiff({
          cwd: subDir,
          path: "apps/web/hello.ts",
          scope: "unstaged",
        });
        expect(untrackedDiff.isUntracked).toBe(true);
        expect(untrackedDiff.patch).toContain("+export const x = 1;");

        // Stage from subdirectory cwd using repo-relative path.
        yield* stageFiles({ cwd: subDir, paths: ["apps/web/hello.ts"] });
        const status2 = yield* getStatus({ cwd: subDir });
        expect(status2.staged).toEqual([{ path: "apps/web/hello.ts", status: "added" }]);
        expect(status2.unstaged).toEqual([]);

        // Staged diff works on unborn HEAD.
        const stagedDiff = yield* getFileDiff({
          cwd: subDir,
          path: "apps/web/hello.ts",
          scope: "staged",
        });
        expect(stagedDiff.patch).toContain("+export const x = 1;");

        // Unstage works on unborn HEAD (falls back to git rm --cached).
        yield* unstageFiles({ cwd: subDir, paths: ["apps/web/hello.ts"] });
        const status3 = yield* getStatus({ cwd: subDir });
        expect(status3.staged).toEqual([]);
        expect(status3.unstaged).toEqual([{ path: "apps/web/hello.ts", status: "untracked" }]);

        // Commit fails when nothing is staged.
        const emptyCommitErr = yield* commitStaged({ cwd: subDir, message: "empty" }).pipe(
          Effect.flip,
        );
        expect(emptyCommitErr.code).toBe("nothing_staged");

        // Stage and commit.
        yield* stageFiles({ cwd: subDir, paths: ["apps/web/hello.ts"] });
        const committed = yield* commitStaged({ cwd: subDir, message: "feat: initial commit" });
        expect(committed.commitSha.length).toBeGreaterThan(10);
        expect(committed.subject).toBe("feat: initial commit");
      }).pipe(Effect.scoped),
  );

  it.effect(
    "rejects stale patch hash on applyLineSelection and rejects path traversal on discard",
    () =>
      Effect.gen(function* () {
        const dir = initEmptyRepo();
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            NodeFS.rmSync(dir, { recursive: true, force: true });
          }),
        );

        NodeFS.writeFileSync(NodePath.join(dir, "file.txt"), "a\nb\nc\n", "utf8");
        NodeChildProcess.execFileSync("git", ["add", "."], { cwd: dir });
        NodeChildProcess.execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: dir });

        NodeFS.writeFileSync(NodePath.join(dir, "file.txt"), "a\nb1\nc\n", "utf8");
        const diff1 = yield* getFileDiff({ cwd: dir, path: "file.txt", scope: "unstaged" });

        // Modify file concurrently after diff was read.
        NodeFS.writeFileSync(NodePath.join(dir, "file.txt"), "a\nb1\nb2\nc\n", "utf8");

        const staleErr = yield* applyLineSelection({
          cwd: dir,
          path: "file.txt",
          scope: "unstaged",
          action: "stage",
          viewMode: "unified",
          selection: { start: 2, end: 2, side: "additions" },
          expectedPatchHash: diff1.patchHash,
        }).pipe(Effect.flip);
        expect(staleErr.code).toBe("stale_diff");

        // Path traversal is rejected.
        const traversalErr = yield* discardFiles({ cwd: dir, paths: ["../outside.txt"] }).pipe(
          Effect.flip,
        );
        expect(traversalErr.code).toBe("invalid_path");

        // Untracked binary file is detected safely.
        NodeFS.writeFileSync(NodePath.join(dir, "bin.dat"), Buffer.from([0x00, 0x01, 0x02, 0xff]));
        const binDiff = yield* getFileDiff({ cwd: dir, path: "bin.dat", scope: "unstaged" });
        expect(binDiff.isBinary).toBe(true);
        expect(binDiff.isUntracked).toBe(true);
      }).pipe(Effect.scoped),
  );

  it.effect(
    "supports isUntracked fast path, invalidates unstaged stat cache on edit/delete, and works in git worktrees",
    () =>
      Effect.gen(function* () {
        const dir = initEmptyRepo();
        const wtParent = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "t3-scm-wt-"));
        const wtDir = NodePath.join(wtParent, "wt");
        yield* Effect.addFinalizer(() =>
          Effect.sync(() => {
            NodeFS.rmSync(wtParent, { recursive: true, force: true });
            NodeFS.rmSync(dir, { recursive: true, force: true });
          }),
        );

        NodeFS.writeFileSync(NodePath.join(dir, "tracked.txt"), "v1\n", "utf8");
        NodeChildProcess.execFileSync("git", ["add", "tracked.txt"], { cwd: dir });
        NodeChildProcess.execFileSync("git", ["commit", "-m", "init"], { cwd: dir });

        // Untracked fast path + missing file returns empty patch cleanly.
        NodeFS.writeFileSync(NodePath.join(dir, "note.txt"), "hello\n", "utf8");
        const untracked1 = yield* getFileDiff({
          cwd: dir,
          path: "note.txt",
          scope: "unstaged",
          isUntracked: true,
        });
        expect(untracked1.isUntracked).toBe(true);
        expect(untracked1.patch).toContain("+hello");

        // Editing the untracked file invalidates the stat cache.
        NodeFS.writeFileSync(NodePath.join(dir, "note.txt"), "hello world updated\n", "utf8");
        const untracked2 = yield* getFileDiff({
          cwd: dir,
          path: "note.txt",
          scope: "unstaged",
          isUntracked: true,
        });
        expect(untracked2.patchHash).not.toBe(untracked1.patchHash);
        expect(untracked2.patch).toContain("+hello world updated");

        // Deleting the untracked file returns empty patch without throwing ENOENT.
        NodeFS.unlinkSync(NodePath.join(dir, "note.txt"));
        const missingDiff = yield* getFileDiff({
          cwd: dir,
          path: "note.txt",
          scope: "unstaged",
          isUntracked: true,
        });
        expect(missingDiff.patch).toBe("");

        // Git worktree support (.git is a file, not a directory).
        NodeChildProcess.execFileSync("git", ["worktree", "add", "-b", "wt-branch", wtDir], {
          cwd: dir,
        });
        NodeFS.writeFileSync(NodePath.join(wtDir, "tracked.txt"), "v1\nwt-change\n", "utf8");
        const wtDiff = yield* getFileDiff({
          cwd: wtDir,
          path: "tracked.txt",
          scope: "unstaged",
          isUntracked: false,
        });
        expect(wtDiff.patch).toContain("+wt-change");
      }).pipe(Effect.scoped),
  );
});
