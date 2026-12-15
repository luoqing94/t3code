// @effect-diagnostics nodeBuiltinImport:off -- isolated git CLI runner and safe repo-relative fs operations.
import * as NodeChildProcess from "node:child_process";
import * as NodeCrypto from "node:crypto";
import * as NodeFSP from "node:fs/promises";
import * as NodePath from "node:path";
import * as Clock from "effect/Clock";
import * as Effect from "effect/Effect";
import {
  ScmPanelError,
  type ScmApplyLineSelectionInput,
  type ScmCommitStagedInput,
  type ScmDiscardInput,
  type ScmFileDiffInput,
  type ScmFileDiffResult,
  type ScmFileEntry,
  type ScmFileStatusKind,
  type ScmGenerateCommitMessageInput,
  type ScmStageInput,
  type ScmStatusInput,
  type ScmUnstageInput,
} from "@t3tools/contracts";

import * as ServerSettings from "../serverSettings.ts";
import * as TextGeneration from "../textGeneration/TextGeneration.ts";
import { buildPartialPatch } from "./partialPatch.ts";

const EMPTY_TREE_HASH = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
const MAX_DIFF_BYTES = 512 * 1024;
const DEFAULT_GIT_TIMEOUT_MS = 30_000;
const COMMIT_GIT_TIMEOUT_MS = 120_000;

interface GitExecResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function runGit(
  cwd: string,
  args: ReadonlyArray<string>,
  options?: {
    readonly stdin?: string;
    readonly timeoutMs?: number;
    readonly maxBuffer?: number;
  },
): Effect.Effect<GitExecResult, ScmPanelError> {
  return Effect.callback<GitExecResult, ScmPanelError>((resume) => {
    const child = NodeChildProcess.execFile(
      "git",
      ["-c", "core.quotepath=false", ...args],
      {
        cwd,
        timeout: options?.timeoutMs ?? DEFAULT_GIT_TIMEOUT_MS,
        maxBuffer: options?.maxBuffer ?? 16 * 1024 * 1024,
        encoding: "utf8",
      },
      (error, stdout, stderr) => {
        if (!error) {
          resume(Effect.succeed({ code: 0, stdout: stdout ?? "", stderr: stderr ?? "" }));
          return;
        }
        const err = error as NodeJS.ErrnoException & { code?: number | string; killed?: boolean };
        if (err.code === "ENOENT") {
          resume(
            Effect.fail(
              new ScmPanelError({
                code: "git_failed",
                message: "git executable not found in PATH.",
              }),
            ),
          );
          return;
        }
        if (err.killed) {
          resume(
            Effect.fail(
              new ScmPanelError({
                code: "git_failed",
                message: "Git command timed out.",
                detail: stderr || stdout || undefined,
              }),
            ),
          );
          return;
        }
        const exitCode = typeof err.code === "number" ? err.code : 1;
        resume(Effect.succeed({ code: exitCode, stdout: stdout ?? "", stderr: stderr ?? "" }));
      },
    );
    if (options?.stdin !== undefined && child.stdin) {
      child.stdin.write(options.stdin);
      child.stdin.end();
    }
    return Effect.sync(() => {
      child.kill();
    });
  });
}

function mapGitFailure(
  result: GitExecResult,
  fallbackCode: ScmPanelError["code"] = "git_failed",
  fallbackMessage = "Git command failed.",
): ScmPanelError {
  const combined = `${result.stderr}\n${result.stdout}`.trim();
  if (
    combined.includes("index.lock") ||
    (combined.includes("Unable to create") && combined.includes(".lock"))
  ) {
    return new ScmPanelError({
      code: "index_locked",
      message: "Git index is currently locked by another process. Please retry in a moment.",
      detail: combined || undefined,
    });
  }
  const firstLine = combined.split(/\r?\n/).find((line) => line.trim().length > 0);
  return new ScmPanelError({
    code: fallbackCode,
    message: firstLine ?? fallbackMessage,
    detail: combined || undefined,
  });
}

function hashPatch(patch: string): string {
  return NodeCrypto.createHash("sha256").update(patch).digest("hex").slice(0, 32);
}

