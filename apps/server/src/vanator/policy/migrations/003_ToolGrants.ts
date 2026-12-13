import * as Effect from "effect/Effect";
import * as SqlClient from "effect/sql/SqlClient";

// Persistent approvals for file tools. A grant exists only after the user picks the persistent
// option. One row per provider, workspace and tool: revoking sets revoked_at, and a revoked row
// stays revoked after a restart. policy_version ties a grant to the policy it was made under; a
// grant from an older policy is inactive. The events table is an append-only audit trail.
export default Effect.gen(function* () {
  const sql = yield* SqlClient.SqlClient;

  yield* sql`
    CREATE TABLE IF NOT EXISTS tool_grants (
      provider TEXT NOT NULL,
      workspace_key TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      policy_version INTEGER NOT NULL,
      granted_at TEXT NOT NULL,
      revoked_at TEXT NULL,
      PRIMARY KEY (provider, workspace_key, tool_name)
    )
  `;

  yield* sql`
    CREATE TABLE IF NOT EXISTS tool_grant_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      occurred_at TEXT NOT NULL,
      action TEXT NOT NULL,
      provider TEXT NOT NULL,
      workspace_key TEXT NOT NULL,
      tool_name TEXT NOT NULL,
      policy_version INTEGER NOT NULL
    )
  `;
});
