import {
  BoardError,
  BoardVersionConflict,
  GithubProjectsRpcError,
  GithubProjectsSyncRpcError,
  WS_METHODS,
  type BoardId,
  type BoardSyncErrorCode,
  type EnvironmentId,
} from "@t3tools/contracts";
import * as Cause from "effect/Cause";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Option from "effect/Option";
import * as Schema from "effect/Schema";
import * as Stream from "effect/Stream";
import { Atom, AtomRegistry } from "effect/reactivity";
import { mFallback, msg, type M } from "gt-i18n";

import type { EnvironmentRegistry } from "../connection/registry.ts";
import { errorDisplayMessage } from "../errors/index.ts";
import type { EnvironmentRpcInput, EnvironmentUnaryRpcTag } from "../rpc/client.ts";
import { createCommandPermissions } from "./commandPermissions.ts";
import {
  createAtomCommandScheduler,
  createEnvironmentRpcCommand,
  createEnvironmentRpcSubscriptionAtomFamily,
  createGuardedEnvironmentRpcQueryAtomFamily,
} from "./runtime.ts";

export const isBoardVersionConflict = Schema.is(BoardVersionConflict);
export const isBoardError = Schema.is(BoardError);
export const isGithubProjectsRpcError = Schema.is(GithubProjectsRpcError);
export const isGithubProjectsSyncRpcError = Schema.is(GithubProjectsSyncRpcError);

export function extractBoardVersionConflict(
  cause: Cause.Cause<unknown>,
): BoardVersionConflict | null {
  const failure = Option.getOrNull(Cause.findErrorOption(cause));
  if (isBoardVersionConflict(failure)) return failure;
  const squashed = Cause.squash(cause);
  return isBoardVersionConflict(squashed) ? squashed : null;
}

export function extractBoardError(cause: Cause.Cause<unknown>): BoardError | null {
  const failure = Option.getOrNull(Cause.findErrorOption(cause));
  if (isBoardError(failure)) return failure;
  const squashed = Cause.squash(cause);
  return isBoardError(squashed) ? squashed : null;
}

export function extractGithubProjectsRpcError(
  cause: Cause.Cause<unknown>,
): GithubProjectsRpcError | null {
  const failure = Option.getOrNull(Cause.findErrorOption(cause));
  if (isGithubProjectsRpcError(failure)) return failure;
  const squashed = Cause.squash(cause);
  return isGithubProjectsRpcError(squashed) ? squashed : null;
}

export function extractGithubProjectsSyncRpcError(
  cause: Cause.Cause<unknown>,
): GithubProjectsSyncRpcError | null {
  const failure = Option.getOrNull(Cause.findErrorOption(cause));
  if (isGithubProjectsSyncRpcError(failure)) return failure;
  const squashed = Cause.squash(cause);
  return isGithubProjectsSyncRpcError(squashed) ? squashed : null;
}

export function boardErrorMessage(error: BoardError, resolve: M = mFallback): string {
  switch (error.reason) {
    case "not-found":
      return resolve(msg("The board or item could not be found."));
    case "invalid-position":
      return resolve(msg("The target position is no longer valid."));
    case "invalid-field":
      return resolve(msg("One or more field values are invalid."));
    case "invalid-project":
      return resolve(msg("The selected project could not be found."));
    case "column-not-empty":
      return resolve(msg("Move tasks out of this column before deleting it."));
    case "last-column":
      return resolve(msg("A board must keep at least one column."));
    case "cycle":
      return resolve(msg("That dependency would create a circular cycle."));
    case "invalid-dependency":
      return resolve(msg("A task cannot depend on itself or a task from another board."));
    case "invalid-parent":
      return resolve(msg("That parent task is not valid."));
    case "no-undo":
      return resolve(msg("There is nothing left to undo on this board."));
    case "read-only":
      return resolve(msg("This board is read-only and cannot be edited."));
    case "storage":
      return resolve(msg("A storage error occurred while saving the board."));
    case "run-not-allowed":
      return resolve(msg("Running agents on this board is not allowed."));
  }
}