function assertSafeRepoRelativePath(
  repoRoot: string,
  relPath: string,
): Effect.Effect<string, ScmPanelError> {
  const normalized = relPath.replace(/\\/g, "/").replace(/^\/+/, "");
  if (
    normalized.length === 0 ||
    normalized.includes("\0") ||
    normalized === ".git" ||
    normalized.startsWith(".git/") ||
    normalized.split("/").includes("..")
  ) {
    return Effect.fail(
      new ScmPanelError({
        code: "invalid_path",
        message: `Invalid repository path: ${relPath}`,
      }),
    );
  }
  const resolvedRoot = NodePath.resolve(repoRoot);
  const resolvedTarget = NodePath.resolve(resolvedRoot, normalized);
  if (
    resolvedTarget !== resolvedRoot &&
    !resolvedTarget.startsWith(`${resolvedRoot}${NodePath.sep}`)
  ) {
    return Effect.fail(
      new ScmPanelError({
        code: "invalid_path",
        message: `Path escapes repository root: ${relPath}`,
      }),
    );
  }
  return Effect.succeed(normalized);
}

interface CachedRepoInfo {
  readonly repoRoot: string;
  readonly gitDir: string;
  readonly expiresAt: number;
}

interface CachedUnstagedDiff {
  readonly fingerprint: string;
  readonly result: ScmFileDiffResult;
}

const REPO_INFO_CACHE_TTL_MS = 30_000;
const REPO_INFO_CACHE_MAX_ENTRIES = 128;
const UNSTAGED_DIFF_CACHE_MAX_ENTRIES = 100;

const repoInfoCache = new Map<string, CachedRepoInfo>();
const unstagedDiffCache = new Map<string, CachedUnstagedDiff>();

function invalidateRepoDiffCache(repoRoot: string): void {
  const prefix = `${repoRoot}::`;
  for (const key of unstagedDiffCache.keys()) {
    if (key.startsWith(prefix)) {
      unstagedDiffCache.delete(key);
    }
  }
}

function getUnstagedCacheEntry(key: string): CachedUnstagedDiff | undefined {
  const entry = unstagedDiffCache.get(key);
  if (!entry) return undefined;
  // Refresh LRU order
  unstagedDiffCache.delete(key);
  unstagedDiffCache.set(key, entry);
  return entry;
}

function setUnstagedCacheEntry(key: string, entry: CachedUnstagedDiff): void {
  if (unstagedDiffCache.has(key)) {
    unstagedDiffCache.delete(key);
  }
  unstagedDiffCache.set(key, entry);
  while (unstagedDiffCache.size > UNSTAGED_DIFF_CACHE_MAX_ENTRIES) {
    const oldestKey = unstagedDiffCache.keys().next().value;
    if (oldestKey === undefined) break;
    unstagedDiffCache.delete(oldestKey);
  }
}

async function computeUnstagedFingerprint(
  repoRoot: string,
  gitDir: string,
  relPath: string,
): Promise<string> {
  const absPath = NodePath.join(repoRoot, relPath);
  const indexPath = NodePath.join(gitDir, "index");
  const [filePart, indexPart] = await Promise.all([
    NodeFSP.lstat(absPath).then(
      (s) => `${s.isFile() ? "f" : s.isSymbolicLink() ? "l" : "o"}:${s.mtimeMs}:${s.size}`,
      () => "missing",
    ),
    NodeFSP.stat(indexPath).then(
      (s) => `${s.mtimeMs}:${s.size}`,
      () => "missing",
    ),
  ]);
  return `${filePart}|${indexPart}`;
}

const resolveRepoInfo = Effect.fn("SourceControlPanelService.resolveRepoInfo")(function* (
  cwd: string,
) {
  const now = yield* Clock.currentTimeMillis;
  const cached = repoInfoCache.get(cwd);
  if (cached && cached.expiresAt > now) {
    return { repoRoot: cached.repoRoot, gitDir: cached.gitDir };
  }
  const result = yield* runGit(cwd, ["rev-parse", "--show-toplevel", "--git-dir"]);
  if (result.code !== 0) {
    repoInfoCache.delete(cwd);
    return null;
  }
  const lines = result.stdout
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
  if (lines.length < 2) {
    repoInfoCache.delete(cwd);
    return null;
  }
  const repoRoot = lines[0]!;
  const rawGitDir = lines[1]!;
  // Resolve relative git-dir (e.g. ".git") against cwd so it works in normal repos, subdirs, and worktrees.
  const gitDir = NodePath.resolve(cwd, rawGitDir);
  const updatedNow = yield* Clock.currentTimeMillis;
  if (repoInfoCache.has(cwd)) {
    repoInfoCache.delete(cwd);
  }
  repoInfoCache.set(cwd, {
    repoRoot,
    gitDir,
    expiresAt: updatedNow + REPO_INFO_CACHE_TTL_MS,
  });
  while (repoInfoCache.size > REPO_INFO_CACHE_MAX_ENTRIES) {
    const oldest = repoInfoCache.keys().next().value;
    if (oldest === undefined) break;
    repoInfoCache.delete(oldest);
  }
  return { repoRoot, gitDir };
});

