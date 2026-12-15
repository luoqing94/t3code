import type {
  ScmDiffScope,
  ScmFileEntry,
  ScmFileStatusKind,
  ScmStatusResult,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import {
  ArrowDown,
  ArrowUp,
  Bot,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  FileText,
  Folder,
  FolderOpen,
  FolderTree,
  List,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { observeResize } from "~/lib/observeResize";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { Spinner } from "../ui/spinner";
import {
  buildScmFlatRows,
  type ScmFlatRow,
  type ScmSectionRow,
  type ScmSidebarViewMode,
} from "./sourceControlFileTree";

const SIDEBAR_VIEW_MODE_STORAGE_KEY = "t3code.scmPanel.sidebarViewMode";
const SIDEBAR_WIDTH_STORAGE_KEY = "t3code.scmPanel.sidebarWidth";

const SIDEBAR_DEFAULT_WIDTH = 296;
const SIDEBAR_MIN_WIDTH = 220;
const SIDEBAR_MAX_WIDTH = 520;

const ROW_HEIGHT = 26;
const VIRTUAL_OVERSCAN = 10;
const TREE_INDENT_STEP = 10;
const TREE_INDENT_MAX = 60;

function readInitialSidebarViewMode(): ScmSidebarViewMode {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_VIEW_MODE_STORAGE_KEY);
    return raw === "list" ? "list" : "tree";
  } catch {
    return "tree";
  }
}

function writeSidebarViewMode(mode: ScmSidebarViewMode): void {
  try {
    window.localStorage.setItem(SIDEBAR_VIEW_MODE_STORAGE_KEY, mode);
  } catch {
    // Ignore storage errors.
  }
}

function clampSidebarWidth(width: number): number {
  return Math.max(SIDEBAR_MIN_WIDTH, Math.min(SIDEBAR_MAX_WIDTH, Math.round(width)));
}

function readInitialSidebarWidth(): number {
  try {
    const raw = window.localStorage.getItem(SIDEBAR_WIDTH_STORAGE_KEY);
    if (!raw) return SIDEBAR_DEFAULT_WIDTH;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? clampSidebarWidth(parsed) : SIDEBAR_DEFAULT_WIDTH;
  } catch {
    return SIDEBAR_DEFAULT_WIDTH;
  }
}

function writeSidebarWidth(width: number): void {
  try {
    window.localStorage.setItem(SIDEBAR_WIDTH_STORAGE_KEY, String(clampSidebarWidth(width)));
  } catch {
    // Ignore storage errors.
  }
}

function statusBadge(status: ScmFileStatusKind): { label: string; className: string } {
  switch (status) {
    case "added":
      return { label: "A", className: "text-diff-addition" };
    case "deleted":
      return { label: "D", className: "text-diff-deletion" };
    case "renamed":
      return { label: "R", className: "text-info" };
    case "copied":
      return { label: "C", className: "text-info" };
    case "untracked":
      return { label: "U", className: "text-diff-addition" };
    case "unmerged":
      return { label: "!", className: "text-destructive font-bold" };
    default:
      return { label: "M", className: "text-warning" };
  }
}

export interface CommitErrorState {
  readonly message: string;
  readonly detail?: string | undefined;
}

export interface SourceControlSidebarProps {
  readonly status: ScmStatusResult;
  readonly selectedFilePath: string | null;
  readonly selectedScope: ScmDiffScope;
  readonly commitMessage: string;
  readonly onCommitMessageChange: (value: string) => void;
  readonly busy: boolean;
  readonly committing: boolean;
  readonly generatingMessage: boolean;
  readonly pushing: boolean;
  readonly pulling: boolean;
  readonly refreshing: boolean;
  readonly agentRunning: boolean;
  readonly commitError: CommitErrorState | null;
  readonly onDismissCommitError: () => void;
  readonly onSelectFile: (file: ScmFileEntry, scope: ScmDiffScope) => void;
  readonly onStageFiles: (paths: string[]) => void;
  readonly onStageAll: () => void;
  readonly onUnstageFiles: (paths: string[]) => void;
  readonly onUnstageAll: () => void;
  readonly onDiscardFiles: (paths: string[], includeUntracked: boolean) => void;
  readonly onDiscardAll: () => void;
  readonly onCommitStaged: () => void;
  readonly onGenerateCommitMessage: () => void;
  readonly onPush: () => void;
  readonly onPull: () => void;
  readonly onRefresh: () => void;
}

