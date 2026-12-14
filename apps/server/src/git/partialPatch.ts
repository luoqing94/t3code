import type { ScmLineAction, ScmLineSelectionRange } from "@t3tools/contracts";

interface ParsedDiffLine {
  readonly kind: "context" | "delete" | "add";
  readonly text: string;
  readonly oldLine: number | null;
  readonly newLine: number | null;
  readonly noNewline: boolean;
  readonly groupId: number | null;
  readonly linearIndex: number;
}

interface ParsedHunk {
  readonly oldStart: number;
  readonly oldCount: number;
  readonly newStart: number;
  readonly newCount: number;
  readonly headerSuffix: string;
  readonly lines: ReadonlyArray<ParsedDiffLine>;
}

interface ParsedUnifiedFileDiff {
  readonly fileHeaders: ReadonlyArray<string>;
  readonly hunks: ReadonlyArray<ParsedHunk>;
}

const HUNK_HEADER_RE = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@(.*)$/;

function parseSingleFileUnifiedDiff(patch: string): ParsedUnifiedFileDiff | null {
  const normalized = patch.replace(/\r\n/g, "\n");
  const rawLines = normalized.split("\n");
  if (rawLines.length > 0 && rawLines[rawLines.length - 1] === "") {
    rawLines.pop();
  }

  const fileHeaders: string[] = [];
  const hunks: ParsedHunk[] = [];
  let index = 0;

  while (index < rawLines.length && !HUNK_HEADER_RE.test(rawLines[index]!)) {
    fileHeaders.push(rawLines[index]!);
    index += 1;
  }

  if (index >= rawLines.length) {
    return null;
  }

  let linearIndex = 0;
  let nextGroupId = 1;

  while (index < rawLines.length) {
    const headerLine = rawLines[index]!;
    const match = HUNK_HEADER_RE.exec(headerLine);
    if (!match) {
      index += 1;
      continue;
    }

    const oldStart = Number.parseInt(match[1]!, 10);
    const oldCount = match[2] === undefined ? 1 : Number.parseInt(match[2], 10);
    const newStart = Number.parseInt(match[3]!, 10);
    const newCount = match[4] === undefined ? 1 : Number.parseInt(match[4], 10);
    const headerSuffix = match[5] ?? "";

    index += 1;

    const lines: ParsedDiffLine[] = [];
    let oldLine = oldStart;
    let newLine = newStart;
    let activeGroupId: number | null = null;

    while (index < rawLines.length && !HUNK_HEADER_RE.test(rawLines[index]!)) {
      const line = rawLines[index]!;
      if (line.startsWith("diff --git ")) {
        break;
      }
      if (line === "\\ No newline at end of file") {
        if (lines.length > 0) {
          const prev = lines[lines.length - 1]!;
          lines[lines.length - 1] = { ...prev, noNewline: true };
        }
        index += 1;
        continue;
      }

      const prefix = line[0];
      const text = line.slice(1);
      if (prefix === " ") {
        activeGroupId = null;
        lines.push({
          kind: "context",
          text,
          oldLine,
          newLine,
          noNewline: false,
          groupId: null,
          linearIndex: linearIndex++,
        });
        oldLine += 1;
        newLine += 1;
      } else if (prefix === "-") {
        if (activeGroupId === null) {
          activeGroupId = nextGroupId++;
        }
        lines.push({
          kind: "delete",
          text,
          oldLine,
          newLine: null,
          noNewline: false,
          groupId: activeGroupId,
          linearIndex: linearIndex++,
        });
        oldLine += 1;
      } else if (prefix === "+") {
        if (activeGroupId === null) {
          activeGroupId = nextGroupId++;
        }
        lines.push({
          kind: "add",
          text,
          oldLine: null,
          newLine,
          noNewline: false,
          groupId: activeGroupId,
          linearIndex: linearIndex++,
        });
        newLine += 1;
      }
      index += 1;
    }

    hunks.push({
      oldStart,
      oldCount,
      newStart,
      newCount,
      headerSuffix,
      lines,
    });
  }

  return hunks.length > 0 ? { fileHeaders, hunks } : null;
}

function findLinearIndex(
  allLines: ReadonlyArray<ParsedDiffLine>,
  lineNumber: number,
  side: "additions" | "deletions",
  preferLast: boolean,
): number | null {
  let matched: number | null = null;
  for (const line of allLines) {
    const candidate = side === "deletions" ? line.oldLine : line.newLine;
    if (candidate === lineNumber) {
      matched = line.linearIndex;
      if (!preferLast) return matched;
    }
  }
  return matched;
}