function resolveRepoRoot(cwd: string): Effect.Effect<string | null, ScmPanelError> {
  return resolveRepoInfo(cwd).pipe(Effect.map((info) => info?.repoRoot ?? null));
}

function requireRepoInfo(
  cwd: string,
): Effect.Effect<{ readonly repoRoot: string; readonly gitDir: string }, ScmPanelError> {
  return resolveRepoInfo(cwd).pipe(
    Effect.filterOrFail(
      (info): info is { readonly repoRoot: string; readonly gitDir: string } => info !== null,
      () =>
        new ScmPanelError({
          code: "not_a_repo",
          message: "Current workspace is not a Git repository.",
        }),
    ),
  );
}

function requireRepoRoot(cwd: string): Effect.Effect<string, ScmPanelError> {
  return requireRepoInfo(cwd).pipe(Effect.map((info) => info.repoRoot));
}

function checkHasHead(repoRoot: string): Effect.Effect<boolean, ScmPanelError> {
  return runGit(repoRoot, ["rev-parse", "--verify", "--quiet", "HEAD"]).pipe(
    Effect.map((result) => result.code === 0),
  );
}

function mapPorcelainCode(code: string): ScmFileStatusKind {
  switch (code) {
    case "A":
      return "added";
    case "D":
      return "deleted";
    case "R":
      return "renamed";
    case "C":
      return "copied";
    case "?":
      return "untracked";
    case "U":
      return "unmerged";
    default:
      return "modified";
  }
}

const UNMERGED_PAIRS = new Set(["DD", "AU", "UD", "UA", "DU", "AA", "UU"]);

export interface ParsedPorcelainStatus {
  readonly branch: string | null;
  readonly hasUpstream: boolean;
  readonly aheadCount: number;
  readonly behindCount: number;
  readonly hasConflicts: boolean;
  readonly staged: ReadonlyArray<ScmFileEntry>;
  readonly unstaged: ReadonlyArray<ScmFileEntry>;
}

export function parsePorcelainV1ZStatus(stdout: string): ParsedPorcelainStatus {
  const tokens = stdout.split("\0");
  let branch: string | null = null;
  let hasUpstream = false;
  let aheadCount = 0;
  let behindCount = 0;
  let hasConflicts = false;
  const staged: ScmFileEntry[] = [];
  const unstaged: ScmFileEntry[] = [];

  let i = 0;
  while (i < tokens.length) {
    const token = tokens[i]!;
    i += 1;
    if (token.length === 0) continue;

    if (token.startsWith("## ")) {
      const header = token.slice(3);
      if (header.startsWith("No commits yet on ")) {
        branch = header.slice("No commits yet on ".length).trim() || null;
      } else if (header.startsWith("Initial commit on ")) {
        branch = header.slice("Initial commit on ".length).trim() || null;
      } else if (header.startsWith("HEAD (no branch)")) {
        branch = null;
      } else {
        const bracketIndex = header.indexOf(" [");
        const branchPart = bracketIndex >= 0 ? header.slice(0, bracketIndex) : header;
        const trackingPart = bracketIndex >= 0 ? header.slice(bracketIndex + 2, -1) : "";
        const dotsIndex = branchPart.indexOf("...");
        if (dotsIndex >= 0) {
          branch = branchPart.slice(0, dotsIndex).trim() || null;
          hasUpstream = true;
        } else {
          branch = branchPart.trim() || null;
        }
        if (trackingPart.length > 0) {
          const aheadMatch = /ahead (\d+)/.exec(trackingPart);
          const behindMatch = /behind (\d+)/.exec(trackingPart);
          if (aheadMatch) aheadCount = Number.parseInt(aheadMatch[1]!, 10);
          if (behindMatch) behindCount = Number.parseInt(behindMatch[1]!, 10);
        }
      }
      continue;
    }

    if (token.length < 4) continue;
    const x = token[0]!;
    const y = token[1]!;
    const filePath = token.slice(3);
    let oldPath: string | undefined;

    if (x === "R" || x === "C" || y === "R" || y === "C") {
      const next = tokens[i];
      if (next !== undefined && next.length > 0) {
        oldPath = next;
        i += 1;
      }
    }

    const pair = `${x}${y}`;
    if (UNMERGED_PAIRS.has(pair)) {
      hasConflicts = true;
      unstaged.push({ path: filePath, ...(oldPath ? { oldPath } : {}), status: "unmerged" });
      continue;
    }

    if (x === "?" && y === "?") {
      unstaged.push({ path: filePath, status: "untracked" });
      continue;
    }

    if (x !== " " && x !== "!") {
      staged.push({
        path: filePath,
        ...(oldPath ? { oldPath } : {}),
        status: mapPorcelainCode(x),
      });
    }

    if (y !== " " && y !== "!") {
      unstaged.push({
        path: filePath,
        status: mapPorcelainCode(y),
      });
    }
  }

  return {
    branch,
    hasUpstream,
    aheadCount,
    behindCount,
    hasConflicts,
    staged,
    unstaged,
  };
}

