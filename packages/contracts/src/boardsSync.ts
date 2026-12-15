import * as Schema from "effect/Schema";
import { IsoDateTime, NonNegativeInt, TrimmedNonEmptyString } from "./baseSchemas.ts";
import { Board, BoardId, BoardSyncState, BoardTaskId } from "./boards.ts";

export const BOARD_AUTO_SYNC_MIN_INTERVAL_MS = 30_000;
export const BOARD_AUTO_SYNC_MAX_INTERVAL_MS = 3_600_000;
export const BOARD_AUTO_SYNC_DEFAULT_INTERVAL_MS = 300_000;

export const BoardSyncMode = Schema.Literals(["import", "readonly", "sync"]);
export type BoardSyncMode = typeof BoardSyncMode.Type;

export const BoardSyncErrorCode = Schema.Literals([
  "auth-expired",
  "missing-scope",
  "rate-limited",
  "offline",
  "not-found",
  "conflict",
  "partial-failure",
  "unknown",
]);
export type BoardSyncErrorCode = typeof BoardSyncErrorCode.Type;

export const BoardSyncUnsupportedField = Schema.Struct({
  fieldId: Schema.String,
  fieldName: Schema.String,
  kind: Schema.String,
  reason: Schema.String,
});
export type BoardSyncUnsupportedField = typeof BoardSyncUnsupportedField.Type;

export const BoardSyncRunSummary = Schema.Struct({
  pulled: NonNegativeInt,
  pushed: NonNegativeInt,
  createdRemote: NonNegativeInt,
  conflicts: NonNegativeInt,
  skipped: NonNegativeInt,
  failed: NonNegativeInt,
  startedAt: IsoDateTime,
  finishedAt: IsoDateTime,
});
export type BoardSyncRunSummary = typeof BoardSyncRunSummary.Type;

export const BoardSyncItemFailure = Schema.Struct({
  taskId: Schema.NullOr(BoardTaskId),
  githubItemId: Schema.NullOr(Schema.String),
  code: BoardSyncErrorCode,
  message: Schema.String,
});
export type BoardSyncItemFailure = typeof BoardSyncItemFailure.Type;

export const BoardSyncAutoConfig = Schema.Struct({
  enabled: Schema.Boolean,
  intervalMs: Schema.Int.check(
    Schema.isGreaterThanOrEqualTo(BOARD_AUTO_SYNC_MIN_INTERVAL_MS),
    Schema.isLessThanOrEqualTo(BOARD_AUTO_SYNC_MAX_INTERVAL_MS),
  ),
});
export type BoardSyncAutoConfig = typeof BoardSyncAutoConfig.Type;

export const GithubProjectsSyncInput = Schema.Struct({
  boardId: BoardId,
  force: Schema.optionalKey(Schema.Boolean),
});
export type GithubProjectsSyncInput = typeof GithubProjectsSyncInput.Type;

export const GithubProjectsSyncResult = Schema.Struct({
  board: Board,
  syncState: BoardSyncState,
  autoSync: BoardSyncAutoConfig,
  summary: BoardSyncRunSummary,
  unsupportedFields: Schema.Array(BoardSyncUnsupportedField),
  itemFailures: Schema.Array(BoardSyncItemFailure),
  lastErrorCode: Schema.NullOr(BoardSyncErrorCode),
  lastErrorMessage: Schema.NullOr(Schema.String),
  nextRetryAt: Schema.NullOr(IsoDateTime),
});
export type GithubProjectsSyncResult = typeof GithubProjectsSyncResult.Type;

export const GithubProjectsStatusInput = Schema.Struct({
  boardId: BoardId,
});
export type GithubProjectsStatusInput = typeof GithubProjectsStatusInput.Type;

export const GithubProjectsStatusResult = Schema.Struct({
  boardId: BoardId,
  linked: Schema.Boolean,
  syncState: Schema.NullOr(BoardSyncState),
  autoSync: BoardSyncAutoConfig,
  lastErrorCode: Schema.NullOr(BoardSyncErrorCode),
  lastErrorMessage: Schema.NullOr(Schema.String),
  nextRetryAt: Schema.NullOr(IsoDateTime),
  unsupportedFields: Schema.Array(BoardSyncUnsupportedField),
  lastRunSummary: Schema.NullOr(BoardSyncRunSummary),
});
export type GithubProjectsStatusResult = typeof GithubProjectsStatusResult.Type;

export const GithubProjectsResolveConflictInput = Schema.Struct({
  boardId: BoardId,
  taskId: BoardTaskId,
  field: TrimmedNonEmptyString,
  resolution: Schema.Literals(["local", "remote"]),
});
export type GithubProjectsResolveConflictInput = typeof GithubProjectsResolveConflictInput.Type;

export const GithubProjectsResolveConflictResult = Schema.Struct({
  board: Board,
  syncState: BoardSyncState,
  remainingConflicts: NonNegativeInt,
});
export type GithubProjectsResolveConflictResult = typeof GithubProjectsResolveConflictResult.Type;

export const GithubProjectsSetSyncModeInput = Schema.Struct({
  boardId: BoardId,
  mode: BoardSyncMode,
  autoSyncEnabled: Schema.optionalKey(Schema.Boolean),
  autoSyncIntervalMs: Schema.optionalKey(
    Schema.Int.check(
      Schema.isGreaterThanOrEqualTo(BOARD_AUTO_SYNC_MIN_INTERVAL_MS),
      Schema.isLessThanOrEqualTo(BOARD_AUTO_SYNC_MAX_INTERVAL_MS),
    ),
  ),
});
export type GithubProjectsSetSyncModeInput = typeof GithubProjectsSetSyncModeInput.Type;

export const GithubProjectsSetSyncModeResult = Schema.Struct({
  board: Board,
  syncState: BoardSyncState,
  autoSync: BoardSyncAutoConfig,
});
export type GithubProjectsSetSyncModeResult = typeof GithubProjectsSetSyncModeResult.Type;

export class GithubProjectsSyncRpcError extends Schema.TaggedError<GithubProjectsSyncRpcError>()(
  "GithubProjectsSyncRpcError",
  {
    code: Schema.Literals([
      "unauthenticated",
      "missing-scope",
      "not-found",
      "rate-limited",
      "read-only",
      "not-linked",
      "validation",
      "conflict",
      "transport",
      "storage",
    ]),
    message: Schema.String,
    retryAt: Schema.optionalKey(IsoDateTime),
  },
) {}
