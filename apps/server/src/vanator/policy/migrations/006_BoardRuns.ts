import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;
  // No foreign key to the task: a moved or deleted task must not silently drop a live run.
  yield* sql`
    CREATE TABLE board_runs (
      task_id TEXT PRIMARY KEY,
      board_id TEXT NOT NULL,
      data TEXT NOT NULL CHECK (json_valid(data))
    )
  `;
});