function buildUntrackedFileDiff(
  repoRoot: string,
  relPath: string,
): Effect.Effect<ScmFileDiffResult, ScmPanelError> {
  return Effect.tryPromise({
    try: async (): Promise<ScmFileDiffResult> => {
      const absPath = NodePath.join(repoRoot, relPath);
      let stat: Awaited<ReturnType<typeof NodeFSP.lstat>>;
      try {
        stat = await NodeFSP.lstat(absPath);
      } catch (err) {
        if ((err as NodeJS.ErrnoException)?.code === "ENOENT") {
          return {
            patch: "",
            patchHash: hashPatch(""),
            isBinary: false,
            isTooLarge: false,
            isUntracked: true,
          };
        }
        throw err;
      }
      if (!stat.isFile()) {
        return {
          patch: "",
          patchHash: hashPatch(""),
          isBinary: false,
          isTooLarge: false,
          isUntracked: true,
        };
      }
      if (stat.size > MAX_DIFF_BYTES) {
        return {
          patch: "",
          patchHash: hashPatch(""),
          isBinary: false,
          isTooLarge: true,
          isUntracked: true,
        };
      }
      const buffer = await NodeFSP.readFile(absPath);
      const sampleLen = Math.min(buffer.length, 8192);
      for (let i = 0; i < sampleLen; i += 1) {
        if (buffer[i] === 0) {
          return {
            patch: "",
            patchHash: hashPatch(""),
            isBinary: true,
            isTooLarge: false,
            isUntracked: true,
          };
        }
      }
      const content = buffer.toString("utf8");
      if (content.length === 0) {
        const emptyPatch = `diff --git a/${relPath} b/${relPath}\nnew file mode 100644\n--- /dev/null\n+++ b/${relPath}\n`;
        return {
          patch: emptyPatch,
          patchHash: hashPatch(emptyPatch),
          isBinary: false,
          isTooLarge: false,
          isUntracked: true,
        };
      }
      const hasTrailingNewline = content.endsWith("\n");
      const rawLines = (hasTrailingNewline ? content.slice(0, -1) : content).split("\n");
      const bodyLines = rawLines.map((line) => `+${line}`);
      if (!hasTrailingNewline) {
        bodyLines.push("\\ No newline at end of file");
      }
      const patch = [
        `diff --git a/${relPath} b/${relPath}`,
        "new file mode 100644",
        "--- /dev/null",
        `+++ b/${relPath}`,
        `@@ -0,0 +1,${rawLines.length} @@`,
        ...bodyLines,
        "",
      ].join("\n");
      return {
        patch,
        patchHash: hashPatch(patch),
        isBinary: false,
        isTooLarge: false,
        isUntracked: true,
      };
    },
    catch: (cause) =>
      new ScmPanelError({
        code: "git_failed",
        message: cause instanceof Error ? cause.message : "Failed to read untracked file.",
      }),
  });
}

function isBinaryDiffOutput(patch: string): boolean {
  return /^Binary files .+ differ$/m.test(patch) || /^GIT binary patch$/m.test(patch);
}