export function boardFailureMessage(cause: Cause.Cause<unknown>, resolve: M = mFallback): string {
  const conflict = extractBoardVersionConflict(cause);
  if (conflict !== null) {
    return resolve(msg("This board was updated elsewhere. Refresh to load the latest changes."));
  }
  const boardError = extractBoardError(cause);
  if (boardError !== null) {
    return boardErrorMessage(boardError, resolve);
  }
  const squashed = Cause.squash(cause);
  if (squashed instanceof Error) {
    return errorDisplayMessage(squashed, resolve) ?? resolve(msg("The board request failed."));
  }
  return resolve(msg("The board request failed."));
}

export function githubProjectsFailureMessage(
  cause: Cause.Cause<unknown>,
  resolve: M = mFallback,
): string {
  const githubError = extractGithubProjectsRpcError(cause);
  if (githubError !== null) {
    switch (githubError.code) {
      case "unauthenticated":
        return resolve(
          msg(
            "GitHub authentication is required. Sign in to GitHub in Source Control settings and try again.",
          ),
        );
      case "forbidden":
        return resolve(
          msg(
            "GitHub denied access to this project. Check that your token includes read:project scope and organization access.",
          ),
        );
      case "insufficient-scope":
        return resolve(
          msg(
            "Your GitHub token is missing the required project scope. Reconnect GitHub with project access and try again.",
          ),
        );
      case "already-linked":
        return githubError.existingBoardName
          ? resolve(
              msg`This GitHub project is already linked to board "${{ name: githubError.existingBoardName }}".`,
            )
          : resolve(msg("This GitHub project is already linked to another board."));
      case "rate-limited":
        return resolve(msg("GitHub API rate limit reached. Wait a few minutes before retrying."));
      case "not-found":
        return resolve(msg("The requested GitHub project or organization could not be found."));
      case "validation":
        return githubError.message || resolve(msg("Invalid GitHub project selection."));
      case "transport":
        return resolve(msg("Could not reach GitHub. Check your network connection and try again."));
      case "board-error":
        return githubError.message || resolve(msg("Failed to save the imported board."));
    }
  }
  return boardFailureMessage(cause, resolve);
}

export function boardSyncErrorMessage(code: BoardSyncErrorCode, resolve: M = mFallback): string {
  switch (code) {
    case "auth-expired":
      return resolve(
        msg(
          "GitHub authentication expired or is missing. Sign in to GitHub in Source Control settings and sync again.",
        ),
      );
    case "missing-scope":
      return resolve(
        msg(
          "Your GitHub token is missing the required project scope. Reconnect GitHub with project permissions.",
        ),
      );
    case "rate-limited":
      return resolve(
        msg("GitHub API rate limit reached. Wait until the retry time before syncing."),
      );
    case "offline":
      return resolve(msg("Could not reach GitHub. Check your network connection and try again."));
    case "not-found":
      return resolve(msg("The linked GitHub project or one of its items could not be found."));
    case "conflict":
      return resolve(msg("Sync conflicts were detected. Review and resolve each conflict below."));
    case "partial-failure":
      return resolve(msg("Some items failed to sync with GitHub. Retry sync to try again."));
    case "unknown":
      return resolve(msg("GitHub sync failed unexpectedly."));
  }
}

export function githubProjectsSyncFailureMessage(
  cause: Cause.Cause<unknown>,
  resolve: M = mFallback,
): string {
  const syncError = extractGithubProjectsSyncRpcError(cause);
  if (syncError !== null) {
    switch (syncError.code) {
      case "unauthenticated":
        return resolve(
          msg(
            "GitHub authentication expired or is missing. Sign in to GitHub in Source Control settings and sync again.",
          ),
        );
      case "missing-scope":
        return resolve(
          msg(
            "Your GitHub token is missing the required project scope. Reconnect GitHub with project permissions.",
          ),
        );
      case "rate-limited":
        return resolve(
          msg("GitHub API rate limit reached. Wait until the retry time before syncing."),
        );
      case "not-found":
        return resolve(msg("The linked GitHub project or item could not be found."));
      case "read-only":
        return resolve(msg("Read-only boards cannot push local changes to GitHub."));
      case "not-linked":
        return resolve(msg("This board is not linked to a GitHub project."));
      case "validation":
        return syncError.message || resolve(msg("The GitHub sync request is not valid."));
      case "conflict":
        return resolve(msg("Sync conflicts must be resolved before pushing changes."));
      case "transport":
        return resolve(msg("Could not reach GitHub. Check your network connection and try again."));
      case "storage":
        return resolve(msg("A storage error occurred while saving sync state."));
    }
  }
  return boardFailureMessage(cause, resolve);
}

