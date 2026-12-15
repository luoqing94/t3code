import type { ScmDiffScope, ScmFileEntry } from "@t3tools/contracts";

export type ScmSidebarViewMode = "tree" | "list";

export interface ScmSectionRow {
  readonly kind: "section";
  readonly key: string;
  readonly scope: ScmDiffScope;
  readonly count: number;
  readonly expanded: boolean;
}

export interface ScmDirRow {
  readonly kind: "dir";
  readonly key: string;
  readonly scope: ScmDiffScope;
  readonly dirPath: string;
  readonly label: string;
  readonly depth: number;
  readonly expanded: boolean;
  readonly fileCount: number;
  /** Paths suitable for stage/unstage (includes oldPath for renames when applicable). */
  readonly actionPaths: ReadonlyArray<string>;
}

export interface ScmFileRow {
  readonly kind: "file";
  readonly key: string;
  readonly scope: ScmDiffScope;
  readonly file: ScmFileEntry;
  readonly fileName: string;
  readonly dirName: string;
  readonly depth: number;
}

export type ScmFlatRow = ScmSectionRow | ScmDirRow | ScmFileRow;

export function splitFilePath(filePath: string): { fileName: string; dirName: string } {
  const idx = filePath.lastIndexOf("/");
  if (idx === -1) return { fileName: filePath, dirName: "" };
  return {
    fileName: filePath.slice(idx + 1),
    dirName: filePath.slice(0, idx),
  };
}

interface MutableDirNode {
  name: string;
  fullPath: string;
  dirs: Map<string, MutableDirNode>;
  files: ScmFileEntry[];
}

interface CompactDirNode {
  readonly label: string;
  readonly fullPath: string;
  readonly dirs: ReadonlyArray<CompactDirNode>;
  readonly files: ReadonlyArray<ScmFileEntry>;
  readonly fileCount: number;
  readonly actionPaths: ReadonlyArray<string>;
}

function collectActionPaths(files: ReadonlyArray<ScmFileEntry>): string[] {
  const set = new Set<string>();
  for (const file of files) {
    if (file.oldPath) set.add(file.oldPath);
    set.add(file.path);
  }
  return Array.from(set);
}

function compactDirNode(node: MutableDirNode): CompactDirNode {
  let current = node;
  let label = node.name;
  // Compact single-child directory chains (VS Code Compact Folders behavior).
  while (current.files.length === 0 && current.dirs.size === 1) {
    const onlyChild = current.dirs.values().next().value;
    if (!onlyChild) break;
    label = `${label}/${onlyChild.name}`;
    current = onlyChild;
  }

  const sortedSubdirs = Array.from(current.dirs.values())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(compactDirNode);

  const sortedFiles = [...current.files].sort((a, b) =>
    splitFilePath(a.path).fileName.localeCompare(splitFilePath(b.path).fileName),
  );

  const actionPathSet = new Set<string>(collectActionPaths(sortedFiles));
  let fileCount = sortedFiles.length;
  for (const sub of sortedSubdirs) {
    fileCount += sub.fileCount;
    for (const p of sub.actionPaths) actionPathSet.add(p);
  }

  return {
    label,
    fullPath: current.fullPath,
    dirs: sortedSubdirs,
    files: sortedFiles,
    fileCount,
    actionPaths: Array.from(actionPathSet),
  };
}