export const getStatus = Effect.fn("SourceControlPanelService.getStatus")(function* (
  input: ScmStatusInput,
) {
  const repoRoot = yield* resolveRepoRoot(input.cwd);
  if (repoRoot === null) {
    return {
      isRepo: false,
      repoRoot: null,
      branch: null,
      hasUpstream: false,
      aheadCount: 0,
      behindCount: 0,
      hasHead: false,
      hasConflicts: false,
      staged: [],
      unstaged: [],
    };
  }

  const [statusResult, hasHead] = yield* Effect.all([
    runGit(repoRoot, ["status", "--porcelain=v1", "-z", "-uall", "--branch"]),
    checkHasHead(repoRoot),
  ]);

  if (statusResult.code !== 0) {
    return yield* mapGitFailure(statusResult, "git_failed", "Failed to read git status.");
  }

  const parsed = parsePorcelainV1ZStatus(statusResult.stdout);
  return {
    isRepo: true,
    repoRoot,
    branch: parsed.branch,
    hasUpstream: parsed.hasUpstream,
    aheadCount: parsed.aheadCount,
    behindCount: parsed.behindCount,
    hasHead,
    hasConflicts: parsed.hasConflicts,
    staged: parsed.staged,
    unstaged: parsed.unstaged,
  };
});

export const getFileDiff = Effect.fn("SourceControlPanelService.getFileDiff")(function* (
  input: ScmFileDiffInput,
) {
  const { repoRoot, gitDir } = yield* requireRepoInfo(input.cwd);
  const safePath = yield* assertSafeRepoRelativePath(repoRoot, input.path);
  const safeOldPath = input.oldPath
    ? yield* assertSafeRepoRelativePath(repoRoot, input.oldPath)
    : undefined;

  if (input.scope === "unstaged") {
    let isUntracked: boolean;
    if (input.isUntracked !== undefined) {
      isUntracked = input.isUntracked;
    } else {
      // Fallback index lookup when caller did not provide isUntracked.
      const trackedCheck = yield* runGit(repoRoot, ["ls-files", "--error-unmatch", "--", safePath]);
      isUntracked = trackedCheck.code !== 0;
    }

    const cacheKey = `${repoRoot}::unstaged::${isUntracked ? "u" : "t"}::${safePath}`;
    const fingerprint = yield* Effect.promise(() =>
      computeUnstagedFingerprint(repoRoot, gitDir, safePath),
    );
    const cached = getUnstagedCacheEntry(cacheKey);
    if (cached && cached.fingerprint === fingerprint) {
      return cached.result;
    }

    if (isUntracked) {
      const untrackedResult = yield* buildUntrackedFileDiff(repoRoot, safePath);
      setUnstagedCacheEntry(cacheKey, { fingerprint, result: untrackedResult });
      return untrackedResult;
    }

    const diffResult = yield* runGit(repoRoot, ["diff", "--no-ext-diff", "--", safePath]);
    if (diffResult.code !== 0) {
      return yield* mapGitFailure(diffResult, "git_failed", "Failed to read file diff.");
    }

    const rawPatch = diffResult.stdout;
    const computed: ScmFileDiffResult =
      Buffer.byteLength(rawPatch, "utf8") > MAX_DIFF_BYTES
        ? {
            patch: "",
            patchHash: hashPatch(""),
            isBinary: false,
            isTooLarge: true,
            isUntracked: false,
          }
        : isBinaryDiffOutput(rawPatch)
          ? {
              patch: "",
              patchHash: hashPatch(""),
              isBinary: true,
              isTooLarge: false,
              isUntracked: false,
            }
          : {
              patch: rawPatch,
              patchHash: hashPatch(rawPatch),
              isBinary: false,
              isTooLarge: false,
              isUntracked: false,
            };

    setUnstagedCacheEntry(cacheKey, { fingerprint, result: computed });
    return computed;
  }

  // Staged diff depends on HEAD vs index; skip stat cache so HEAD changes (amend/reset/checkout) never serve stale data.
  const hasHead = input.hasHead ?? (yield* checkHasHead(repoRoot));
  const diffArgs = hasHead
    ? [
        "diff",
        "--cached",
        "--no-ext-diff",
        "--",
        ...(safeOldPath ? [safeOldPath, safePath] : [safePath]),
      ]
    : [
        "diff",
        "--cached",
        EMPTY_TREE_HASH,
        "--no-ext-diff",
        "--",
        ...(safeOldPath ? [safeOldPath, safePath] : [safePath]),
      ];

  const diffResult = yield* runGit(repoRoot, diffArgs);
  if (diffResult.code !== 0) {
    return yield* mapGitFailure(diffResult, "git_failed", "Failed to read file diff.");
  }

  const rawPatch = diffResult.stdout;
  if (Buffer.byteLength(rawPatch, "utf8") > MAX_DIFF_BYTES) {
    return {
      patch: "",
      patchHash: hashPatch(""),
      isBinary: false,
      isTooLarge: true,
      isUntracked: false,
    };
  }

  if (isBinaryDiffOutput(rawPatch)) {
    return {
      patch: "",
      patchHash: hashPatch(""),
      isBinary: true,
      isTooLarge: false,
      isUntracked: false,
    };
  }

  return {
    patch: rawPatch,
    patchHash: hashPatch(rawPatch),
    isBinary: false,
    isTooLarge: false,
    isUntracked: false,
  };
});