type BoardTargetRef = {
  readonly environmentId: EnvironmentId;
  readonly boardId?: BoardId;
  readonly destinationBoardId?: BoardId;
};

export function createBoardEnvironmentAtoms<R, E>(
  runtime: Atom.AtomRuntime<EnvironmentRegistry | R, E>,
) {
  const commandScheduler = createAtomCommandScheduler();
  const serialPerEnvironment = {
    mode: "serial",
    key: ({ environmentId }: { readonly environmentId: string }) => environmentId,
  } as const;

  const changes = createEnvironmentRpcSubscriptionAtomFamily(runtime, {
    label: "environment-data:boards:changes",
    tag: WS_METHODS.boardsSubscribe,
    idleTtlMs: 30_000,
    transform: (stream) =>
      Stream.scan(
        stream,
        () => 0,
        (revision: number) => revision + 1,
      ),
  });

  const guardedQuery = <TTag extends EnvironmentUnaryRpcTag>(
    label: string,
    tag: TTag,
    staleTimeMs: number,
  ) =>
    createGuardedEnvironmentRpcQueryAtomFamily(runtime, {
      label,
      tag,
      staleTimeMs,
      refreshTrigger: ({ environmentId }) => changes({ environmentId, input: {} }),
    });

  const list = guardedQuery("environment-data:boards:list", WS_METHODS.boardsList, 10_000);
  const detail = guardedQuery("environment-data:boards:detail", WS_METHODS.boardsGet, 10_000);
  const readiness = guardedQuery(
    "environment-data:boards:readiness",
    WS_METHODS.boardsReadiness,
    10_000,
  );
  const activity = guardedQuery(
    "environment-data:boards:activity",
    WS_METHODS.boardsActivity,
    10_000,
  );
  const githubStatus = guardedQuery(
    "environment-data:boards:github-status",
    WS_METHODS.boardsGithubStatus,
    10_000,
  );

  const refreshLists = (registry: AtomRegistry.AtomRegistry, environmentId: EnvironmentId) => {
    registry.refresh(list({ environmentId, input: {} }));
    registry.refresh(list({ environmentId, input: { includeArchived: false } }));
    registry.refresh(list({ environmentId, input: { includeArchived: true } }));
  };

  const refreshBoard = (
    registry: AtomRegistry.AtomRegistry,
    environmentId: EnvironmentId,
    boardId: BoardId,
  ) => {
    registry.refresh(detail({ environmentId, input: { boardId } }));
    registry.refresh(readiness({ environmentId, input: { boardId } }));
    registry.refresh(activity({ environmentId, input: { boardId } }));
    registry.refresh(githubStatus({ environmentId, input: { boardId } }));
  };

  const refreshAfterMutation = (registry: AtomRegistry.AtomRegistry, target: BoardTargetRef) =>
    Effect.sync(() => {
      refreshLists(registry, target.environmentId);
      if (target.boardId !== undefined) {
        refreshBoard(registry, target.environmentId, target.boardId);
      }
      if (target.destinationBoardId !== undefined) {
        refreshBoard(registry, target.environmentId, target.destinationBoardId);
      }
    });

  const refreshOnConflict = (
    registry: AtomRegistry.AtomRegistry,
    target: BoardTargetRef,
    exit: Exit.Exit<unknown, unknown>,
  ) => {
    if (Exit.isFailure(exit) && extractBoardVersionConflict(exit.cause) !== null) {
      return refreshAfterMutation(registry, target);
    }
    return Effect.void;
  };

  const boardMutation = <TTag extends EnvironmentUnaryRpcTag>(
    label: string,
    tag: TTag,
    extractBoards: (input: EnvironmentRpcInput<TTag>) => {
      readonly boardId?: BoardId;
      readonly destinationBoardId?: BoardId;
    },
  ) =>
    createEnvironmentRpcCommand(runtime, {
      label,
      tag,
      scheduler: commandScheduler,
      concurrency: serialPerEnvironment,
      onSuccess: ({ environmentId, input }, registry) =>
        refreshAfterMutation(registry, { environmentId, ...extractBoards(input) }),
      onSettled: ({ environmentId, input }, registry, exit) =>
        refreshOnConflict(registry, { environmentId, ...extractBoards(input) }, exit),
    });

  const withBoardId = (input: { readonly boardId: BoardId }) => ({ boardId: input.boardId });
  const withTransferBoards = (input: {
    readonly boardId: BoardId;
    readonly destinationBoardId: BoardId;
  }) => ({
    boardId: input.boardId,
    destinationBoardId: input.destinationBoardId,
  });

  const readPermission = createCommandPermissions(runtime, WS_METHODS.boardsList);
  const writePermission = createCommandPermissions(runtime, WS_METHODS.boardsUpdate);
  const runPermission = createCommandPermissions(runtime, WS_METHODS.boardsRunTask);
  const syncPermission = createCommandPermissions(runtime, WS_METHODS.boardsGithubSync);

  return {
    changes,
    list,
    detail,
    readiness,
    activity,
    githubStatus,
    refreshLists,
    refreshBoard,
    readPermissionAtom: readPermission.permissionAtom,
    writePermissionAtom: writePermission.permissionAtom,
    runPermissionAtom: runPermission.permissionAtom,
    syncPermissionAtom: syncPermission.permissionAtom,
    create: boardMutation("environment-data:boards:create", WS_METHODS.boardsCreate, () => ({})),
    update: boardMutation("environment-data:boards:update", WS_METHODS.boardsUpdate, withBoardId),
    duplicate: boardMutation(
      "environment-data:boards:duplicate",
      WS_METHODS.boardsDuplicate,
      withBoardId,
    ),
    archive: boardMutation(
      "environment-data:boards:archive",
      WS_METHODS.boardsArchive,
      withBoardId,
    ),
    delete: boardMutation("environment-data:boards:delete", WS_METHODS.boardsDelete, withBoardId),
    createColumn: boardMutation(
      "environment-data:boards:create-column",
      WS_METHODS.boardsCreateColumn,
      withBoardId,
    ),
    updateColumn: boardMutation(
      "environment-data:boards:update-column",
      WS_METHODS.boardsUpdateColumn,
      withBoardId,
    ),
    reorderColumn: boardMutation(
      "environment-data:boards:reorder-column",
      WS_METHODS.boardsReorderColumn,
      withBoardId,
    ),
    deleteColumn: boardMutation(
      "environment-data:boards:delete-column",
      WS_METHODS.boardsDeleteColumn,
      withBoardId,
    ),
    createTask: boardMutation(
      "environment-data:boards:create-task",
      WS_METHODS.boardsCreateTask,
      withBoardId,
    ),
    updateTask: boardMutation(
      "environment-data:boards:update-task",
      WS_METHODS.boardsUpdateTask,
      withBoardId,
    ),
    moveTask: boardMutation(
      "environment-data:boards:move-task",
      WS_METHODS.boardsMoveTask,
      withBoardId,
    ),
    deleteTask: boardMutation(
      "environment-data:boards:delete-task",
      WS_METHODS.boardsDeleteTask,
      withBoardId,
    ),
    bulkTasks: boardMutation(
      "environment-data:boards:bulk-tasks",
      WS_METHODS.boardsBulkTasks,
      withBoardId,
    ),
    copyTask: boardMutation(
      "environment-data:boards:copy-task",
      WS_METHODS.boardsCopyTask,
      withTransferBoards,
    ),
    transferTask: boardMutation(
      "environment-data:boards:transfer-task",
      WS_METHODS.boardsTransferTask,
      withTransferBoards,
    ),
    addDependency: boardMutation(
      "environment-data:boards:add-dependency",
      WS_METHODS.boardsAddDependency,
      withBoardId,
    ),
    removeDependency: boardMutation(
      "environment-data:boards:remove-dependency",
      WS_METHODS.boardsRemoveDependency,
      withBoardId,
    ),
    saveTemplate: boardMutation(
      "environment-data:boards:save-template",
      WS_METHODS.boardsSaveTemplate,
      withBoardId,
    ),
    deleteTemplate: boardMutation(
      "environment-data:boards:delete-template",
      WS_METHODS.boardsDeleteTemplate,
      withBoardId,
    ),
    saveFilter: boardMutation(
      "environment-data:boards:save-filter",
      WS_METHODS.boardsSaveFilter,
      withBoardId,
    ),
    deleteFilter: boardMutation(
      "environment-data:boards:delete-filter",
      WS_METHODS.boardsDeleteFilter,
      withBoardId,
    ),
    saveField: boardMutation(
      "environment-data:boards:save-field",
      WS_METHODS.boardsSaveField,
      withBoardId,
    ),
    deleteField: boardMutation(
      "environment-data:boards:delete-field",
      WS_METHODS.boardsDeleteField,
      withBoardId,
    ),
    comment: boardMutation(
      "environment-data:boards:comment",
      WS_METHODS.boardsComment,
      withBoardId,
    ),
    undo: boardMutation("environment-data:boards:undo", WS_METHODS.boardsUndo, withBoardId),
    githubDiscover: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:boards:github-discover",
      tag: WS_METHODS.boardsGithubDiscover,
      scheduler: commandScheduler,
    }),
    githubAuthorize: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:boards:github-authorize",
      tag: WS_METHODS.boardsGithubAuthorize,
      scheduler: commandScheduler,
    }),
    githubPreview: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:boards:github-preview",
      tag: WS_METHODS.boardsGithubPreview,
      scheduler: commandScheduler,
    }),
    githubImport: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:boards:github-import",
      tag: WS_METHODS.boardsGithubImport,
      scheduler: commandScheduler,
      concurrency: serialPerEnvironment,
      onSuccess: ({ environmentId }, registry, result) =>
        refreshAfterMutation(registry, { environmentId, boardId: result.board.id }),
    }),
    runTask: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:boards:run-task",
      tag: WS_METHODS.boardsRunTask,
      scheduler: commandScheduler,
      onSuccess: ({ environmentId, input }, registry) =>
        refreshAfterMutation(registry, { environmentId, boardId: input.boardId }),
    }),
    runReady: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:boards:run-ready",
      tag: WS_METHODS.boardsRunReady,
      scheduler: commandScheduler,
      onSuccess: ({ environmentId, input }, registry) =>
        refreshAfterMutation(registry, { environmentId, boardId: input.boardId }),
    }),
    cancelRun: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:boards:run-cancel",
      tag: WS_METHODS.boardsRunCancel,
      scheduler: commandScheduler,
      onSuccess: ({ environmentId, input }, registry) =>
        refreshAfterMutation(registry, { environmentId, boardId: input.boardId }),
    }),
    githubSync: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:boards:github-sync",
      tag: WS_METHODS.boardsGithubSync,
      scheduler: commandScheduler,
      concurrency: serialPerEnvironment,
      onSettled: ({ environmentId, input }, registry) =>
        refreshAfterMutation(registry, { environmentId, boardId: input.boardId }),
    }),
    githubStatusCommand: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:boards:github-status-command",
      tag: WS_METHODS.boardsGithubStatus,
      scheduler: commandScheduler,
    }),
    githubResolveConflict: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:boards:github-resolve-conflict",
      tag: WS_METHODS.boardsGithubResolveConflict,
      scheduler: commandScheduler,
      concurrency: serialPerEnvironment,
      onSettled: ({ environmentId, input }, registry) =>
        refreshAfterMutation(registry, { environmentId, boardId: input.boardId }),
    }),
    githubSetSyncMode: createEnvironmentRpcCommand(runtime, {
      label: "environment-data:boards:github-set-sync-mode",
      tag: WS_METHODS.boardsGithubSetSyncMode,
      scheduler: commandScheduler,
      concurrency: serialPerEnvironment,
      onSettled: ({ environmentId, input }, registry) =>
        refreshAfterMutation(registry, { environmentId, boardId: input.boardId }),
    }),
  };
}