function resolveSelectedLinearIndices(
  parsed: ParsedUnifiedFileDiff,
  selection: ScmLineSelectionRange,
  viewMode: "split" | "unified",
): ReadonlySet<number> {
  const allLines = parsed.hunks.flatMap((hunk) => hunk.lines);
  const startSide = selection.side;
  const endSide = selection.endSide ?? selection.side;
  const selected = new Set<number>();

  // Cross-side selection or unified view: map endpoints to linear diff order.
  if (viewMode === "unified" || startSide !== endSide) {
    const a = findLinearIndex(allLines, selection.start, startSide, false);
    const b = findLinearIndex(allLines, selection.end, endSide, true);

    if (a !== null && b !== null) {
      const lo = Math.min(a, b);
      const hi = Math.max(a, b);
      for (const line of allLines) {
        if (line.kind !== "context" && line.linearIndex >= lo && line.linearIndex <= hi) {
          selected.add(line.linearIndex);
        }
      }
      return selected;
    }

    // Fallback when endpoints fall outside hunks (e.g. expanded context lines):
    // match by line number bounds on the respective side(s).
    const lo = Math.min(selection.start, selection.end);
    const hi = Math.max(selection.start, selection.end);
    for (const line of allLines) {
      if (
        line.kind === "add" &&
        (startSide === "additions" || endSide === "additions") &&
        line.newLine !== null &&
        line.newLine >= lo &&
        line.newLine <= hi
      ) {
        selected.add(line.linearIndex);
      } else if (
        line.kind === "delete" &&
        (startSide === "deletions" || endSide === "deletions") &&
        line.oldLine !== null &&
        line.oldLine >= lo &&
        line.oldLine <= hi
      ) {
        selected.add(line.linearIndex);
      }
    }
    return selected;
  }

  // Split view, single-side selection (aligned with VS Code behavior):
  const lo = Math.min(selection.start, selection.end);
  const hi = Math.max(selection.start, selection.end);

  if (startSide === "additions") {
    const touchedReplacementGroups = new Set<number>();
    const groupHasDelete = new Set<number>();
    for (const line of allLines) {
      if (line.kind === "delete" && line.groupId !== null) {
        groupHasDelete.add(line.groupId);
      }
    }
    for (const line of allLines) {
      if (
        line.kind === "add" &&
        line.newLine !== null &&
        line.newLine >= lo &&
        line.newLine <= hi
      ) {
        selected.add(line.linearIndex);
        if (line.groupId !== null && groupHasDelete.has(line.groupId)) {
          touchedReplacementGroups.add(line.groupId);
        }
      }
    }
    // VS Code alignment: selecting replacement additions on the right side automatically
    // includes the paired deleted lines in the same change block so old and new lines
    // do not coexist in the index.
    for (const line of allLines) {
      if (
        line.kind === "delete" &&
        line.groupId !== null &&
        touchedReplacementGroups.has(line.groupId)
      ) {
        selected.add(line.linearIndex);
      }
    }
    return selected;
  }

  // Split view, deletions side only: select only deleted lines in [lo, hi].
  for (const line of allLines) {
    if (
      line.kind === "delete" &&
      line.oldLine !== null &&
      line.oldLine >= lo &&
      line.oldLine <= hi
    ) {
      selected.add(line.linearIndex);
    }
  }
  return selected;
}

export interface PartialPatchResult {
  readonly patch: string;
  readonly selectedChangeCount: number;
}

/**
 * Builds a valid partial unified diff patch for applying only the selected lines:
 * - action === "stage": apply with `git apply --cached --unidiff-zero --recount`
 * - action === "discard": apply with `git apply --reverse --unidiff-zero --recount`
 * - action === "unstage": apply with `git apply --cached --reverse --unidiff-zero --recount`
 */