export const stageFiles = Effect.fn("SourceControlPanelService.stageFiles")(function* (
  input: ScmStageInput,
) {
  const repoRoot = yield* requireRepoRoot(input.cwd);
  yield* Effect.gen(function* () {
    if (input.all) {
      const res = yield* runGit(repoRoot, ["add", "-A"]);
      if (res.code !== 0)
        return yield* mapGitFailure(res, "git_failed", "Failed to stage all changes.");
      return;
    }
    const paths = input.paths ?? [];
    if (paths.length === 0) return;
    const safePaths = yield* Effect.forEach(paths, (p) => assertSafeRepoRelativePath(repoRoot, p));
    const res = yield* runGit(repoRoot, ["add", "--", ...safePaths]);
    if (res.code !== 0) return yield* mapGitFailure(res, "git_failed", "Failed to stage files.");
  }).pipe(Effect.ensuring(Effect.sync(() => invalidateRepoDiffCache(repoRoot))));
});

export const unstageFiles = Effect.fn("SourceControlPanelService.unstageFiles")(function* (
  input: ScmUnstageInput,
) {
  const repoRoot = yield* requireRepoRoot(input.cwd);
  yield* Effect.gen(function* () {
    const hasHead = yield* checkHasHead(repoRoot);

    if (input.all) {
      if (!hasHead) {
        const res = yield* runGit(repoRoot, ["rm", "--cached", "-r", "--ignore-unmatch", "."]);
        if (res.code !== 0)
          return yield* mapGitFailure(res, "git_failed", "Failed to unstage all changes.");
        return;
      }
      const res = yield* runGit(repoRoot, ["restore", "--staged", "."]);
      if (res.code === 0) return;
      const fallback = yield* runGit(repoRoot, ["reset", "HEAD", "--", "."]);
      if (fallback.code !== 0)
        return yield* mapGitFailure(fallback, "git_failed", "Failed to unstage all changes.");
      return;
    }

    const paths = input.paths ?? [];
    if (paths.length === 0) return;
    const safePaths = yield* Effect.forEach(paths, (p) => assertSafeRepoRelativePath(repoRoot, p));

    if (!hasHead) {
      const res = yield* runGit(repoRoot, [
        "rm",
        "--cached",
        "-r",
        "--ignore-unmatch",
        "--",
        ...safePaths,
      ]);
      if (res.code !== 0)
        return yield* mapGitFailure(res, "git_failed", "Failed to unstage files.");
      return;
    }

    const res = yield* runGit(repoRoot, ["restore", "--staged", "--", ...safePaths]);
    if (res.code === 0) return;
    const fallback = yield* runGit(repoRoot, ["reset", "HEAD", "--", ...safePaths]);
    if (fallback.code !== 0)
      return yield* mapGitFailure(fallback, "git_failed", "Failed to unstage files.");
  }).pipe(Effect.ensuring(Effect.sync(() => invalidateRepoDiffCache(repoRoot))));
});

