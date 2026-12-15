import * as Schema from "effect/Schema";
import {
  NonBlankString,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";

export const ScmFileStatusKind = Schema.Literals([
  "modified",
  "added",
  "deleted",
  "renamed",
  "copied",
  "untracked",
  "unmerged",
]);
export type ScmFileStatusKind = typeof ScmFileStatusKind.Type;

export const ScmDiffScope = Schema.Literals(["staged", "unstaged"]);
export type ScmDiffScope = typeof ScmDiffScope.Type;

export const ScmLineSelectionSide = Schema.Literals(["additions", "deletions"]);
export type ScmLineSelectionSide = typeof ScmLineSelectionSide.Type;

export const ScmLineAction = Schema.Literals(["stage", "unstage", "discard"]);
export type ScmLineAction = typeof ScmLineAction.Type;

export const ScmFileEntry = Schema.Struct({
  path: NonBlankString,
  oldPath: Schema.optional(NonBlankString),
  status: ScmFileStatusKind,
});
export type ScmFileEntry = typeof ScmFileEntry.Type;

export const ScmStatusInput = Schema.Struct({
  cwd: NonBlankString,
});
export type ScmStatusInput = typeof ScmStatusInput.Type;

export const ScmStatusResult = Schema.Struct({
  isRepo: Schema.Boolean,
  repoRoot: Schema.NullOr(NonBlankString),
  branch: Schema.NullOr(Schema.String),
  hasUpstream: Schema.Boolean,
  aheadCount: NonNegativeInt,
  behindCount: NonNegativeInt,
  hasHead: Schema.Boolean,
  hasConflicts: Schema.Boolean,
  staged: Schema.Array(ScmFileEntry),
  unstaged: Schema.Array(ScmFileEntry),
});
export type ScmStatusResult = typeof ScmStatusResult.Type;

export const ScmFileDiffInput = Schema.Struct({
  cwd: NonBlankString,
  path: NonBlankString,
  scope: ScmDiffScope,
  oldPath: Schema.optional(NonBlankString),
  isUntracked: Schema.optional(Schema.Boolean),
  hasHead: Schema.optional(Schema.Boolean),
});
export type ScmFileDiffInput = typeof ScmFileDiffInput.Type;

export const ScmFileDiffResult = Schema.Struct({
  patch: Schema.String,
  patchHash: Schema.String,
  isBinary: Schema.Boolean,
  isTooLarge: Schema.Boolean,
  isUntracked: Schema.Boolean,
});
export type ScmFileDiffResult = typeof ScmFileDiffResult.Type;

export const ScmStageInput = Schema.Struct({
  cwd: NonBlankString,
  paths: Schema.optional(Schema.Array(NonBlankString)),
  all: Schema.optional(Schema.Boolean),
});
export type ScmStageInput = typeof ScmStageInput.Type;

export const ScmUnstageInput = Schema.Struct({
  cwd: NonBlankString,
  paths: Schema.optional(Schema.Array(NonBlankString)),
  all: Schema.optional(Schema.Boolean),
});
export type ScmUnstageInput = typeof ScmUnstageInput.Type;

export const ScmDiscardInput = Schema.Struct({
  cwd: NonBlankString,
  paths: Schema.optional(Schema.Array(NonBlankString)),
  all: Schema.optional(Schema.Boolean),
  includeUntracked: Schema.optional(Schema.Boolean),
});
export type ScmDiscardInput = typeof ScmDiscardInput.Type;

export const ScmLineSelectionRange = Schema.Struct({
  start: PositiveInt,
  end: PositiveInt,
  side: ScmLineSelectionSide,
  endSide: Schema.optional(ScmLineSelectionSide),
});
export type ScmLineSelectionRange = typeof ScmLineSelectionRange.Type;

export const ScmApplyLineSelectionInput = Schema.Struct({
  cwd: NonBlankString,
  path: NonBlankString,
  scope: ScmDiffScope,
  action: ScmLineAction,
  viewMode: Schema.Literals(["split", "unified"]),
  selection: ScmLineSelectionRange,
  expectedPatchHash: Schema.String,
});
export type ScmApplyLineSelectionInput = typeof ScmApplyLineSelectionInput.Type;

export const ScmGenerateCommitMessageInput = Schema.Struct({
  cwd: NonBlankString,
  threadId: Schema.optional(ThreadId),
  projectId: Schema.optional(ProjectId),
});
export type ScmGenerateCommitMessageInput = typeof ScmGenerateCommitMessageInput.Type;

export const ScmGenerateCommitMessageResult = Schema.Struct({
  message: Schema.String,
});
export type ScmGenerateCommitMessageResult = typeof ScmGenerateCommitMessageResult.Type;

export const ScmCommitStagedInput = Schema.Struct({
  cwd: NonBlankString,
  message: TrimmedNonEmptyString.check(Schema.isMaxLength(10_000)),
});
export type ScmCommitStagedInput = typeof ScmCommitStagedInput.Type;

export const ScmCommitStagedResult = Schema.Struct({
  commitSha: Schema.String,
  subject: Schema.String,
});
export type ScmCommitStagedResult = typeof ScmCommitStagedResult.Type;

export const ScmPanelErrorCode = Schema.Literals([
  "not_a_repo",
  "invalid_path",
  "stale_diff",
  "no_changes_selected",
  "nothing_staged",
  "index_locked",
  "commit_failed",
  "git_failed",
  "generation_failed",
]);
export type ScmPanelErrorCode = typeof ScmPanelErrorCode.Type;

export class ScmPanelError extends Schema.TaggedError<ScmPanelError>()("ScmPanelError", {
  code: ScmPanelErrorCode,
  message: Schema.String,
  detail: Schema.optional(Schema.String),
}) {}
