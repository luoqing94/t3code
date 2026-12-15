import type {
  EnvironmentId,
  ProjectId,
  ScmDiffScope,
  ScmFileDiffResult,
  ScmFileEntry,
  ScmLineAction,
  ScmLineSelectionRange,
  ScmStatusResult,
  ScopedThreadRef,
  ThreadId,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import { AsyncResult } from "effect/reactivity";
import { scopeProjectRef } from "@t3tools/client-runtime/environment";
import { threadRuntimeIsActive } from "@t3tools/client-runtime/state/shell";
import { workingTreeStatusRevision } from "@t3tools/client-runtime/state/revisionedQuery";
import { T, useGT } from "gt-react";
import { useEffect, useRef, useState } from "react";

import { useStableCallback } from "~/hooks/useStableCallback";
import { randomUUID } from "~/lib/utils";
import { useProject, useThreadShell } from "~/state/entities";
import { useEnvironmentQuery } from "~/state/query";
import { scmPanelEnvironment } from "~/state/sourceControlPanel";
import { useAtomCommand } from "~/state/use-atom-command";
import { vcsActionManager, vcsEnvironment } from "~/state/vcs";
import { Spinner } from "../ui/spinner";
import { SourceControlDiffView } from "./SourceControlDiffView";
import { type CommitErrorState, SourceControlSidebar } from "./SourceControlSidebar";

const DIFF_VIEW_MODE_STORAGE_KEY = "t3code.scmPanel.diffViewMode";
const DIFF_CACHE_MAX_ENTRIES = 50;

function readLruCache(
  cache: Map<string, ScmFileDiffResult>,
  key: string,
): ScmFileDiffResult | undefined {
  const entry = cache.get(key);
  if (!entry) return undefined;
  cache.delete(key);
  cache.set(key, entry);
  return entry;
}

function writeLruCache(
  cache: Map<string, ScmFileDiffResult>,
  key: string,
  value: ScmFileDiffResult,
): void {
  if (cache.has(key)) {
    cache.delete(key);
  }
  cache.set(key, value);
  while (cache.size > DIFF_CACHE_MAX_ENTRIES) {
    const oldest = cache.keys().next().value;
    if (oldest === undefined) break;
    cache.delete(oldest);
  }
}

function readInitialViewMode(): "split" | "unified" {
  try {
    const raw = window.localStorage.getItem(DIFF_VIEW_MODE_STORAGE_KEY);
    return raw === "unified" ? "unified" : "split";
  } catch {
    return "split";
  }
}

function readCommitDraft(cwd: string): string {
  try {
    return window.sessionStorage.getItem(`t3code.scmPanel.commitDraft:${cwd}`) ?? "";
  } catch {
    return "";
  }
}

function writeCommitDraft(cwd: string, value: string): void {
  try {
    const key = `t3code.scmPanel.commitDraft:${cwd}`;
    if (value.length === 0) {
      window.sessionStorage.removeItem(key);
    } else {
      window.sessionStorage.setItem(key, value);
    }
  } catch {
    // Ignore storage quota errors.
  }
}

function unwrapCommandResult<A, E>(result: AsyncResult.AsyncResult<A, E>): A {
  if (AsyncResult.isSuccess(result)) {
    return result.value;
  }
  if (AsyncResult.isFailure(result)) {
    throw Cause.squash(result.cause);
  }
  throw new Error("Command did not settle.");
}

function extractScmError(error: unknown, fallback: string): CommitErrorState {
  if (error && typeof error === "object") {
    const record = error as { message?: unknown; detail?: unknown };
    const message =
      typeof record.message === "string" && record.message.trim().length > 0
        ? record.message.trim()
        : fallback;
    const detail =
      typeof record.detail === "string" && record.detail.trim().length > 0
        ? record.detail.trim()
        : undefined;
    return { message, detail };
  }
  return { message: typeof error === "string" && error.trim().length > 0 ? error : fallback };
}

function extractScmErrorCode(error: unknown): string | null {
  if (error && typeof error === "object" && "code" in error) {
    const code = (error as { code?: unknown }).code;
    return typeof code === "string" ? code : null;
  }
  return null;
}

function toWorkspaceRelativePath(
  repoRoot: string | null,
  cwd: string,
  repoRelativePath: string,
): string | null {
  if (!repoRoot) return repoRelativePath;
  const normRoot = repoRoot.replace(/\\/g, "/").replace(/\/+$/, "");
  const normCwd = cwd.replace(/\\/g, "/").replace(/\/+$/, "");
  if (normRoot === normCwd) return repoRelativePath;
  const prefix = `${normRoot}/`;
  if (!normCwd.startsWith(prefix)) return repoRelativePath;
  const subDir = normCwd.slice(prefix.length);
  const subPrefix = `${subDir}/`;
  if (!repoRelativePath.startsWith(subPrefix)) return null;
  return repoRelativePath.slice(subPrefix.length);
}

function reconcileSelection(
  nextStatus: ScmStatusResult,
  current: { readonly file: ScmFileEntry; readonly scope: ScmDiffScope } | null,
): { readonly file: ScmFileEntry; readonly scope: ScmDiffScope } | null {
  if (current) {
    const currentList = current.scope === "staged" ? nextStatus.staged : nextStatus.unstaged;
    const stillThere = currentList.find((item) => item.path === current.file.path);
    if (stillThere) return { file: stillThere, scope: current.scope };
    if (currentList.length > 0) {
      return { file: currentList[0]!, scope: current.scope };
    }
  }
  if (nextStatus.unstaged.length > 0) {
    return { file: nextStatus.unstaged[0]!, scope: "unstaged" };
  }
  if (nextStatus.staged.length > 0) {
    return { file: nextStatus.staged[0]!, scope: "staged" };
  }
  return null;
}

export interface SourceControlPanelProps {
  readonly threadRef: ScopedThreadRef;
  readonly environmentId: EnvironmentId;
  readonly projectId?: ProjectId | undefined;
  readonly visible: boolean;
  readonly onOpenFile?: ((relativePath: string) => void) | undefined;
}

export default function SourceControlPanel(props: SourceControlPanelProps) {
  const thread = useThreadShell(props.threadRef);
  const resolvedProjectId = thread?.projectId ?? props.projectId ?? null;
  const project = useProject(
    resolvedProjectId !== null ? scopeProjectRef(props.environmentId, resolvedProjectId) : null,
  );
  const cwd = thread?.worktreePath ?? project?.workspaceRoot ?? null;
  const agentRunning = threadRuntimeIsActive(thread?.runtime);

  if (!cwd) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-xs text-muted-foreground">
        <T>Open a project thread to manage Git changes.</T>
      </div>
    );
  }

  return (
    <SourceControlPanelContent
      key={`${props.environmentId}:${cwd}`}
      cwd={cwd}
      environmentId={props.environmentId}
      threadId={thread?.id}
      projectId={project?.id}
      agentRunning={agentRunning}
      visible={props.visible}
      onOpenFile={props.onOpenFile}
    />
  );
}