export const discardFiles = Effect.fn("SourceControlPanelService.discardFiles")(function* (
  input: ScmDiscardInput,
) {
  const repoRoot = yield* requireRepoRoot(input.cwd);
  invalidateRepoDiffCache(repoRoot);
  const includeUntracked = input.includeUntracked ?? true;

  // Re-read real git status to verify untracked vs tracked files before touching disk.
  const statusRes = yield* runGit(repoRoot, ["status", "--porcelain=v1", "-z", "-uall"]);
  if (statusRes.code !== 0) {
    return yield* mapGitFailure(statusRes, "git_failed", "Failed to inspect git status.");
  }
  const parsed = parsePorcelainV1ZStatus(statusRes.stdout);
  const untrackedSet = new Set(
    parsed.unstaged.filter((entry) => entry.status === "untracked").map((entry) => entry.path),
  );
  const trackedUnstagedSet = new Set(
    parsed.unstaged.filter((entry) => entry.status !== "untracked").map((entry) => entry.path),
  );

  const targetPaths = input.all
    ? parsed.unstaged.map((entry) => entry.path)
    : yield* Effect.forEach(input.paths ?? [], (p) => assertSafeRepoRelativePath(repoRoot, p));

  const trackedToRestore: string[] = [];
  const untrackedToRemove: string[] = [];

  for (const rel of targetPaths) {
    if (untrackedSet.has(rel)) {
      if (includeUntracked) untrackedToRemove.push(rel);
    } else if (trackedUnstagedSet.has(rel)) {
      trackedToRestore.push(rel);
    }
  }

  if (trackedToRestore.length > 0) {
    const res = yield* runGit(repoRoot, ["restore", "--worktree", "--", ...trackedToRestore]);
    if (res.code !== 0) {
      const fallback = yield* runGit(repoRoot, ["checkout", "--", ...trackedToRestore]);
      if (fallback.code !== 0) {
        return yield* mapGitFailure(fallback, "git_failed", "Failed to discard file changes.");
      }
    }
  }

  for (const rel of untrackedToRemove) {
    const safeRel = yield* assertSafeRepoRelativePath(repoRoot, rel);
    const absPath = NodePath.join(repoRoot, safeRel);
    yield* Effect.tryPromise({
      try: () => NodeFSP.rm(absPath, { recursive: true, force: true }),
      catch: (cause) =>
        new ScmPanelError({
          code: "git_failed",
          message:
            cause instanceof Error ? cause.message : `Failed to remove untracked file: ${safeRel}`,
        }),
    });
  }
  invalidateRepoDiffCache(repoRoot);
});

export const applyLineSelection = Effect.fn("SourceControlPanelService.applyLineSelection")(
  function* (input: ScmApplyLineSelectionInput) {
    const repoRoot = yield* requireRepoRoot(input.cwd);
    invalidateRepoDiffCache(repoRoot);
    const safePath = yield* assertSafeRepoRelativePath(repoRoot, input.path);

    const currentDiff = yield* getFileDiff({
      cwd: repoRoot,
      path: safePath,
      scope: input.scope,
    });

    if (currentDiff.isUntracked) {
      return yield* new ScmPanelError({
        code: "invalid_path",
        message:
          "Line-level operations are not supported on untracked files. Stage the whole file instead.",
      });
    }

    if (currentDiff.isBinary || currentDiff.isTooLarge) {
      return yield* new ScmPanelError({
        code: "invalid_path",
        message: "Line-level operations are unavailable for binary or very large files.",
      });
    }

    if (currentDiff.patchHash !== input.expectedPatchHash) {
      return yield* new ScmPanelError({
        code: "stale_diff",
        message: "File changed since diff was loaded. Refreshing latest diff.",
      });
    }

    const partial = buildPartialPatch({
      fullPatch: currentDiff.patch,
      selection: input.selection,
      viewMode: input.viewMode,
      action: input.action,
    });

    if (partial === null) {
      return yield* new ScmPanelError({
        code: "no_changes_selected",
        message: "Selected lines contain no changed lines.",
      });
    }

    const applyArgs =
      input.action === "stage"
        ? ["apply", "--cached", "--unidiff-zero", "--recount"]
        : input.action === "unstage"
          ? ["apply", "--cached", "--reverse", "--unidiff-zero", "--recount"]
          : ["apply", "--reverse", "--unidiff-zero", "--recount"];

    const res = yield* runGit(repoRoot, applyArgs, { stdin: partial.patch });
    if (res.code !== 0) {
      return yield* mapGitFailure(res, "git_failed", "Failed to apply selected line changes.");
    }
    invalidateRepoDiffCache(repoRoot);
  },
);