export function buildPartialPatch(input: {
  readonly fullPatch: string;
  readonly selection: ScmLineSelectionRange;
  readonly viewMode: "split" | "unified";
  readonly action: ScmLineAction;
}): PartialPatchResult | null {
  const parsed = parseSingleFileUnifiedDiff(input.fullPatch);
  if (!parsed) return null;

  const selectedIndices = resolveSelectedLinearIndices(parsed, input.selection, input.viewMode);
  if (selectedIndices.size === 0) return null;

  const totalChangedInFullPatch = parsed.hunks.reduce(
    (sum, hunk) => sum + hunk.lines.filter((line) => line.kind !== "context").length,
    0,
  );

  const isReverseBase = input.action === "unstage" || input.action === "discard";
  const outputHunks: string[] = [];
  let delta = 0;
  let totalSelectedChanges = 0;

  for (const hunk of parsed.hunks) {
    const outLines: string[] = [];
    let oldCount = 0;
    let newCount = 0;
    let hunkChanges = 0;

    for (const line of hunk.lines) {
      const isSelected = selectedIndices.has(line.linearIndex);

      if (line.kind === "context") {
        outLines.push(` ${line.text}`);
        if (line.noNewline) outLines.push("\\ No newline at end of file");
        oldCount += 1;
        newCount += 1;
        continue;
      }

      if (!isReverseBase) {
        // Base is old version (stage / discard)
        if (line.kind === "delete") {
          if (isSelected) {
            outLines.push(`-${line.text}`);
            if (line.noNewline) outLines.push("\\ No newline at end of file");
            oldCount += 1;
            hunkChanges += 1;
          } else {
            outLines.push(` ${line.text}`);
            if (line.noNewline) outLines.push("\\ No newline at end of file");
            oldCount += 1;
            newCount += 1;
          }
        } else {
          // line.kind === "add"
          if (isSelected) {
            outLines.push(`+${line.text}`);
            if (line.noNewline) outLines.push("\\ No newline at end of file");
            newCount += 1;
            hunkChanges += 1;
          }
        }
      } else {
        // Base is new version (unstage with `git apply --cached --reverse`)
        if (line.kind === "add") {
          if (isSelected) {
            outLines.push(`+${line.text}`);
            if (line.noNewline) outLines.push("\\ No newline at end of file");
            newCount += 1;
            hunkChanges += 1;
          } else {
            outLines.push(` ${line.text}`);
            if (line.noNewline) outLines.push("\\ No newline at end of file");
            oldCount += 1;
            newCount += 1;
          }
        } else {
          // line.kind === "delete"
          if (isSelected) {
            outLines.push(`-${line.text}`);
            if (line.noNewline) outLines.push("\\ No newline at end of file");
            oldCount += 1;
            hunkChanges += 1;
          }
        }
      }
    }

    if (hunkChanges === 0) continue;

    totalSelectedChanges += hunkChanges;

    let oldStart: number;
    let newStart: number;
    if (!isReverseBase) {
      oldStart = oldCount === 0 ? Math.max(0, hunk.oldStart - 1) : hunk.oldStart;
      newStart = newCount === 0 ? Math.max(0, hunk.oldStart + delta - 1) : hunk.oldStart + delta;
    } else {
      newStart = newCount === 0 ? Math.max(0, hunk.newStart - 1) : hunk.newStart;
      oldStart = oldCount === 0 ? Math.max(0, hunk.newStart - delta - 1) : hunk.newStart - delta;
    }

    delta += newCount - oldCount;

    const header = `@@ -${oldStart},${oldCount} +${newStart},${newCount} @@${hunk.headerSuffix}`;
    outputHunks.push([header, ...outLines].join("\n"));
  }

  if (totalSelectedChanges === 0 || outputHunks.length === 0) {
    return null;
  }

  const isPartialSubset = totalSelectedChanges < totalChangedInFullPatch;
  const headers = normalizePartialFileHeaders(parsed.fileHeaders, isPartialSubset);
  const patch = `${[...headers, ...outputHunks].join("\n")}\n`;
  return { patch, selectedChangeCount: totalSelectedChanges };
}

function normalizePartialFileHeaders(
  fileHeaders: ReadonlyArray<string>,
  isPartialSubset: boolean,
): ReadonlyArray<string> {
  if (!isPartialSubset) return fileHeaders;
  // When only a subset of lines from a newly added or fully deleted file is staged/unstaged/discarded,
  // the file still exists on both sides of the partial patch, so `new file mode` / `deleted file mode`
  // and `/dev/null` headers must be normalized to regular in-place modification headers.
  let aPath: string | null = null;
  let bPath: string | null = null;
  for (const h of fileHeaders) {
    if (h.startsWith("--- a/")) aPath = h.slice(4);
    else if (h.startsWith("+++ b/")) bPath = h.slice(4);
  }
  const normalized: string[] = [];
  for (const h of fileHeaders) {
    if (h.startsWith("new file mode ") || h.startsWith("deleted file mode ")) {
      continue;
    }
    if (h === "--- /dev/null" && bPath) {
      normalized.push(`--- a/${bPath.slice(2)}`);
      continue;
    }
    if (h === "+++ /dev/null" && aPath) {
      normalized.push(`+++ b/${aPath.slice(2)}`);
      continue;
    }
    normalized.push(h);
  }
  return normalized;
}
