import {
  BOARD_AUTO_SYNC_DEFAULT_INTERVAL_MS,
  BoardFieldId,
  BoardId,
  BoardSyncErrorCode,
  BoardSyncRunSummary,
  BoardSyncState,
  BoardSyncUnsupportedField,
  BoardTaskId,
  IsoDateTime,
  NonNegativeInt,
  canonicalJsonDigest,
} from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { VanatorDatabase } from "../policy/VanatorStore.ts";

export const SyncItemContentType = Schema.Literals([
  "issue",
  "pull_request",
  "draft_issue",
  "redacted",
]);
export type SyncItemContentType = typeof SyncItemContentType.Type;

export const SyncItemSnapshot = Schema.Struct({
  title: Schema.String,
  descriptionMd: Schema.String,
  statusOptionId: Schema.NullOr(Schema.String),
  customFields: Schema.Record(
    BoardFieldId,
    Schema.Union([Schema.String, Schema.Finite, Schema.Null]),
  ),
  labels: Schema.optionalKey(Schema.Array(Schema.String)),
  assigneeLogin: Schema.optionalKey(Schema.NullOr(Schema.String)),
  repo: Schema.optionalKey(Schema.NullOr(Schema.String)),
  unreconciledFields: Schema.optionalKey(Schema.Array(Schema.String)),
});
export type SyncItemSnapshot = typeof SyncItemSnapshot.Type;

export const BoardSyncMeta = Schema.Struct({
  autoSyncEnabled: Schema.Boolean,
  autoSyncIntervalMs: Schema.Int,
  nextRetryAt: Schema.NullOr(IsoDateTime),
  lastErrorCode: Schema.NullOr(BoardSyncErrorCode),
  lastErrorMessage: Schema.NullOr(Schema.String),
  unsupportedFields: Schema.Array(BoardSyncUnsupportedField),
  lastRunSummary: Schema.NullOr(BoardSyncRunSummary),
  projectUpdatedAt: Schema.NullOr(Schema.String),
  consecutiveFailures: NonNegativeInt,
});
export type BoardSyncMeta = typeof BoardSyncMeta.Type;

export interface SyncItemRecord {
  readonly boardId: BoardId;
  readonly taskId: BoardTaskId;
  readonly githubItemId: string | null;
  readonly githubContentId: string | null;
  readonly contentType: SyncItemContentType;
  readonly issueState: string | null;
  readonly baseSnapshot: SyncItemSnapshot;
  readonly baseHash: string;
  readonly remoteUpdatedAt: string | null;
  readonly lastSyncedAt: string;
  readonly deletedLocally: boolean;
}

export function defaultBoardSyncMeta(overrides?: Partial<BoardSyncMeta>): BoardSyncMeta {
  return {
    autoSyncEnabled: false,
    autoSyncIntervalMs: BOARD_AUTO_SYNC_DEFAULT_INTERVAL_MS,
    nextRetryAt: null,
    lastErrorCode: null,
    lastErrorMessage: null,
    unsupportedFields: [],
    lastRunSummary: null,
    projectUpdatedAt: null,
    consecutiveFailures: 0,
    ...overrides,
  };
}

export function hashSyncSnapshot(snapshot: SyncItemSnapshot): string {
  return canonicalJsonDigest(snapshot);
}

const decodeSyncState = Schema.decodeUnknownEffect(Schema.fromJsonString(BoardSyncState));
const encodeSyncState = Schema.encodeEffect(Schema.fromJsonString(BoardSyncState));
const decodeSyncMeta = Schema.decodeUnknownEffect(Schema.fromJsonString(BoardSyncMeta));
const encodeSyncMeta = Schema.encodeEffect(Schema.fromJsonString(BoardSyncMeta));
const decodeSnapshot = Schema.decodeUnknownEffect(Schema.fromJsonString(SyncItemSnapshot));
const encodeSnapshot = Schema.encodeEffect(Schema.fromJsonString(SyncItemSnapshot));
const decodeContentType = Schema.decodeUnknownEffect(SyncItemContentType);

