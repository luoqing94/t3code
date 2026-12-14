import { WS_METHODS } from "@t3tools/contracts";
import { createEnvironmentRpcCommand } from "@t3tools/client-runtime/state/runtime";

import { connectionAtomRuntime } from "../connection/runtime";

export const scmPanelEnvironment = {
  status: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "scm:status",
    tag: WS_METHODS.scmStatus,
  }),
  fileDiff: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "scm:fileDiff",
    tag: WS_METHODS.scmFileDiff,
  }),
  stage: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "scm:stage",
    tag: WS_METHODS.scmStage,
  }),
  unstage: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "scm:unstage",
    tag: WS_METHODS.scmUnstage,
  }),
  discard: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "scm:discard",
    tag: WS_METHODS.scmDiscard,
  }),
  applyLineSelection: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "scm:applyLineSelection",
    tag: WS_METHODS.scmApplyLineSelection,
  }),
  generateCommitMessage: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "scm:generateCommitMessage",
    tag: WS_METHODS.scmGenerateCommitMessage,
  }),
  commitStaged: createEnvironmentRpcCommand(connectionAtomRuntime, {
    label: "scm:commitStaged",
    tag: WS_METHODS.scmCommitStaged,
  }),
};
