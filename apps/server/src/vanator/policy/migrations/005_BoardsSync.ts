import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  yield* sql`
    CREATE TABLE board_sync_items (
      board_id TEXT NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      task_id TEXT NOT NULL,
      github_item_id TEXT,
      github_content_id TEXT,
      content_type TEXT NOT NULL,
      issue_state TEXT,
      base_snapshot TEXT NOT NULL CHECK (json_valid(base_snapshot)),
      base_hash TEXT NOT NULL,
      remote_updated_at TEXT,
      last_synced_at TEXT NOT NULL,
      deleted_locally INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY (board_id, task_id),
      UNIQUE (board_id, github_item_id)
    )
  `;
  yield* sql`CREATE INDEX board_sync_items_github_item ON board_sync_items(board_id, github_item_id)`;
  yield* sql`
    CREATE TABLE board_sync_meta (
      board_id TEXT PRIMARY KEY REFERENCES boards(id) ON DELETE CASCADE,
      data TEXT NOT NULL CHECK (json_valid(data))
    )
  `;
});