export const commitStaged = Effect.fn("SourceControlPanelService.commitStaged")(function* (
  input: ScmCommitStagedInput,
) {
  const repoRoot = yield* requireRepoRoot(input.cwd);
  invalidateRepoDiffCache(repoRoot);
  const hasHead = yield* checkHasHead(repoRoot);

  if (hasHead) {
    const quietRes = yield* runGit(repoRoot, ["diff", "--cached", "--quiet"]);
    if (quietRes.code === 0) {
      return yield* new ScmPanelError({
        code: "nothing_staged",
        message: "No staged changes to commit. Stage at least one file first.",
      });
    }
  } else {
    const statusRes = yield* runGit(repoRoot, ["status", "--porcelain=v1", "-z"]);
    if (statusRes.code !== 0) {
      return yield* mapGitFailure(statusRes, "git_failed", "Failed to check staged changes.");
    }
    const parsed = parsePorcelainV1ZStatus(statusRes.stdout);
    if (parsed.staged.length === 0) {
      return yield* new ScmPanelError({
        code: "nothing_staged",
        message: "No staged changes to commit. Stage at least one file first.",
      });
    }
  }

  const commitRes = yield* runGit(repoRoot, ["commit", "-F", "-"], {
    stdin: input.message,
    timeoutMs: COMMIT_GIT_TIMEOUT_MS,
  });
  if (commitRes.code !== 0) {
    return yield* mapGitFailure(commitRes, "commit_failed", "Git commit failed.");
  }

  const headRes = yield* runGit(repoRoot, ["log", "-1", "--format=%H%x00%s"]);
  const [commitSha = "", subject = input.message.split(/\r?\n/)[0] ?? ""] =
    headRes.code === 0 ? headRes.stdout.trim().split("\0") : [];

  invalidateRepoDiffCache(repoRoot);
  return {
    commitSha,
    subject,
  };
});

export const generateStagedCommitMessage = Effect.fn(
  "SourceControlPanelService.generateStagedCommitMessage",
)(function* (input: ScmGenerateCommitMessageInput) {
  const repoRoot = yield* requireRepoRoot(input.cwd);
  const hasHead = yield* checkHasHead(repoRoot);

  const diffBaseArgs = hasHead ? ["diff", "--cached"] : ["diff", "--cached", EMPTY_TREE_HASH];

  const [summaryRes, patchRes, branchRes] = yield* Effect.all([
    runGit(repoRoot, [...diffBaseArgs, "--stat"]),
    runGit(repoRoot, [...diffBaseArgs, "--no-ext-diff"]),
    runGit(repoRoot, ["symbolic-ref", "--short", "HEAD"]),
  ]);

  if (summaryRes.code !== 0 || patchRes.code !== 0) {
    return yield* new ScmPanelError({
      code: "git_failed",
      message: "Failed to read staged changes for commit message generation.",
    });
  }

  const stagedPatch = patchRes.stdout.trim();
  if (stagedPatch.length === 0) {
    return yield* new ScmPanelError({
      code: "nothing_staged",
      message: "Stage at least one change before generating a commit message.",
    });
  }

  const serverSettings = yield* ServerSettings.ServerSettingsService;
  const textGeneration = yield* TextGeneration.TextGeneration;
  const rawSettings = yield* serverSettings.getSettings.pipe(
    Effect.mapError(
      (cause) =>
        new ScmPanelError({
          code: "generation_failed",
          message: "Failed to read server settings.",
          detail: String(cause),
        }),
    ),
  );

  const modelSelection = rawSettings.textGenerationModelSelection;

  const generated = yield* textGeneration
    .generateCommitMessage({
      cwd: repoRoot,
      branch: branchRes.code === 0 ? branchRes.stdout.trim() || null : null,
      stagedSummary: summaryRes.stdout.slice(0, 8_000),
      stagedPatch: stagedPatch.slice(0, 50_000),
      modelSelection,
      ...(input.projectId ? { projectId: input.projectId } : {}),
    })
    .pipe(
      Effect.mapError(
        (err) =>
          new ScmPanelError({
            code: "generation_failed",
            message: err.detail || "Failed to generate commit message.",
          }),
      ),
    );

  const subject = generated.subject.trim();
  const body = generated.body.trim();
  const message = body.length > 0 ? `${subject}\n\n${body}` : subject;
  return { message };
});
