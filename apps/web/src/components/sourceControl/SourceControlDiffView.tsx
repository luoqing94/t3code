import type { CodeViewItem, SelectedLineRange } from "@pierre/diffs";
import type {
  ScmDiffScope,
  ScmFileDiffResult,
  ScmFileEntry,
  ScmLineAction,
  ScmLineSelectionRange,
} from "@t3tools/contracts";
import { T, useGT } from "gt-react";
import { Columns2, Copy, FileCode2, Minus, Plus, RotateCcw, Rows3, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { useTheme } from "~/hooks/useTheme";
import { buildFileDiffEntries, getRenderablePatch, useDiffThemeName } from "~/lib/diffRendering";
import { PREFERRED_HIGHLIGHTER } from "~/lib/syntaxHighlighting";
import { cn } from "~/lib/utils";
import { Button } from "../ui/button";
import { Spinner } from "../ui/spinner";
import { StyledDiffCodeView } from "../diffs/StyledDiffCodeView";
import { resolveDomTextLineSelection } from "./diffDomSelection";

const WORD_DIFF_MAX_LINES = 400;
const WORD_DIFF_MAX_CHARS = 25_000;
const WORD_DIFF_MAX_LINE_LENGTH = 500;

function shouldDisableWordDiff(patch: string): boolean {
  if (patch.length > WORD_DIFF_MAX_CHARS) return true;
  let lineCount = 0;
  let lineStart = 0;
  for (let i = 0; i < patch.length; i += 1) {
    if (patch.charCodeAt(i) === 10) {
      if (i - lineStart > WORD_DIFF_MAX_LINE_LENGTH) return true;
      lineCount += 1;
      if (lineCount > WORD_DIFF_MAX_LINES) return true;
      lineStart = i + 1;
    }
  }
  return patch.length - lineStart > WORD_DIFF_MAX_LINE_LENGTH;
}

interface ContextMenuSnapshot {
  readonly x: number;
  readonly y: number;
  readonly selection: ScmLineSelectionRange;
  readonly text: string;
  readonly patchHash: string;
}

function normalizeSelectedRange(range: SelectedLineRange): ScmLineSelectionRange {
  const startSide = range.side === "deletions" ? "deletions" : "additions";
  const endSide =
    range.endSide === "deletions"
      ? "deletions"
      : range.endSide === "additions"
        ? "additions"
        : startSide;
  if (startSide === endSide) {
    return {
      start: Math.max(1, Math.min(range.start, range.end)),
      end: Math.max(1, Math.max(range.start, range.end)),
      side: startSide,
      endSide,
    };
  }
  return {
    start: Math.max(1, range.start),
    end: Math.max(1, range.end),
    side: startSide,
    endSide,
  };
}

export interface SourceControlDiffViewProps {
  readonly file: ScmFileEntry | null;
  readonly scope: ScmDiffScope;
  readonly diff: ScmFileDiffResult | null;
  readonly loading: boolean;
  readonly error: string | null;
  readonly busy: boolean;
  readonly viewMode: "split" | "unified";
  readonly onViewModeChange: (mode: "split" | "unified") => void;
  readonly onApplyLineAction: (input: {
    readonly action: ScmLineAction;
    readonly selection: ScmLineSelectionRange;
  }) => Promise<void>;
  readonly onStageWholeFile: () => void;
  readonly onUnstageWholeFile: () => void;
  readonly onDiscardWholeFile: () => void;
  readonly onOpenFile?: ((relativePath: string) => void) | undefined;
}

export function SourceControlDiffView(props: SourceControlDiffViewProps) {
  const gt = useGT();
  const { resolvedTheme } = useTheme();
  const diffThemeName = useDiffThemeName(resolvedTheme);
  const diffContainerRef = useRef<HTMLDivElement | null>(null);

  const currentPatchHash = props.diff?.patchHash ?? "";

  const [gutterSelectionState, setGutterSelection] = useState<{
    id: string;
    range: SelectedLineRange;
    patchHash: string;
  } | null>(null);
  const [textSelectionState, setTextSelection] = useState<{
    range: ScmLineSelectionRange;
    text: string;
    patchHash: string;
  } | null>(null);
  const [contextMenuState, setContextMenu] = useState<ContextMenuSnapshot | null>(null);

  const gutterSelection =
    gutterSelectionState && gutterSelectionState.patchHash === currentPatchHash
      ? gutterSelectionState
      : null;
  const textSelection =
    textSelectionState && textSelectionState.patchHash === currentPatchHash
      ? textSelectionState
      : null;
  const contextMenu =
    contextMenuState && contextMenuState.patchHash === currentPatchHash ? contextMenuState : null;

  const activeSelection: ScmLineSelectionRange | null = textSelection
    ? textSelection.range
    : gutterSelection
      ? normalizeSelectedRange(gutterSelection.range)
      : null;

  const canLineOperate =
    props.file !== null &&
    props.diff !== null &&
    !props.diff.isUntracked &&
    !props.diff.isBinary &&
    !props.diff.isTooLarge &&
    props.diff.patch.trim().length > 0 &&
    props.file.status !== "unmerged";

  const clearSelection = () => {
    setGutterSelection(null);
    setTextSelection(null);
    setContextMenu(null);
    window.getSelection()?.removeAllRanges();
  };

  // Close context menu on outside click or Escape.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep window pointerdown and Escape listeners synced while custom context menu is open
  useEffect(() => {
    if (!contextMenu) return;
    const handlePointerDown = () => setContextMenu(null);
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setContextMenu(null);
    };
    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [contextMenu]);

  const selectedFileKey = props.file ? `${props.scope}:${props.file.path}` : "";

  // Reset scroll offset when switching files since the diff container stays mounted.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- reset DOM scrollTop when selected file changes
  useEffect(() => {
    if (!selectedFileKey) return;
    if (diffContainerRef.current) {
      diffContainerRef.current.scrollTop = 0;
      diffContainerRef.current.scrollLeft = 0;
    }
  }, [selectedFileKey]);

  const rawPatch = props.diff?.patch ?? "";
  const disableWordDiff = shouldDisableWordDiff(rawPatch);

  const parsedPatch = rawPatch ? getRenderablePatch(rawPatch) : null;
  const renderable =
    parsedPatch && parsedPatch.kind === "files" && parsedPatch.files.length > 0
      ? buildFileDiffEntries(parsedPatch.files)
      : null;
  const codeViewItems: ReadonlyArray<CodeViewItem<undefined>> = renderable
    ? renderable.map(({ fileDiff, fileKey, fileVersion }) => ({
        id: `${props.scope}:${fileKey}:${currentPatchHash}`,
        type: "diff" as const,
        fileDiff,
        version: fileVersion,
      }))
    : [];

  const diffViewOptions = {
    diffStyle: props.viewMode,
    disableFileHeader: true,
    enableLineSelection: canLineOperate,
    enableGutterUtility: false,
    overflow: "scroll" as const,
    theme: diffThemeName,
    preferredHighlighter: PREFERRED_HIGHLIGHTER,
    themeType: resolvedTheme,
    ...(disableWordDiff ? { lineDiffType: "none" as const } : {}),
  };

  const handleCaptureTextSelection = () => {
    if (!canLineOperate) {
      setTextSelection(null);
      return;
    }
    const resolved = resolveDomTextLineSelection(diffContainerRef.current);
    setTextSelection(resolved ? { ...resolved, patchHash: currentPatchHash } : null);
    if (resolved) {
      setGutterSelection(null);
    }
  };

  const handleContextMenu = (event: React.MouseEvent<HTMLDivElement>) => {
    if (!canLineOperate) return;
    const liveText = resolveDomTextLineSelection(diffContainerRef.current);
    const effectiveSelection =
      liveText?.range ?? (gutterSelection ? normalizeSelectedRange(gutterSelection.range) : null);
    if (!effectiveSelection) {
      // No line selection: preserve native browser context menu.
      return;
    }
    event.preventDefault();
    if (liveText) {
      setTextSelection({ ...liveText, patchHash: currentPatchHash });
    }
    const menuWidth = 200;
    const menuHeight = 140;
    const x = Math.min(event.clientX, window.innerWidth - menuWidth - 8);
    const y = Math.min(event.clientY, window.innerHeight - menuHeight - 8);
    setContextMenu({
      x: Math.max(8, x),
      y: Math.max(8, y),
      selection: effectiveSelection,
      text: liveText?.text ?? "",
      patchHash: currentPatchHash,
    });
  };

  const runLineAction = async (action: ScmLineAction, selection: ScmLineSelectionRange) => {
    setContextMenu(null);
    await props.onApplyLineAction({ action, selection });
    clearSelection();
  };

  if (!props.file) {
    return (
      <div className="flex h-full min-w-0 flex-1 items-center justify-center p-6 text-center text-xs text-muted-foreground">
        <T>Select a file on the right to inspect its changes.</T>
      </div>
    );
  }

  return (
    <div className="flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-background">
      {/* Header bar */}
      <div className="flex min-h-9 shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border/60 bg-card/40 px-3 py-1.5">
        <div className="flex min-w-0 items-center gap-2">
          <span className="truncate font-mono text-xs text-foreground">
            {props.file.oldPath ? `${props.file.oldPath} → ${props.file.path}` : props.file.path}
          </span>
          <span
            className={cn(
              "shrink-0 rounded px-1.5 py-0.5 text-2xs font-medium",
              props.scope === "staged"
                ? "bg-diff-addition/15 text-diff-addition"
                : "bg-warning/15 text-warning",
            )}
          >
            {props.scope === "staged" ? <T>Staged</T> : <T>Changes</T>}
          </span>
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {canLineOperate && activeSelection ? (
            <>
              {props.scope === "unstaged" ? (
                <>
                  <Button
                    size="xs"
                    variant="default"
                    disabled={props.busy}
                    onClick={() => void runLineAction("stage", activeSelection)}
                  >
                    <Plus className="size-3" />
                    <T>Stage selected</T>
                  </Button>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={props.busy}
                    onClick={() => void runLineAction("discard", activeSelection)}
                  >
                    <RotateCcw className="size-3" />
                    <T>Discard selected</T>
                  </Button>
                </>
              ) : (
                <Button
                  size="xs"
                  variant="default"
                  disabled={props.busy}
                  onClick={() => void runLineAction("unstage", activeSelection)}
                >
                  <Minus className="size-3" />
                  <T>Unstage selected</T>
                </Button>
              )}
              <Button
                size="icon-xs"
                variant="ghost"
                aria-label={gt`Clear selection`}
                onClick={clearSelection}
              >
                <X className="size-3" />
              </Button>
            </>
          ) : (
            <>
              {props.scope === "unstaged" ? (
                <>
                  <Button
                    size="xs"
                    variant="outline"
                    disabled={props.busy}
                    onClick={props.onStageWholeFile}
                  >
                    <Plus className="size-3" />
                    <T>Stage file</T>
                  </Button>
                  <Button
                    size="xs"
                    variant="ghost"
                    disabled={props.busy}
                    onClick={props.onDiscardWholeFile}
                  >
                    <RotateCcw className="size-3" />
                    <T>Discard</T>
                  </Button>
                </>
              ) : (
                <Button
                  size="xs"
                  variant="outline"
                  disabled={props.busy}
                  onClick={props.onUnstageWholeFile}
                >
                  <Minus className="size-3" />
                  <T>Unstage file</T>
                </Button>
              )}
            </>
          )}

          <div className="mx-1 h-4 w-px bg-border/60" />

          <Button
            size="icon-xs"
            variant="ghost"
            aria-label={
              props.viewMode === "split" ? gt`Switch to unified diff` : gt`Switch to split diff`
            }
            onClick={() => props.onViewModeChange(props.viewMode === "split" ? "unified" : "split")}
          >
            {props.viewMode === "split" ? (
              <Rows3 className="size-3.5" />
            ) : (
              <Columns2 className="size-3.5" />
            )}
          </Button>

          {props.onOpenFile && props.file.status !== "deleted" ? (
            <Button
              size="icon-xs"
              variant="ghost"
              aria-label={gt`Open file`}
              onClick={() => props.onOpenFile?.(props.file!.path)}
            >
              <FileCode2 className="size-3.5" />
            </Button>
          ) : null}
        </div>
      </div>

      {/* Diff body */}
      <div className="relative min-h-0 flex-1 overflow-hidden">
        {props.loading && codeViewItems.length > 0 ? (
          <div className="pointer-events-none absolute top-2 right-3 z-20 flex items-center gap-1.5 rounded-md border border-border/60 bg-popover/90 px-2 py-1 text-2xs text-muted-foreground shadow-sm">
            <Spinner className="size-3" />
            <T>Loading...</T>
          </div>
        ) : null}
        <div
          ref={diffContainerRef}
          className="h-full overflow-auto"
          onMouseUp={handleCaptureTextSelection}
          onKeyUp={handleCaptureTextSelection}
          onContextMenu={handleContextMenu}
        >
          {props.loading && codeViewItems.length === 0 ? (
            <div className="flex h-full items-center justify-center gap-2 text-xs text-muted-foreground">
              <Spinner className="size-4" />
              <T>Loading diff...</T>
            </div>
          ) : props.error ? (
            <div className="p-4 text-xs text-destructive">{props.error}</div>
          ) : props.diff?.isBinary ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
              <p>
                <T>Binary file diff cannot be displayed. Use file-level stage or discard.</T>
              </p>
            </div>
          ) : props.diff?.isTooLarge ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-6 text-center text-xs text-muted-foreground">
              <p>
                <T>Diff is too large to display inline. Use file-level stage or discard.</T>
              </p>
            </div>
          ) : codeViewItems.length === 0 ? (
            <div className="flex h-full items-center justify-center p-6 text-xs text-muted-foreground">
              <T>No textual diff to display for this file.</T>
            </div>
          ) : (
            <StyledDiffCodeView
              items={codeViewItems}
              selectedLines={
                gutterSelection ? { id: gutterSelection.id, range: gutterSelection.range } : null
              }
              onSelectedLinesChange={(next) => {
                setGutterSelection(next ? { ...next, patchHash: currentPatchHash } : null);
                if (next) setTextSelection(null);
              }}
              options={diffViewOptions}
            />
          )}
        </div>
      </div>

      {/* Custom right-click menu when lines are selected */}
      {contextMenu ? (
        <div
          className="fixed z-50 min-w-44 rounded-lg border border-border bg-popover p-1 text-xs text-popover-foreground shadow-lg"
          style={{ left: contextMenu.x, top: contextMenu.y }}
          onPointerDown={(event) => event.stopPropagation()}
        >
          {props.scope === "unstaged" ? (
            <>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
                onClick={() => void runLineAction("stage", contextMenu.selection)}
              >
                <Plus className="size-3.5 text-diff-addition" />
                <T>Stage selected lines</T>
              </button>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-destructive hover:bg-destructive/10"
                onClick={() => void runLineAction("discard", contextMenu.selection)}
              >
                <RotateCcw className="size-3.5" />
                <T>Discard selected lines</T>
              </button>
            </>
          ) : (
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
              onClick={() => void runLineAction("unstage", contextMenu.selection)}
            >
              <Minus className="size-3.5 text-warning" />
              <T>Unstage selected lines</T>
            </button>
          )}
          {contextMenu.text.length > 0 ? (
            <>
              <div className="my-1 h-px bg-border/60" />
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left hover:bg-accent"
                onClick={() => {
                  void navigator.clipboard?.writeText(contextMenu.text);
                  setContextMenu(null);
                }}
              >
                <Copy className="size-3.5 text-muted-foreground" />
                <T>Copy</T>
              </button>
            </>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
