import {
  Board,
  BoardActivity,
  BoardActivityId,
  BoardDetail,
  BoardError,
  BoardId,
  BoardSyncState,
  BoardTaskId,
  BoardVersionConflict,
  PositiveInt,
} from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Effect from "effect/Effect";
import * as Schema from "effect/Schema";
import { VanatorDatabase } from "../policy/VanatorStore.ts";
import { BoardSyncMeta, SyncItemContentType, SyncItemSnapshot } from "./BoardSyncRepository.ts";

const UndoSyncItem = Schema.Struct({
  boardId: BoardId,
  taskId: BoardTaskId,
  githubItemId: Schema.NullOr(Schema.String),
  githubContentId: Schema.NullOr(Schema.String),
  contentType: SyncItemContentType,
  issueState: Schema.NullOr(Schema.String),
  baseSnapshot: SyncItemSnapshot,
  baseHash: Schema.String,
  remoteUpdatedAt: Schema.NullOr(Schema.String),
  lastSyncedAt: Schema.String,
  deletedLocally: Schema.Boolean,
});

const UndoEntry = Schema.Struct({
  detail: BoardDetail,
  expected: Schema.NullOr(PositiveInt),
  activity: Schema.optionalKey(Schema.Array(BoardActivity)),
  sync: Schema.optionalKey(BoardSyncState),
  syncMeta: Schema.optionalKey(BoardSyncMeta),
  syncItems: Schema.optionalKey(Schema.Array(UndoSyncItem)),
});
const undoJson = Schema.fromJsonString(Schema.NonEmptyArray(UndoEntry));
const encodeUndo = Schema.encodeEffect(undoJson);
const decodeUndo = Schema.decodeUnknownEffect(undoJson);
const decodeBoard = Schema.decodeUnknownEffect(Schema.fromJsonString(Board));
const decodeDetail = Schema.decodeUnknownEffect(Schema.fromJsonString(BoardDetail));
const decodeActivity = Schema.decodeUnknownEffect(Schema.fromJsonString(BoardActivity));
const decodeSync = Schema.decodeUnknownEffect(Schema.fromJsonString(BoardSyncState));
const decodeSyncMeta = Schema.decodeUnknownEffect(Schema.fromJsonString(BoardSyncMeta));
const decodeSnapshot = Schema.decodeUnknownEffect(Schema.fromJsonString(SyncItemSnapshot));
const decodeContentType = Schema.decodeUnknownEffect(SyncItemContentType);
const encode = Schema.encodeEffect(Schema.fromJsonString(Schema.Unknown));
type Row = { readonly data: string };
type SyncItemDbRow = {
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

function diff<T extends { readonly id: string }>(
  before: ReadonlyArray<T>,
  after: ReadonlyArray<T>,
) {
  const old = new Map(before.map((row) => [row.id, row]));
  const changed = after.filter((row) => {
    const previous = old.get(row.id);
    old.delete(row.id);
    return previous !== row;
  });
  return { changed, removed: Array.from(old.values()) };
}

export const make = Effect.gen(function* () {
  const sql = yield* VanatorDatabase;
  const boardJson = sql`json_set(b.data, '$.columns', json((
    SELECT json_group_array(json(c.data) ORDER BY c.position)
    FROM board_columns c WHERE c.board_id = b.id
  )))`;
  const list = Effect.fn("BoardRepository.list")(function* (includeArchived: boolean) {
    const rows =
      yield* sql<Row>`SELECT ${boardJson} AS data FROM boards b WHERE b.archived_at IS NULL OR ${includeArchived ? 1 : 0} ORDER BY b.rowid`;
    return yield* Effect.forEach(rows, (row) => decodeBoard(row.data));
  });
  const get = Effect.fn("BoardRepository.get")(function* (id: BoardId, version?: number) {
    const [row] = yield* sql<Row>`
      SELECT json_object(
        'board', ${boardJson},
        'tasks', json((
          SELECT json_group_array(
            json_set(t.data, '$.blockedByTaskIds', json((
              SELECT json_group_array(d.blocked_by ORDER BY d.rowid)
              FROM board_dependencies d WHERE d.board_id = b.id AND d.task_id = t.id
            ))) ORDER BY t.column_id, t.position
          ) FROM board_tasks t WHERE t.board_id = b.id
        )),
        'customFields', json((
          SELECT json_group_array(json(data)) FROM board_custom_fields WHERE board_id = b.id
        )),
        'templates', json((
          SELECT json_group_array(json(data)) FROM board_templates WHERE board_id = b.id
        )),
        'savedFilters', json((
          SELECT json_group_array(json(data)) FROM board_saved_filters WHERE board_id = b.id
        ))
      ) AS data FROM boards b WHERE b.id = ${id}
    `;
    if (!row) return yield* new BoardError({ reason: "not-found" });
    const detail = yield* decodeDetail(row.data);
    if (version !== undefined && detail.board.version !== version)
      return yield* new BoardVersionConflict({
        boardId: id,
        expected: version,
        actual: detail.board.version,
      });
    return detail;
  });
  const activity = Effect.fn("BoardRepository.activity")(function* (
    boardId: BoardId,
    taskId?: BoardTaskId,
  ) {
    const rows =
      yield* sql<Row>`SELECT data FROM board_activity WHERE board_id=${boardId} ${taskId ? sql`AND task_id=${taskId}` : sql``} ORDER BY seq`;
    return yield* Effect.forEach(rows, (row) => decodeActivity(row.data));
  });
  const append = Effect.fn("BoardRepository.append")(function* (
    event: BoardActivity,
    owner: BoardId = event.boardId,
  ) {
    yield* sql`INSERT INTO board_activity(id,board_id,task_id,data) VALUES(${event.id},${owner},${event.taskId},${yield* encode(event)})`;
  });
  // The routing key follows the task. The immutable event keeps the board where it happened.
  const transferActivity = Effect.fn("BoardRepository.transferActivity")(function* (
    from: BoardId,
    to: BoardId,
    taskId: BoardTaskId,
  ) {
    yield* sql`UPDATE board_activity SET board_id = ${to} WHERE board_id = ${from} AND task_id = ${taskId}`;
  });
  const remove = Effect.fn("BoardRepository.remove")(function* (id: BoardId) {
    yield* sql`DELETE FROM boards WHERE id=${id}`;
  });
  const save = Effect.fn("BoardRepository.save")(function* (
    previous: BoardDetail | undefined,
    next: BoardDetail,
  ) {
    const { columns, ...board } = next.board;
    const id = board.id;
    yield* sql`
      INSERT INTO boards(id, version, archived_at, data)
      VALUES (${id}, ${board.version}, ${board.archivedAt}, ${yield* encode(board)})
      ON CONFLICT(id) DO UPDATE SET
        version = excluded.version,
        archived_at = excluded.archived_at,
        data = excluded.data
    `;
    const columnDiff = diff(previous?.board.columns ?? [], columns);
    const taskDiff = diff(previous?.tasks ?? [], next.tasks);
    for (const row of taskDiff.removed)
      yield* sql`DELETE FROM board_tasks WHERE board_id=${id} AND id=${row.id}`;
    // Temporarily vacate keys that another row in a bulk reorder may claim.
    const oldTasks = new Map(previous?.tasks.map((t) => [t.id, t]));
    for (const t of taskDiff.changed) {
      const old = oldTasks.get(t.id);
      if (old && (t.columnId !== old.columnId || t.order !== old.order)) {
        yield* sql`UPDATE board_tasks SET position='~'||id WHERE board_id=${id} AND id=${t.id}`;
      }
    }
    for (const c of columnDiff.changed) {
      yield* sql`
        INSERT INTO board_columns(id, board_id, position, data)
        VALUES (${c.id}, ${id}, ${c.order}, ${yield* encode(c)})
        ON CONFLICT(id) DO UPDATE SET
          position = excluded.position,
          data = excluded.data
      `;
    }
    for (const { blockedByTaskIds: _, ...t } of taskDiff.changed) {
      yield* sql`
        INSERT INTO board_tasks(id, board_id, column_id, position, version, data)
        VALUES (${t.id}, ${id}, ${t.columnId}, ${t.order}, ${t.version}, ${yield* encode(t)})
        ON CONFLICT(id) DO UPDATE SET
          column_id = excluded.column_id,
          position = excluded.position,
          version = excluded.version,
          data = excluded.data
      `;
    }
    for (const c of columnDiff.removed)
      yield* sql`DELETE FROM board_columns WHERE board_id=${id} AND id=${c.id}`;
    for (const t of taskDiff.changed) {
      const old = oldTasks.get(t.id);
      if (old?.blockedByTaskIds === t.blockedByTaskIds) continue;
      if (old) yield* sql`DELETE FROM board_dependencies WHERE board_id=${id} AND task_id=${t.id}`;
      for (const blocker of t.blockedByTaskIds) {
        yield* sql`INSERT INTO board_dependencies(board_id,task_id,blocked_by) VALUES(${id},${t.id},${blocker})`;
      }
    }
    for (const [table, key] of [
      ["board_templates", "templates"],
      ["board_saved_filters", "savedFilters"],
      ["board_custom_fields", "customFields"],
    ] as const) {
      const changes = diff<{ readonly id: string }>(previous?.[key] ?? [], next[key]);
      for (const row of changes.removed)
        yield* sql`DELETE FROM ${sql(table)} WHERE board_id=${id} AND id=${row.id}`;
      for (const row of changes.changed)
        yield* sql`
          INSERT INTO ${sql(table)}(id, board_id, data)
          VALUES (${row.id}, ${id}, ${yield* encode(row)})
          ON CONFLICT(id) DO UPDATE SET
            data = excluded.data
        `;
    }
  });
  const journal = Effect.fn("BoardRepository.journal")(function* (
    session: string,
    detail: BoardDetail,
    deleted: boolean,
    destination?: BoardDetail,
  ) {
    const id = detail.board.id;
    const entries: [typeof UndoEntry.Type, ...Array<typeof UndoEntry.Type>] = [
      { detail, expected: detail.board.version + 1 },
    ];
    if (deleted) {
      const [row] = yield* sql<Row>`SELECT data FROM board_sync_state WHERE board_id=${id}`;
      const [metaRow] = yield* sql<Row>`SELECT data FROM board_sync_meta WHERE board_id=${id}`;
      const itemRows = yield* sql<SyncItemDbRow>`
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
        WHERE board_id = ${id}
      `;
      const syncItems = yield* Effect.forEach(itemRows, (itemRow) =>
        Effect.gen(function* () {
          return {
            boardId: BoardId.make(itemRow.board_id),
            taskId: BoardTaskId.make(itemRow.task_id),
            githubItemId: itemRow.github_item_id,
            githubContentId: itemRow.github_content_id,
            contentType: yield* decodeContentType(itemRow.content_type),
            issueState: itemRow.issue_state,
            baseSnapshot: yield* decodeSnapshot(itemRow.base_snapshot),
            baseHash: itemRow.base_hash,
            remoteUpdatedAt: itemRow.remote_updated_at,
            lastSyncedAt: itemRow.last_synced_at,
            deletedLocally: itemRow.deleted_locally !== 0,
          };
        }),
      );
      entries[0] = {
        detail,
        expected: null,
        activity: yield* activity(id),
        ...(row ? { sync: yield* decodeSync(row.data) } : {}),
        ...(metaRow ? { syncMeta: yield* decodeSyncMeta(metaRow.data) } : {}),
        ...(syncItems.length > 0 ? { syncItems } : {}),
      };
    }
    if (destination) entries.push({ detail: destination, expected: destination.board.version + 1 });
    yield* sql`INSERT OR REPLACE INTO board_undo(session,board_id,data) VALUES(${session},${id},${yield* encodeUndo(entries)})`;
  });
  const undo = Effect.fn("BoardRepository.undo")(function* (
    session: string,
    id: BoardId,
    now: string,
    actor: string,
  ) {
    const [row] =
      yield* sql<Row>`SELECT data FROM board_undo WHERE session=${session} AND board_id=${id}`;
    if (!row) return yield* new BoardError({ reason: "no-undo" });
    const entries = yield* decodeUndo(row.data);
    const restored: Array<Board> = [];
    // Remove a transferred task at its destination before restoring the original id.
    for (const {
      detail,
      expected,
      activity: events,
      sync,
      syncMeta,
      syncItems,
    } of entries.toReversed()) {
      const boardId = detail.board.id;
      const [current] = yield* sql<{
        version: number;
      }>`SELECT version FROM boards WHERE id=${boardId}`;
      if ((current?.version ?? null) !== expected)
        return yield* new BoardVersionConflict({
          boardId,
          expected: expected ?? detail.board.version,
          actual: current?.version ?? null,
        });
      const previous = current ? yield* get(boardId) : undefined;
      const board = {
        ...detail.board,
        updatedAt: now,
        version: (expected ?? detail.board.version) + 1,
      };
      const currentTasks = new Map(previous?.tasks.map((t) => [t.id, t]));
      const tasks = detail.tasks.map((t) => {
        const currentTask = currentTasks.get(t.id);
        if (currentTask?.version === t.version) return currentTask;
        return { ...t, version: (currentTask?.version ?? t.version + 1) + 1, updatedAt: now };
      });
      yield* save(previous, { ...detail, board, tasks });
      for (const event of events ?? []) yield* append(event, boardId);
      const destination = entries[1]?.detail.board.id;
      if (destination && boardId === id) {
        for (const task of tasks)
          if (!currentTasks.has(task.id)) yield* transferActivity(destination, id, task.id);
      }
      if (previous)
        for (const task of tasks) {
          if (currentTasks.get(task.id) !== task)
            yield* append({
              id: BoardActivityId.make(SecureRandom.uuidV4Unsafe()),
              boardId,
              taskId: task.id,
              kind: "restored",
              actor,
              createdAt: now,
            });
        }
      if (sync)
        yield* sql`INSERT INTO board_sync_state(board_id,data) VALUES(${boardId},${yield* encode(sync)})`;
      if (syncMeta)
        yield* sql`INSERT INTO board_sync_meta(board_id,data) VALUES(${boardId},${yield* encode(syncMeta)})`;
      for (const item of syncItems ?? []) {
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
            ${boardId},
            ${item.taskId},
            ${item.githubItemId},
            ${item.githubContentId},
            ${item.contentType},
            ${item.issueState},
            ${yield* encode(item.baseSnapshot)},
            ${item.baseHash},
            ${item.remoteUpdatedAt},
            ${item.lastSyncedAt},
            ${item.deletedLocally ? 1 : 0}
          )
        `;
      }
      restored.unshift(board);
    }
    yield* sql`DELETE FROM board_undo WHERE session=${session}`;
    return restored;
  });
  return { sql, list, get, activity, append, transferActivity, save, remove, journal, undo };
});