interface SourceControlPanelContentProps {
  readonly cwd: string;
  readonly environmentId: EnvironmentId;
  readonly threadId: ThreadId | undefined;
  readonly projectId: ProjectId | undefined;
  readonly agentRunning: boolean;
  readonly visible: boolean;
  readonly onOpenFile: ((relativePath: string) => void) | undefined;
}

function SourceControlPanelContent(props: SourceControlPanelContentProps) {
  const { cwd } = props;
  const gt = useGT();

  const gitStatusQuery = useEnvironmentQuery(
    props.visible
      ? vcsEnvironment.status({
          environmentId: props.environmentId,
          input: { cwd },
        })
      : null,
  );
  const vcsRevision = workingTreeStatusRevision(gitStatusQuery.data);

  const runStatus = useAtomCommand(scmPanelEnvironment.status, { reportFailure: false });
  const runFileDiff = useAtomCommand(scmPanelEnvironment.fileDiff, { reportFailure: false });
  const runStage = useAtomCommand(scmPanelEnvironment.stage, { reportFailure: false });
  const runUnstage = useAtomCommand(scmPanelEnvironment.unstage, { reportFailure: false });
  const runDiscard = useAtomCommand(scmPanelEnvironment.discard, { reportFailure: false });
  const runApplyLineSelection = useAtomCommand(scmPanelEnvironment.applyLineSelection, {
    reportFailure: false,
  });
  const runGenerateCommitMessage = useAtomCommand(scmPanelEnvironment.generateCommitMessage, {
    reportFailure: false,
  });
  const runCommitStaged = useAtomCommand(scmPanelEnvironment.commitStaged, {
    reportFailure: false,
  });
  const runPull = useAtomCommand(vcsEnvironment.pull, { reportFailure: false });
  const runStackedAction = useAtomCommand(
    vcsActionManager.runStackedAction({ environmentId: props.environmentId, cwd }),
    { reportFailure: false },
  );

  const [status, setStatus] = useState<ScmStatusResult | null>(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<{
    readonly file: ScmFileEntry;
    readonly scope: ScmDiffScope;
  } | null>(null);

  const [diff, setDiff] = useState<ScmFileDiffResult | null>(null);
  const [diffLoading, setDiffLoading] = useState(false);
  const [diffError, setDiffError] = useState<string | null>(null);

  const [viewMode, setViewMode] = useState<"split" | "unified">(readInitialViewMode);
  const [commitMessage, setCommitMessage] = useState(() => readCommitDraft(cwd));
  const [busy, setBusy] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [generatingMessage, setGeneratingMessage] = useState(false);
  const [pushing, setPushing] = useState(false);
  const [pulling, setPulling] = useState(false);
  const [commitError, setCommitError] = useState<CommitErrorState | null>(null);

  const diffRequestIdRef = useRef(0);
  const statusRequestIdRef = useRef(0);
  const diffCacheRef = useRef(new Map<string, ScmFileDiffResult>());
  const latestHasHeadRef = useRef<boolean | undefined>(undefined);
  const latestSelectionRef = useRef<{
    readonly file: ScmFileEntry;
    readonly scope: ScmDiffScope;
  } | null>(null);

  const updateSelectedFile = (
    next: { readonly file: ScmFileEntry; readonly scope: ScmDiffScope } | null,
  ) => {
    latestSelectionRef.current = next;
    setSelectedFile(next);
  };

  const handleViewModeChange = (next: "split" | "unified") => {
    setViewMode(next);
    try {
      window.localStorage.setItem(DIFF_VIEW_MODE_STORAGE_KEY, next);
    } catch {
      // Ignore storage errors.
    }
  };

  const handleCommitMessageChange = (value: string) => {
    setCommitMessage(value);
    writeCommitDraft(cwd, value);
  };

  const loadDiffFor = async (
    file: ScmFileEntry,
    scope: ScmDiffScope,
    options?: { readonly force?: boolean; readonly hasHead?: boolean },
  ) => {
    const cacheKey = `${scope}:${file.path}:${file.oldPath ?? ""}`;
    const cached = options?.force ? undefined : readLruCache(diffCacheRef.current, cacheKey);
    const requestId = ++diffRequestIdRef.current;

    if (cached) {
      // Stale-while-revalidate: render cached diff immediately with 0ms latency,
      // then silently revalidate in the background so edits are never stale.
      setDiff(cached);
      setDiffError(null);
      setDiffLoading(false);
    } else {
      setDiffLoading(true);
      setDiffError(null);
    }

    const effectiveHasHead = options?.hasHead ?? latestHasHeadRef.current;

    try {
      const result = unwrapCommandResult(
        await runFileDiff({
          environmentId: props.environmentId,
          input: {
            cwd,
            path: file.path,
            scope,
            ...(file.oldPath ? { oldPath: file.oldPath } : {}),
            isUntracked: file.status === "untracked",
            ...(effectiveHasHead !== undefined ? { hasHead: effectiveHasHead } : {}),
          },
        }),
      );
      if (diffRequestIdRef.current !== requestId) return;
      writeLruCache(diffCacheRef.current, cacheKey, result);
      if (!cached || result.patchHash !== cached.patchHash) {
        setDiff(result);
      }
    } catch (err) {
      if (diffRequestIdRef.current !== requestId) return;
      // Preserve already-rendered cached diff on background revalidation error.
      if (!cached) {
        setDiff(null);
        setDiffError(extractScmError(err, gt`Failed to load diff.`).message);
      }
    } finally {
      if (diffRequestIdRef.current === requestId && !cached) {
        setDiffLoading(false);
      }
    }
  };

  const refreshAll = useStableCallback(async (_revision?: string | null) => {
    const requestId = ++statusRequestIdRef.current;
    setStatusLoading(true);
    setStatusError(null);
    try {
      const nextStatus = unwrapCommandResult(
        await runStatus({
          environmentId: props.environmentId,
          input: { cwd },
        }),
      );
      if (statusRequestIdRef.current !== requestId) return;
      diffCacheRef.current.clear();
      latestHasHeadRef.current = nextStatus.hasHead;
      setStatus(nextStatus);
      const nextSel = reconcileSelection(nextStatus, latestSelectionRef.current);
      updateSelectedFile(nextSel);
      if (nextSel) {
        await loadDiffFor(nextSel.file, nextSel.scope, {
          force: true,
          hasHead: nextStatus.hasHead,
        });
      } else {
        setDiff(null);
        setDiffError(null);
      }
    } catch (err) {
      if (statusRequestIdRef.current !== requestId) return;
      setStatusError(extractScmError(err, gt`Failed to read Git status.`).message);
    } finally {
      if (statusRequestIdRef.current === requestId) {
        setStatusLoading(false);
      }
    }
  });

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- fetch git status and file diff from server when panel becomes visible or VCS revision advances
  useEffect(() => {
    if (!props.visible) return;
    const timer = window.setTimeout(() => {
      void refreshAll(vcsRevision);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [props.visible, refreshAll, vcsRevision]);

  const handleSelectFile = (file: ScmFileEntry, scope: ScmDiffScope) => {
    updateSelectedFile({ file, scope });
    void loadDiffFor(file, scope);
  };

  const runMutation = async (fn: () => Promise<void>, fallbackMessage: string) => {
    if (busy) return;
    setBusy(true);
    setCommitError(null);
    try {
      await fn();
      await refreshAll();
    } catch (err) {
      const code = extractScmErrorCode(err);
      setCommitError(extractScmError(err, fallbackMessage));
      if (code === "stale_diff") {
        await refreshAll();
      }
    } finally {
      setBusy(false);
    }
  };

  const handleStageFiles = (paths: string[]) => {
    if (paths.length === 0) return;
    void runMutation(
      async () => {
        unwrapCommandResult(
          await runStage({ environmentId: props.environmentId, input: { cwd, paths } }),
        );
      },
      gt`Failed to stage files.`,
    );
  };

  const handleStageAll = () => {
    void runMutation(
      async () => {
        unwrapCommandResult(
          await runStage({ environmentId: props.environmentId, input: { cwd, all: true } }),
        );
      },
      gt`Failed to stage all changes.`,
    );
  };

  const handleUnstageFiles = (paths: string[]) => {
    if (paths.length === 0) return;
    void runMutation(
      async () => {
        unwrapCommandResult(
          await runUnstage({ environmentId: props.environmentId, input: { cwd, paths } }),
        );
      },
      gt`Failed to unstage files.`,
    );
  };

  const handleUnstageAll = () => {
    void runMutation(
      async () => {
        unwrapCommandResult(
          await runUnstage({ environmentId: props.environmentId, input: { cwd, all: true } }),
        );
      },
      gt`Failed to unstage all changes.`,
    );
  };

  const handleDiscardFiles = (paths: string[], includeUntracked: boolean) => {
    if (paths.length === 0) return;
    void runMutation(
      async () => {
        unwrapCommandResult(
          await runDiscard({
            environmentId: props.environmentId,
            input: { cwd, paths, includeUntracked },
          }),
        );
      },
      gt`Failed to discard changes.`,
    );
  };

  const handleDiscardAll = () => {
    void runMutation(
      async () => {
        unwrapCommandResult(
          await runDiscard({
            environmentId: props.environmentId,
            input: { cwd, all: true, includeUntracked: true },
          }),
        );
      },
      gt`Failed to discard all changes.`,
    );
  };

  const handleApplyLineAction = async (input: {
    readonly action: ScmLineAction;
    readonly selection: ScmLineSelectionRange;
  }) => {
    if (!selectedFile || !diff) return;
    await runMutation(
      async () => {
        unwrapCommandResult(
          await runApplyLineSelection({
            environmentId: props.environmentId,
            input: {
              cwd,
              path: selectedFile.file.path,
              scope: selectedFile.scope,
              action: input.action,
              viewMode,
              selection: input.selection,
              expectedPatchHash: diff.patchHash,
            },
          }),
        );
      },
      gt`Failed to apply selected line changes.`,
    );
  };

  const handleGenerateCommitMessage = async () => {
    setGeneratingMessage(true);
    setCommitError(null);
    try {
      const result = unwrapCommandResult(
        await runGenerateCommitMessage({
          environmentId: props.environmentId,
          input: {
            cwd,
            ...(props.threadId ? { threadId: props.threadId } : {}),
            ...(props.projectId ? { projectId: props.projectId } : {}),
          },
        }),
      );
      handleCommitMessageChange(result.message);
    } catch (err) {
      setCommitError(extractScmError(err, gt`Failed to generate commit message.`));
    } finally {
      setGeneratingMessage(false);
    }
  };

  const handleCommitStaged = async () => {
    const trimmed = commitMessage.trim();
    if (trimmed.length === 0) return;
    setCommitting(true);
    setCommitError(null);
    try {
      unwrapCommandResult(
        await runCommitStaged({
          environmentId: props.environmentId,
          input: { cwd, message: trimmed },
        }),
      );
      handleCommitMessageChange("");
      await refreshAll();
    } catch (err) {
      // Preserve commit message on failure (e.g. pre-commit hook failure).
      setCommitError(extractScmError(err, gt`Git commit failed.`));
    } finally {
      setCommitting(false);
    }
  };

  const handlePush = async () => {
    setPushing(true);
    setCommitError(null);
    try {
      unwrapCommandResult(
        await runStackedAction({
          actionId: randomUUID(),
          action: "push",
          ...(props.threadId ? { threadId: props.threadId } : {}),
          ...(props.projectId ? { projectId: props.projectId } : {}),
        }),
      );
      await refreshAll();
    } catch (err) {
      setCommitError(extractScmError(err, gt`Failed to push changes.`));
    } finally {
      setPushing(false);
    }
  };

  const handlePull = async () => {
    setPulling(true);
    setCommitError(null);
    try {
      unwrapCommandResult(
        await runPull({
          environmentId: props.environmentId,
          input: { cwd },
        }),
      );
      await refreshAll();
    } catch (err) {
      setCommitError(extractScmError(err, gt`Failed to pull changes.`));
    } finally {
      setPulling(false);
    }
  };

  if (statusLoading && status === null) {
    return (
      <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
        <Spinner className="size-4" />
        <T>Loading Git status...</T>
      </div>
    );
  }

  if (statusError && status === null) {
    return <div className="p-4 text-xs text-destructive">{statusError}</div>;
  }

  if (status && !status.isRepo) {
    return (
      <div className="flex h-full items-center justify-center p-6 text-center text-xs text-muted-foreground">
        <T>This folder is not a Git repository.</T>
      </div>
    );
  }

  if (!status) {
    return null;
  }

  const selectedWorkspaceRelPath =
    selectedFile !== null
      ? toWorkspaceRelativePath(status.repoRoot, cwd, selectedFile.file.path)
      : null;

  return (
    <div className="flex h-full min-h-0 min-w-0 overflow-hidden bg-background">
      {/* Left: Diff viewer (kept mounted across file switches to avoid WebComponent/WorkerPool remount jank) */}
      <SourceControlDiffView
        file={selectedFile?.file ?? null}
        scope={selectedFile?.scope ?? "unstaged"}
        diff={diff}
        loading={diffLoading}
        error={diffError}
        busy={busy || committing}
        viewMode={viewMode}
        onViewModeChange={handleViewModeChange}
        onApplyLineAction={handleApplyLineAction}
        onStageWholeFile={() => {
          if (selectedFile) handleStageFiles([selectedFile.file.path]);
        }}
        onUnstageWholeFile={() => {
          if (selectedFile) {
            handleUnstageFiles(
              selectedFile.file.oldPath
                ? [selectedFile.file.oldPath, selectedFile.file.path]
                : [selectedFile.file.path],
            );
          }
        }}
        onDiscardWholeFile={() => {
          if (selectedFile) {
            handleDiscardFiles([selectedFile.file.path], selectedFile.file.status === "untracked");
          }
        }}
        onOpenFile={
          props.onOpenFile && selectedWorkspaceRelPath !== null
            ? () => props.onOpenFile?.(selectedWorkspaceRelPath)
            : undefined
        }
      />

      {/* Right: Commit box + Staged / Changes lists */}
      <SourceControlSidebar
        status={status}
        selectedFilePath={selectedFile?.file.path ?? null}
        selectedScope={selectedFile?.scope ?? "unstaged"}
        commitMessage={commitMessage}
        onCommitMessageChange={handleCommitMessageChange}
        busy={busy}
        committing={committing}
        generatingMessage={generatingMessage}
        pushing={pushing}
        pulling={pulling}
        refreshing={statusLoading}
        agentRunning={props.agentRunning}
        commitError={commitError}
        onDismissCommitError={() => setCommitError(null)}
        onSelectFile={handleSelectFile}
        onStageFiles={handleStageFiles}
        onStageAll={handleStageAll}
        onUnstageFiles={handleUnstageFiles}
        onUnstageAll={handleUnstageAll}
        onDiscardFiles={handleDiscardFiles}
        onDiscardAll={handleDiscardAll}
        onCommitStaged={() => void handleCommitStaged()}
        onGenerateCommitMessage={() => void handleGenerateCommitMessage()}
        onPush={() => void handlePush()}
        onPull={() => void handlePull()}
        onRefresh={() => void refreshAll()}
      />
    </div>
  );
}