type PendingDiscardTarget =
  | { readonly kind: "single"; readonly file: ScmFileEntry }
  | { readonly kind: "all"; readonly count: number; readonly hasUntracked: boolean };

export function SourceControlSidebar(props: SourceControlSidebarProps) {
  const gt = useGT();
  const [stagedExpanded, setStagedExpanded] = useState(true);
  const [unstagedExpanded, setUnstagedExpanded] = useState(true);
  const [viewMode, setViewMode] = useState<ScmSidebarViewMode>(readInitialSidebarViewMode);
  const [collapsedDirs, setCollapsedDirs] = useState<ReadonlySet<string>>(() => new Set());
  const [errorExpanded, setErrorExpanded] = useState(false);
  const [pendingDiscard, setPendingDiscard] = useState<PendingDiscardTarget | null>(null);

  // Resizable sidebar width
  const [sidebarWidth, setSidebarWidth] = useState<number>(readInitialSidebarWidth);
  const [resizing, setResizing] = useState(false);
  const resizeStateRef = useRef<{ startX: number; startWidth: number } | null>(null);

  // Virtualized scroll list state
  const listContainerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(480);

  const stagedCount = props.status.staged.length;
  const unstagedCount = props.status.unstaged.length;
  const hasAnyChanges = stagedCount > 0 || unstagedCount > 0;
  const canCommit =
    stagedCount > 0 && props.commitMessage.trim().length > 0 && !props.busy && !props.committing;

  const flatRows = hasAnyChanges
    ? buildScmFlatRows({
        staged: props.status.staged,
        unstaged: props.status.unstaged,
        viewMode,
        stagedExpanded,
        unstagedExpanded,
        collapsedDirs,
      })
    : [];

  // Observe list container height for accurate virtualization across tab/panel resizes.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- track scroll container height via shared observeResize
  useEffect(() => {
    if (!hasAnyChanges) return;
    const el = listContainerRef.current;
    if (!el) return;
    const syncHeight = () => {
      if (el.clientHeight > 0) {
        setViewportHeight(el.clientHeight);
      }
    };
    syncHeight();
    return observeResize(el, syncHeight);
  }, [hasAnyChanges]);

  // Auto-scroll selected file into view when selection changes outside the current viewport.
  const selectedKey = props.selectedFilePath
    ? `${props.selectedScope}:file:${props.selectedFilePath}`
    : null;
  const lastScrolledKeyRef = useRef<string | null>(null);

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- scroll newly selected virtualized row into view when off-screen
  useEffect(() => {
    if (!selectedKey || selectedKey === lastScrolledKeyRef.current) return;
    lastScrolledKeyRef.current = selectedKey;
    const el = listContainerRef.current;
    if (!el) return;
    const idx = flatRows.findIndex((row) => row.key === selectedKey);
    if (idx < 0) return;
    const rowTop = idx * ROW_HEIGHT;
    const rowBottom = rowTop + ROW_HEIGHT;
    const viewTop = el.scrollTop + ROW_HEIGHT; // account for optional sticky section header
    const viewBottom = el.scrollTop + el.clientHeight;
    if (rowTop < viewTop) {
      el.scrollTop = Math.max(0, rowTop - ROW_HEIGHT);
      setScrollTop(el.scrollTop);
    } else if (rowBottom > viewBottom) {
      el.scrollTop = Math.max(0, rowBottom - el.clientHeight);
      setScrollTop(el.scrollTop);
    }
  }, [selectedKey, flatRows]);

  const totalHeight = flatRows.length * ROW_HEIGHT;
  const maxScrollTop = Math.max(0, totalHeight - viewportHeight);
  const effectiveScrollTop = Math.min(scrollTop, maxScrollTop);

  const visibleStartIdx = Math.max(
    0,
    Math.floor(effectiveScrollTop / ROW_HEIGHT) - VIRTUAL_OVERSCAN,
  );
  const visibleEndIdx = Math.min(
    flatRows.length,
    Math.ceil((effectiveScrollTop + viewportHeight) / ROW_HEIGHT) + VIRTUAL_OVERSCAN,
  );
  const visibleRows = flatRows.slice(visibleStartIdx, visibleEndIdx);

  // Determine sticky section header when scrolled past a section row.
  const stickySectionRow: ScmSectionRow | null = (() => {
    if (flatRows.length === 0 || effectiveScrollTop <= 0) return null;
    const topIdx = Math.min(flatRows.length - 1, Math.floor(effectiveScrollTop / ROW_HEIGHT));
    for (let i = topIdx; i >= 0; i -= 1) {
      const row = flatRows[i];
      if (row && row.kind === "section") {
        // Avoid duplicating the section row when it is already right at the top.
        if (i === topIdx && effectiveScrollTop === i * ROW_HEIGHT) {
          return null;
        }
        return row;
      }
    }
    return null;
  })();

  const toggleViewMode = () => {
    const next: ScmSidebarViewMode = viewMode === "tree" ? "list" : "tree";
    setViewMode(next);
    writeSidebarViewMode(next);
  };

  const toggleDir = (dirKey: string) => {
    setCollapsedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirKey)) {
        next.delete(dirKey);
      } else {
        next.add(dirKey);
      }
      return next;
    });
  };

  const handleCommitKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && canCommit) {
      event.preventDefault();
      props.onCommitStaged();
    }
  };

  const handleResizePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    resizeStateRef.current = { startX: event.clientX, startWidth: sidebarWidth };
    setResizing(true);
  };

  const handleResizePointerMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = resizeStateRef.current;
    if (!state) return;
    // Sidebar is on the right edge: dragging left increases width.
    const delta = state.startX - event.clientX;
    setSidebarWidth(clampSidebarWidth(state.startWidth + delta));
  };

  const handleResizePointerUp = (event: React.PointerEvent<HTMLDivElement>) => {
    const state = resizeStateRef.current;
    if (!state) return;
    resizeStateRef.current = null;
    setResizing(false);
    const delta = state.startX - event.clientX;
    const finalWidth = clampSidebarWidth(state.startWidth + delta);
    setSidebarWidth(finalWidth);
    writeSidebarWidth(finalWidth);
  };

  const renderSectionRow = (row: ScmSectionRow, isSticky: boolean) => {
    const isStaged = row.scope === "staged";
    const toggleExpanded = () => {
      if (isStaged) {
        setStagedExpanded((prev) => !prev);
      } else {
        setUnstagedExpanded((prev) => !prev);
      }
    };
    return (
      <div
        className={cn(
          "group flex h-[26px] items-center justify-between px-2 hover:bg-accent/40",
          isSticky && "border-b border-border/50 bg-background/95 backdrop-blur-xs",
        )}
      >
        <button
          type="button"
          className="flex min-w-0 flex-1 items-center gap-1 text-left text-2xs font-semibold uppercase tracking-wide text-muted-foreground"
          onClick={toggleExpanded}
        >
          {row.expanded ? (
            <ChevronDown className="size-3 shrink-0" />
          ) : (
            <ChevronRight className="size-3 shrink-0" />
          )}
          <span className="truncate">{isStaged ? <T>Staged Changes</T> : <T>Changes</T>}</span>
          <span className="ml-1 rounded-full bg-muted px-1.5 py-0 text-2xs tabular-nums text-foreground/80">
            {row.count}
          </span>
        </button>
        {isStaged ? (
          row.count > 0 ? (
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={props.busy}
              aria-label={gt`Unstage all changes`}
              onClick={props.onUnstageAll}
            >
              <Minus className="size-3" />
            </Button>
          ) : null
        ) : row.count > 0 ? (
          <div className="flex shrink-0 items-center gap-0.5">
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={props.busy}
              aria-label={gt`Discard all changes`}
              onClick={() =>
                setPendingDiscard({
                  kind: "all",
                  count: unstagedCount,
                  hasUntracked: props.status.unstaged.some((f) => f.status === "untracked"),
                })
              }
            >
              <RotateCcw className="size-3" />
            </Button>
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={props.busy}
              aria-label={gt`Stage all changes`}
              onClick={props.onStageAll}
            >
              <Plus className="size-3" />
            </Button>
          </div>
        ) : null}
      </div>
    );
  };

  const renderFlatRow = (row: ScmFlatRow) => {
    if (row.kind === "section") {
      return renderSectionRow(row, false);
    }

    if (row.kind === "dir") {
      const indentPx = Math.min(row.depth * TREE_INDENT_STEP, TREE_INDENT_MAX);
      const isStaged = row.scope === "staged";
      return (
        <div
          className="group relative flex h-[26px] items-center rounded-md px-1.5 text-xs text-foreground/80 hover:bg-accent/50"
          style={{ paddingLeft: `${6 + indentPx}px` }}
        >
          <SharedTooltipTrigger
            label={row.dirPath}
            side="left"
            render={
              <button
                type="button"
                className="flex min-w-0 flex-1 items-center gap-1 text-left"
                onClick={() => toggleDir(row.key)}
              />
            }
          >
            {row.expanded ? (
              <ChevronDown className="size-3 shrink-0 text-muted-foreground" />
            ) : (
              <ChevronRight className="size-3 shrink-0 text-muted-foreground" />
            )}
            {row.expanded ? (
              <FolderOpen className="size-3.5 shrink-0 text-muted-foreground/80" />
            ) : (
              <Folder className="size-3.5 shrink-0 text-muted-foreground/80" />
            )}
            <span className="min-w-0 flex-1 truncate text-foreground/90">{row.label}</span>
          </SharedTooltipTrigger>
          <span className="ml-1 shrink-0 text-2xs tabular-nums text-muted-foreground/70 group-hover:invisible">
            {row.fileCount}
          </span>
          {/* Lossless folder-level Stage / Unstage only (intentionally no folder-level Discard) */}
          <div className="pointer-events-none absolute right-1 top-1/2 hidden -translate-y-1/2 items-center rounded bg-popover pl-1 shadow-xs group-hover:pointer-events-auto group-hover:flex">
            {isStaged ? (
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={props.busy}
                aria-label={gt`Unstage folder`}
                onClick={() => props.onUnstageFiles([...row.actionPaths])}
              >
                <Minus className="size-3" />
              </Button>
            ) : (
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={props.busy}
                aria-label={gt`Stage folder`}
                onClick={() => props.onStageFiles([...row.actionPaths])}
              >
                <Plus className="size-3" />
              </Button>
            )}
          </div>
        </div>
      );
    }

    // File row
    const badge = statusBadge(row.file.status);
    const active = props.selectedScope === row.scope && props.selectedFilePath === row.file.path;
    const isStaged = row.scope === "staged";
    const indentPx =
      viewMode === "tree" ? Math.min(row.depth * TREE_INDENT_STEP, TREE_INDENT_MAX) : 0;

    return (
      <div
        className={cn(
          "group relative flex h-[26px] items-center rounded-md px-1.5 text-xs",
          active ? "bg-accent text-accent-foreground" : "text-foreground/85 hover:bg-accent/50",
        )}
        style={{ paddingLeft: `${6 + indentPx}px` }}
      >
        <SharedTooltipTrigger
          label={row.file.path}
          side="left"
          render={
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
              onClick={() => props.onSelectFile(row.file, row.scope)}
            />
          }
        >
          {viewMode === "tree" ? (
            <>
              <FileText className="size-3.5 shrink-0 text-muted-foreground/75" />
              <span className="min-w-0 flex-1 truncate font-medium text-foreground">
                {row.fileName}
              </span>
            </>
          ) : (
            <span className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden">
              <span className="max-w-full shrink-0 truncate font-medium text-foreground">
                {row.fileName}
              </span>
              {row.dirName ? (
                <span className="min-w-0 flex-1 truncate text-2xs text-muted-foreground/70">
                  {row.dirName}
                </span>
              ) : null}
            </span>
          )}
        </SharedTooltipTrigger>

        {/* Status badge on the right (VS Code convention) */}
        <span
          className={cn(
            "ml-1.5 w-3.5 shrink-0 text-right font-mono text-2xs group-hover:invisible",
            badge.className,
          )}
        >
          {badge.label}
        </span>

        {/* Opaque overlay action buttons on hover: zero layout shift, no text bleed-through */}
        <div
          className={cn(
            "pointer-events-none absolute right-1 top-1/2 hidden -translate-y-1/2 items-center gap-0.5 rounded pl-1 shadow-xs group-hover:pointer-events-auto group-hover:flex",
            active ? "bg-accent" : "bg-popover",
          )}
        >
          {isStaged ? (
            <Button
              size="icon-xs"
              variant="ghost"
              disabled={props.busy}
              aria-label={gt`Unstage file`}
              onClick={() =>
                props.onUnstageFiles(
                  row.file.oldPath ? [row.file.oldPath, row.file.path] : [row.file.path],
                )
              }
            >
              <Minus className="size-3" />
            </Button>
          ) : (
            <>
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={props.busy}
                aria-label={
                  row.file.status === "untracked" ? gt`Delete untracked file` : gt`Discard changes`
                }
                onClick={() => setPendingDiscard({ kind: "single", file: row.file })}
              >
                <RotateCcw className="size-3" />
              </Button>
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={props.busy}
                aria-label={gt`Stage file`}
                onClick={() => props.onStageFiles([row.file.path])}
              >
                <Plus className="size-3" />
              </Button>
            </>
          )}
        </div>
      </div>
    );
  };

  return (
    <aside
      className={cn(
        "relative flex h-full shrink-0 flex-col border-l border-border/60 bg-card/20",
        resizing && "select-none",
      )}
      style={{ width: `${sidebarWidth}px` }}
    >
      {/* Left resize handle */}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={gt`Resize source control sidebar`}
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
        onPointerCancel={handleResizePointerUp}
        className={cn(
          "absolute inset-y-0 -left-1 z-20 w-2 cursor-col-resize transition-colors",
          resizing ? "bg-primary/40" : "hover:bg-primary/25",
        )}
      />

      {/* Top branch + view mode + refresh + push/pull bar */}
      <div className="flex h-9 shrink-0 items-center justify-between gap-1.5 border-b border-border/60 px-2.5">
        <span className="min-w-0 truncate font-mono text-2xs font-medium text-foreground/90">
          {props.status.branch ?? <T>Detached HEAD</T>}
        </span>
        <div className="flex shrink-0 items-center gap-0.5">
          {props.status.hasUpstream && props.status.behindCount > 0 ? (
            <Button
              size="xs"
              variant="ghost"
              disabled={props.pulling || props.busy}
              aria-label={gt`Pull from remote`}
              onClick={props.onPull}
            >
              {props.pulling ? <Spinner className="size-3" /> : <ArrowDown className="size-3" />}
              <span className="tabular-nums">{props.status.behindCount}</span>
            </Button>
          ) : null}
          <Button
            size="xs"
            variant="ghost"
            disabled={props.pushing || props.busy || (!props.status.hasHead && stagedCount === 0)}
            aria-label={gt`Push to remote`}
            onClick={props.onPush}
          >
            {props.pushing ? <Spinner className="size-3" /> : <ArrowUp className="size-3" />}
            {props.status.aheadCount > 0 ? (
              <span className="tabular-nums">{props.status.aheadCount}</span>
            ) : null}
          </Button>
          <SharedTooltipTrigger
            label={viewMode === "tree" ? gt`View as List` : gt`View as Tree`}
            render={
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={viewMode === "tree" ? gt`Switch to list view` : gt`Switch to tree view`}
                onClick={toggleViewMode}
              />
            }
          >
            {viewMode === "tree" ? <List className="size-3" /> : <FolderTree className="size-3" />}
          </SharedTooltipTrigger>
          <Button
            size="icon-xs"
            variant="ghost"
            disabled={props.refreshing}
            aria-label={gt`Refresh Git status`}
            onClick={props.onRefresh}
          >
            <RefreshCw className={cn("size-3", props.refreshing && "animate-spin")} />
          </Button>
        </div>
      </div>

      {/* Commit box */}
      <div className="shrink-0 space-y-2 border-b border-border/60 p-2.5">
        <div className="relative">
          <textarea
            value={props.commitMessage}
            onChange={(event) => props.onCommitMessageChange(event.target.value)}
            onKeyDown={handleCommitKeyDown}
            rows={3}
            placeholder={
              stagedCount > 0
                ? gt`Commit message (Ctrl+Enter to commit)`
                : gt`Stage changes first, then enter commit message...`
            }
            className="w-full resize-none rounded-md border border-input bg-background px-2.5 py-1.5 pr-8 text-xs text-foreground placeholder:text-muted-foreground/70 focus:border-ring focus:outline-none"
          />
          <Button
            size="icon-xs"
            variant="ghost"
            className="absolute right-1.5 top-1.5"
            disabled={stagedCount === 0 || props.generatingMessage || props.committing}
            aria-label={gt`Generate commit message from staged changes`}
            onClick={props.onGenerateCommitMessage}
          >
            {props.generatingMessage ? (
              <Spinner className="size-3.5" />
            ) : (
              <Bot className="size-3.5" />
            )}
          </Button>
        </div>

        <Button
          size="sm"
          variant="default"
          className="w-full"
          disabled={!canCommit}
          onClick={props.onCommitStaged}
        >
          {props.committing ? (
            <>
              <Spinner className="size-3.5" />
              <T>Committing...</T>
            </>
          ) : (
            <>
              <Check className="size-3.5" />
              {stagedCount > 0 ? (
                <span>{gt`Commit staged (${{ count: stagedCount }})`}</span>
              ) : (
                <T>Commit staged</T>
              )}
            </>
          )}
        </Button>

        {props.agentRunning ? (
          <p className="text-2xs text-warning">
            <T>Agent is currently running in this workspace.</T>
          </p>
        ) : null}

        {props.commitError ? (
          <div className="rounded-md border border-destructive/40 bg-destructive/10 p-2 text-2xs text-destructive">
            <div className="flex items-start justify-between gap-1.5">
              <span className="min-w-0 flex-1 break-words font-medium">
                {props.commitError.message}
              </span>
              <button
                type="button"
                className="shrink-0 rounded p-0.5 hover:bg-destructive/15"
                aria-label={gt`Dismiss error`}
                onClick={props.onDismissCommitError}
              >
                <X className="size-3" />
              </button>
            </div>
            {props.commitError.detail ? (
              <div className="mt-1.5">
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="underline hover:opacity-80"
                    onClick={() => setErrorExpanded((prev) => !prev)}
                  >
                    {errorExpanded ? <T>Hide output</T> : <T>Show command output</T>}
                  </button>
                  <button
                    type="button"
                    className="inline-flex items-center gap-0.5 underline hover:opacity-80"
                    onClick={() => void navigator.clipboard?.writeText(props.commitError!.detail!)}
                  >
                    <Copy className="size-2.5" />
                    <T>Copy</T>
                  </button>
                </div>
                {errorExpanded ? (
                  <pre className="mt-1.5 max-h-40 overflow-auto whitespace-pre-wrap break-all rounded bg-background/80 p-1.5 font-mono text-2xs text-foreground/90">
                    {props.commitError.detail}
                  </pre>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      {/* Virtualized Staged + Changes list */}
      {hasAnyChanges ? (
        <div className="relative min-h-0 flex-1 overflow-hidden">
          {stickySectionRow ? (
            <div className="absolute inset-x-0 top-0 z-10 px-1">
              {renderSectionRow(stickySectionRow, true)}
            </div>
          ) : null}
          <div
            ref={listContainerRef}
            className="h-full overflow-y-auto px-1"
            onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
          >
            <div className="relative" style={{ height: `${totalHeight}px` }}>
              {visibleRows.map((row, offset) => {
                const index = visibleStartIdx + offset;
                return (
                  <div
                    key={row.key}
                    className="absolute inset-x-0"
                    style={{ top: `${index * ROW_HEIGHT}px`, height: `${ROW_HEIGHT}px` }}
                  >
                    {renderFlatRow(row)}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 items-center justify-center px-3 py-8 text-center text-xs text-muted-foreground">
          <T>Working tree clean.</T>
        </div>
      )}

      {/* Discard confirmation dialog */}
      <Dialog
        open={pendingDiscard !== null}
        onOpenChange={(open) => {
          if (!open) setPendingDiscard(null);
        }}
      >
        <DialogPopup className="max-w-md">
          <DialogHeader>
            <DialogTitle>
              {pendingDiscard?.kind === "single" && pendingDiscard.file.status === "untracked" ? (
                <T>Delete untracked file?</T>
              ) : (
                <T>Discard changes?</T>
              )}
            </DialogTitle>
            <DialogDescription>
              {pendingDiscard?.kind === "single" ? (
                pendingDiscard.file.status === "untracked" ? (
                  <span>
                    {gt`This will permanently delete ${{ path: pendingDiscard.file.path }}. This cannot be undone.`}
                  </span>
                ) : (
                  <span>
                    {gt`This will discard all unstaged changes in ${{ path: pendingDiscard.file.path }}. This cannot be undone.`}
                  </span>
                )
              ) : pendingDiscard?.kind === "all" ? (
                pendingDiscard.hasUntracked ? (
                  <span>
                    {gt`This will discard all ${{ count: pendingDiscard.count }} unstaged changes and permanently delete untracked files. This cannot be undone.`}
                  </span>
                ) : (
                  <span>
                    {gt`This will discard all ${{ count: pendingDiscard.count }} unstaged changes. This cannot be undone.`}
                  </span>
                )
              ) : null}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" size="sm" onClick={() => setPendingDiscard(null)}>
              <T>Cancel</T>
            </Button>
            <Button
              variant="destructive"
              size="sm"
              onClick={() => {
                const target = pendingDiscard;
                setPendingDiscard(null);
                if (!target) return;
                if (target.kind === "single") {
                  props.onDiscardFiles([target.file.path], target.file.status === "untracked");
                } else {
                  props.onDiscardAll();
                }
              }}
            >
              {pendingDiscard?.kind === "single" && pendingDiscard.file.status === "untracked" ? (
                <T>Delete file</T>
              ) : (
                <T>Discard</T>
              )}
            </Button>
          </DialogFooter>
        </DialogPopup>
      </Dialog>
    </aside>
  );
}
