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
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Minus,
  Plus,
  RefreshCw,
  RotateCcw,
  Bot,
  X,
} from "lucide-react";
import { useState } from "react";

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
import { Spinner } from "../ui/spinner";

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

function splitFilePath(filePath: string): { fileName: string; dirName: string } {
  const idx = filePath.lastIndexOf("/");
  if (idx < 0) return { fileName: filePath, dirName: "" };
  return {
    fileName: filePath.slice(idx + 1),
    dirName: filePath.slice(0, idx),
  };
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
  const [errorExpanded, setErrorExpanded] = useState(false);
  const [pendingDiscard, setPendingDiscard] = useState<PendingDiscardTarget | null>(null);

  const stagedCount = props.status.staged.length;
  const unstagedCount = props.status.unstaged.length;
  const canCommit =
    stagedCount > 0 && props.commitMessage.trim().length > 0 && !props.busy && !props.committing;

  const handleCommitKeyDown = (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if ((event.metaKey || event.ctrlKey) && event.key === "Enter" && canCommit) {
      event.preventDefault();
      props.onCommitStaged();
    }
  };

  return (
    <aside className="flex h-full w-72 shrink-0 flex-col border-l border-border/60 bg-card/20">
      {/* Top branch + refresh + push/pull bar */}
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

      {/* Scrollable Staged + Changes lists */}
      <div className="min-h-0 flex-1 overflow-y-auto py-1">
        {/* Staged Changes section */}
        <div>
          <div className="group flex items-center justify-between px-2 py-1 hover:bg-accent/40">
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-1 text-left text-2xs font-semibold uppercase tracking-wide text-muted-foreground"
              onClick={() => setStagedExpanded((prev) => !prev)}
            >
              {stagedExpanded ? (
                <ChevronDown className="size-3 shrink-0" />
              ) : (
                <ChevronRight className="size-3 shrink-0" />
              )}
              <span className="truncate">
                <T>Staged Changes</T>
              </span>
              <span className="ml-1 rounded-full bg-muted px-1.5 py-0 text-2xs tabular-nums text-foreground/80">
                {stagedCount}
              </span>
            </button>
            {stagedCount > 0 ? (
              <Button
                size="icon-xs"
                variant="ghost"
                disabled={props.busy}
                aria-label={gt`Unstage all changes`}
                onClick={props.onUnstageAll}
              >
                <Minus className="size-3" />
              </Button>
            ) : null}
          </div>

          {stagedExpanded ? (
            <div className="space-y-0.5 px-1">
              {props.status.staged.map((file) => {
                const badge = statusBadge(file.status);
                const { fileName, dirName } = splitFilePath(file.path);
                const active =
                  props.selectedScope === "staged" && props.selectedFilePath === file.path;
                return (
                  <div
                    key={`staged:${file.path}`}
                    className={cn(
                      "group flex items-center gap-1 rounded-md px-1.5 py-1 text-xs",
                      active
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground/85 hover:bg-accent/50",
                    )}
                  >
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      onClick={() => props.onSelectFile(file, "staged")}
                    >
                      <span className={cn("w-3 shrink-0 font-mono text-2xs", badge.className)}>
                        {badge.label}
                      </span>
                      <span className="truncate">{fileName}</span>
                      {dirName ? (
                        <span className="truncate text-2xs text-muted-foreground/70">
                          {dirName}
                        </span>
                      ) : null}
                    </button>
                    <div className="flex shrink-0 items-center opacity-0 transition-opacity group-hover:opacity-100">
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        disabled={props.busy}
                        aria-label={gt`Unstage file`}
                        onClick={() =>
                          props.onUnstageFiles(
                            file.oldPath ? [file.oldPath, file.path] : [file.path],
                          )
                        }
                      >
                        <Minus className="size-3" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        {/* Unstaged Changes section */}
        <div className="mt-2">
          <div className="group flex items-center justify-between px-2 py-1 hover:bg-accent/40">
            <button
              type="button"
              className="flex min-w-0 flex-1 items-center gap-1 text-left text-2xs font-semibold uppercase tracking-wide text-muted-foreground"
              onClick={() => setUnstagedExpanded((prev) => !prev)}
            >
              {unstagedExpanded ? (
                <ChevronDown className="size-3 shrink-0" />
              ) : (
                <ChevronRight className="size-3 shrink-0" />
              )}
              <span className="truncate">
                <T>Changes</T>
              </span>
              <span className="ml-1 rounded-full bg-muted px-1.5 py-0 text-2xs tabular-nums text-foreground/80">
                {unstagedCount}
              </span>
            </button>
            {unstagedCount > 0 ? (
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

          {unstagedExpanded ? (
            <div className="space-y-0.5 px-1">
              {props.status.unstaged.map((file) => {
                const badge = statusBadge(file.status);
                const { fileName, dirName } = splitFilePath(file.path);
                const active =
                  props.selectedScope === "unstaged" && props.selectedFilePath === file.path;
                return (
                  <div
                    key={`unstaged:${file.path}`}
                    className={cn(
                      "group flex items-center gap-1 rounded-md px-1.5 py-1 text-xs",
                      active
                        ? "bg-accent text-accent-foreground"
                        : "text-foreground/85 hover:bg-accent/50",
                    )}
                  >
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
                      onClick={() => props.onSelectFile(file, "unstaged")}
                    >
                      <span className={cn("w-3 shrink-0 font-mono text-2xs", badge.className)}>
                        {badge.label}
                      </span>
                      <span className="truncate">{fileName}</span>
                      {dirName ? (
                        <span className="truncate text-2xs text-muted-foreground/70">
                          {dirName}
                        </span>
                      ) : null}
                    </button>
                    <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        disabled={props.busy}
                        aria-label={
                          file.status === "untracked"
                            ? gt`Delete untracked file`
                            : gt`Discard changes`
                        }
                        onClick={() => setPendingDiscard({ kind: "single", file })}
                      >
                        <RotateCcw className="size-3" />
                      </Button>
                      <Button
                        size="icon-xs"
                        variant="ghost"
                        disabled={props.busy}
                        aria-label={gt`Stage file`}
                        onClick={() => props.onStageFiles([file.path])}
                      >
                        <Plus className="size-3" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>

        {stagedCount === 0 && unstagedCount === 0 ? (
          <div className="px-3 py-8 text-center text-xs text-muted-foreground">
            <T>Working tree clean.</T>
          </div>
        ) : null}
      </div>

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