type DataRow = { readonly data: string };
type ItemRow = {
  readonly board_id: string;
  readonly task_id: string;
  readonly github_item_id: string | null;
  readonly github_content_id: string | null;
  readonly content_type: string;
  readonly issue_state: string | null;
  readonly base_snapshot: string;
  readonly base_hash: string;
  readonly remote_updated_at: string | null;
  readonly last_synced_at: string;
  readonly deleted_locally: number;
};

export const make = Effect.gen(function* () {
  const sql = yield* VanatorDatabase;

  const getState = Effect.fn("BoardSyncRepository.getState")(function* (boardId: BoardId) {
    const [row] =
      yield* sql<DataRow>`SELECT data FROM board_sync_state WHERE board_id = ${boardId}`;
    if (!row) return null;
    return yield* decodeSyncState(row.data);
  });

  const saveState = Effect.fn("BoardSyncRepository.saveState")(function* (state: BoardSyncState) {
    const encoded = yield* encodeSyncState(state);
    yield* sql`
      INSERT INTO board_sync_state(board_id, data)
      VALUES (${state.boardId}, ${encoded})
      ON CONFLICT(board_id) DO UPDATE SET data = excluded.data
    `;
  });

  const getMeta = Effect.fn("BoardSyncRepository.getMeta")(function* (boardId: BoardId) {
    const [row] = yield* sql<DataRow>`SELECT data FROM board_sync_meta WHERE board_id = ${boardId}`;
    if (!row) return null;
    return yield* decodeSyncMeta(row.data);
  });

  const saveMeta = Effect.fn("BoardSyncRepository.saveMeta")(function* (
    boardId: BoardId,
    meta: BoardSyncMeta,
  ) {
    const encoded = yield* encodeSyncMeta(meta);
    yield* sql`
      INSERT INTO board_sync_meta(board_id, data)
      VALUES (${boardId}, ${encoded})
      ON CONFLICT(board_id) DO UPDATE SET data = excluded.data
    `;
  });

  const listItems = Effect.fn("BoardSyncRepository.listItems")(function* (boardId: BoardId) {
    const rows = yield* sql<ItemRow>`
      SELECT
        board_id,
        task_id,
        github_item_id,
        github_content_id,
        content_type,
        issue_state,
        base_snapshot,
        base_hash,
        remote_updated_at,
        last_synced_at,
        deleted_locally
      FROM board_sync_items
      WHERE board_id = ${boardId}
    `;
    return yield* Effect.forEach(rows, (row) =>
      Effect.gen(function* () {
        const baseSnapshot = yield* decodeSnapshot(row.base_snapshot);
        const contentType = yield* decodeContentType(row.content_type);
        return {
          boardId: BoardId.make(row.board_id),
          taskId: BoardTaskId.make(row.task_id),
          githubItemId: row.github_item_id,
          githubContentId: row.github_content_id,
          contentType,
          issueState: row.issue_state,
          baseSnapshot,
          baseHash: row.base_hash,
          remoteUpdatedAt: row.remote_updated_at,
          lastSyncedAt: row.last_synced_at,
          deletedLocally: row.deleted_locally !== 0,
        } satisfies SyncItemRecord;
      }),
    );
  });

  const upsertItem = Effect.fn("BoardSyncRepository.upsertItem")(function* (
    record: SyncItemRecord,
  ) {
    const snapshotJson = yield* encodeSnapshot(record.baseSnapshot);
    const deleted = record.deletedLocally ? 1 : 0;
    yield* sql`
      INSERT INTO board_sync_items(
        board_id,
        task_id,
        github_item_id,
        github_content_id,
        content_type,
        issue_state,
        base_snapshot,
        base_hash,
        remote_updated_at,
        last_synced_at,
        deleted_locally
      )
      VALUES (
        ${record.boardId},
        ${record.taskId},
        ${record.githubItemId},
        ${record.githubContentId},
        ${record.contentType},
        ${record.issueState},
        ${snapshotJson},
        ${record.baseHash},
        ${record.remoteUpdatedAt},
        ${record.lastSyncedAt},
        ${deleted}
      )
      ON CONFLICT(board_id, task_id) DO UPDATE SET
        github_item_id = excluded.github_item_id,
        github_content_id = excluded.github_content_id,
        content_type = excluded.content_type,
        issue_state = excluded.issue_state,
        base_snapshot = excluded.base_snapshot,
        base_hash = excluded.base_hash,
        remote_updated_at = excluded.remote_updated_at,
        last_synced_at = excluded.last_synced_at,
        deleted_locally = excluded.deleted_locally
    `;
  });

  const markItemDeletedLocally = Effect.fn("BoardSyncRepository.markItemDeletedLocally")(function* (
    boardId: BoardId,
    taskId: BoardTaskId,
    deletedLocally: boolean,
  ) {
    yield* sql`
      UPDATE board_sync_items
      SET deleted_locally = ${deletedLocally ? 1 : 0}
      WHERE board_id = ${boardId} AND task_id = ${taskId}
    `;
  });

  const writeImportedBoardSyncData = Effect.fn("BoardSyncRepository.writeImportedBoardSyncData")(
    function* (input: {
      readonly state: BoardSyncState;
      readonly meta: BoardSyncMeta;
      readonly items: ReadonlyArray<SyncItemRecord>;
    }) {
      yield* saveState(input.state);
      yield* saveMeta(input.state.boardId, input.meta);
      for (const item of input.items) {
        yield* upsertItem(item);
      }
    },
  );

  const initializeImportedBoard = Effect.fn("BoardSyncRepository.initializeImportedBoard")(
    function* (input: {
      readonly state: BoardSyncState;
      readonly meta: BoardSyncMeta;
      readonly items: ReadonlyArray<SyncItemRecord>;
    }) {
      yield* sql.withTransaction(writeImportedBoardSyncData(input));
    },
  );

  const resetStaleSyncingStates = Effect.fn("BoardSyncRepository.resetStaleSyncingStates")(
    function* () {
      const rows = yield* sql<DataRow>`
        SELECT data FROM board_sync_state
        WHERE json_extract(data, '$.status') = 'syncing'
      `;
      for (const row of rows) {
        const state = yield* decodeSyncState(row.data);
        yield* saveState({
          ...state,
          status: state.conflicts.length > 0 ? "conflict" : "idle",
        });
      }
      return rows.length;
    },
  );

  const findBoardByGithubProject = Effect.fn("BoardSyncRepository.findBoardByGithubProject")(
    function* (projectId: string, host: string) {
      const normalizedHost = host.trim().toLowerCase() || "github.com";
      const rows = yield* sql<{ readonly id: string; readonly name: string }>`
        SELECT
          id,
          json_extract(data, '$.name') AS name
        FROM boards
        WHERE json_extract(data, '$.githubLink.projectId') = ${projectId}
          AND lower(COALESCE(json_extract(data, '$.githubLink.host'), 'github.com')) = ${normalizedHost}
        LIMIT 1
      `;
      const row = rows[0];
      if (!row) return null;
      return { id: BoardId.make(row.id), name: row.name };
    },
  );

  const listAutoSyncBoards = Effect.fn("BoardSyncRepository.listAutoSyncBoards")(function* () {
    const rows = yield* sql<{
      readonly board_id: string;
      readonly meta_data: string;
      readonly state_data: string | null;
    }>`
      SELECT
        m.board_id,
        m.data AS meta_data,
        s.data AS state_data
      FROM board_sync_meta m
      INNER JOIN boards b ON b.id = m.board_id
      LEFT JOIN board_sync_state s ON s.board_id = m.board_id
      WHERE b.archived_at IS NULL
        AND json_extract(m.data, '$.autoSyncEnabled') = 1
    `;
    return yield* Effect.forEach(rows, (row) =>
      Effect.gen(function* () {
        const meta = yield* decodeSyncMeta(row.meta_data);
        const state = row.state_data === null ? null : yield* decodeSyncState(row.state_data);
        return { boardId: BoardId.make(row.board_id), meta, state };
      }),
    );
  });

  return {
    sql,
    getState,
    saveState,
    getMeta,
    saveMeta,
    listItems,
    upsertItem,
    markItemDeletedLocally,
    writeImportedBoardSyncData,
    initializeImportedBoard,
    resetStaleSyncingStates,
    findBoardByGithubProject,
    listAutoSyncBoards,
  };
});