function buildCompactTree(files: ReadonlyArray<ScmFileEntry>): {
  readonly dirs: ReadonlyArray<CompactDirNode>;
  readonly rootFiles: ReadonlyArray<ScmFileEntry>;
} {
  const root: MutableDirNode = {
    name: "",
    fullPath: "",
    dirs: new Map(),
    files: [],
  };

  for (const file of files) {
    const parts = file.path.split("/");
    if (parts.length <= 1) {
      root.files.push(file);
      continue;
    }
    let cursor = root;
    for (let i = 0; i < parts.length - 1; i += 1) {
      const seg = parts[i]!;
      const nextFullPath = cursor.fullPath ? `${cursor.fullPath}/${seg}` : seg;
      let next = cursor.dirs.get(seg);
      if (!next) {
        next = { name: seg, fullPath: nextFullPath, dirs: new Map(), files: [] };
        cursor.dirs.set(seg, next);
      }
      cursor = next;
    }
    cursor.files.push(file);
  }

  const dirs = Array.from(root.dirs.values())
    .sort((a, b) => a.name.localeCompare(b.name))
    .map(compactDirNode);

  const rootFiles = [...root.files].sort((a, b) => a.path.localeCompare(b.path));

  return { dirs, rootFiles };
}

function flattenScopeTree(
  scope: ScmDiffScope,
  files: ReadonlyArray<ScmFileEntry>,
  collapsedDirs: ReadonlySet<string>,
  out: ScmFlatRow[],
): void {
  const { dirs, rootFiles } = buildCompactTree(files);

  const visitDir = (node: CompactDirNode, depth: number) => {
    const dirKey = `${scope}:dir:${node.fullPath}`;
    const expanded = !collapsedDirs.has(dirKey);
    out.push({
      kind: "dir",
      key: dirKey,
      scope,
      dirPath: node.fullPath,
      label: node.label,
      depth,
      expanded,
      fileCount: node.fileCount,
      actionPaths: node.actionPaths,
    });
    if (!expanded) return;
    for (const childDir of node.dirs) {
      visitDir(childDir, depth + 1);
    }
    for (const file of node.files) {
      const { fileName, dirName } = splitFilePath(file.path);
      out.push({
        kind: "file",
        key: `${scope}:file:${file.path}`,
        scope,
        file,
        fileName,
        dirName,
        depth: depth + 1,
      });
    }
  };

  for (const dir of dirs) {
    visitDir(dir, 0);
  }
  for (const file of rootFiles) {
    const { fileName, dirName } = splitFilePath(file.path);
    out.push({
      kind: "file",
      key: `${scope}:file:${file.path}`,
      scope,
      file,
      fileName,
      dirName,
      depth: 0,
    });
  }
}

export function buildScmFlatRows(input: {
  readonly staged: ReadonlyArray<ScmFileEntry>;
  readonly unstaged: ReadonlyArray<ScmFileEntry>;
  readonly viewMode: ScmSidebarViewMode;
  readonly stagedExpanded: boolean;
  readonly unstagedExpanded: boolean;
  readonly collapsedDirs: ReadonlySet<string>;
}): ReadonlyArray<ScmFlatRow> {
  const rows: ScmFlatRow[] = [];

  // Staged section
  rows.push({
    kind: "section",
    key: "section:staged",
    scope: "staged",
    count: input.staged.length,
    expanded: input.stagedExpanded,
  });
  if (input.stagedExpanded) {
    if (input.viewMode === "tree") {
      flattenScopeTree("staged", input.staged, input.collapsedDirs, rows);
    } else {
      for (const file of input.staged) {
        const { fileName, dirName } = splitFilePath(file.path);
        rows.push({
          kind: "file",
          key: `staged:file:${file.path}`,
          scope: "staged",
          file,
          fileName,
          dirName,
          depth: 0,
        });
      }
    }
  }

  // Unstaged (Changes) section
  rows.push({
    kind: "section",
    key: "section:unstaged",
    scope: "unstaged",
    count: input.unstaged.length,
    expanded: input.unstagedExpanded,
  });
  if (input.unstagedExpanded) {
    if (input.viewMode === "tree") {
      flattenScopeTree("unstaged", input.unstaged, input.collapsedDirs, rows);
    } else {
      for (const file of input.unstaged) {
        const { fileName, dirName } = splitFilePath(file.path);
        rows.push({
          kind: "file",
          key: `unstaged:file:${file.path}`,
          scope: "unstaged",
          file,
          fileName,
          dirName,
          depth: 0,
        });
      }
    }
  }

  return rows;
}
