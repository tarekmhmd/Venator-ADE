import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE boards (
      id TEXT PRIMARY KEY,
      version INTEGER NOT NULL CHECK (version > 0),
      archived_at TEXT,
      data TEXT NOT NULL CHECK (json_valid(data))
    )
  `;
  yield* sql`CREATE INDEX boards_archived ON boards(archived_at)`;
  yield* sql`
    CREATE TABLE board_columns (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      position TEXT NOT NULL,
      data TEXT NOT NULL,
      UNIQUE (board_id, id),
      UNIQUE (board_id, position)
    )
  `;
  yield* sql`
    CREATE TABLE board_tasks (
      id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      column_id TEXT NOT NULL,
      position TEXT NOT NULL,
      version INTEGER NOT NULL CHECK (version > 0),
      data TEXT NOT NULL,
      UNIQUE (board_id, id),
      UNIQUE (board_id, column_id, position),
      FOREIGN KEY (board_id, column_id) REFERENCES board_columns(board_id, id)
    )
  `;
  yield* sql`
    CREATE TABLE board_dependencies (
      board_id TEXT NOT NULL,
      task_id TEXT NOT NULL,
      blocked_by TEXT NOT NULL CHECK (task_id <> blocked_by),
      PRIMARY KEY (board_id, task_id, blocked_by),
      FOREIGN KEY (board_id, task_id) REFERENCES board_tasks(board_id, id) ON DELETE CASCADE,
      FOREIGN KEY (board_id, blocked_by) REFERENCES board_tasks(board_id, id) ON DELETE CASCADE
    )
  `;
  yield* sql`CREATE INDEX board_dependencies_reverse ON board_dependencies(board_id, blocked_by)`;
  for (const table of ["board_custom_fields", "board_templates", "board_saved_filters"]) {
    yield* sql`
      CREATE TABLE ${sql(table)} (
        id TEXT PRIMARY KEY,
        board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
        data TEXT NOT NULL
      )
    `;
    yield* sql`CREATE INDEX ${sql(table + "_board")} ON ${sql(table)}(board_id)`;
  }
  // Retain task history through deletion so undo can restore it without rewriting the log.
  yield* sql`
    CREATE TABLE board_activity (
      seq INTEGER PRIMARY KEY AUTOINCREMENT,
      id TEXT NOT NULL UNIQUE,
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL,
      data TEXT NOT NULL
    )
  `;
  yield* sql`CREATE INDEX board_activity_task ON board_activity(board_id, task_id, seq)`;
  yield* sql`
    CREATE TABLE board_sync_state (
      board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
      data TEXT NOT NULL
    )
  `;
  // A journal must outlive deletion of the board it restores.
  yield* sql`
    CREATE TABLE board_undo (
      session TEXT PRIMARY KEY,
      board_id TEXT NOT NULL,
      data TEXT NOT NULL
    )
  `;
});
