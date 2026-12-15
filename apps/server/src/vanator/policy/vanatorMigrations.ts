import * as Effect from "effect/Effect";
import * as Migrator from "effect/sql/Migrator";

import Migration0001 from "./migrations/001_Initial.ts";
import Migration0002 from "./migrations/002_SensitiveOrigins.ts";
import Migration0003 from "./migrations/003_ToolGrants.ts";
import Migration0004 from "./migrations/004_Boards.ts";
import Migration0005 from "./migrations/005_BoardsSync.ts";
import Migration0006 from "./migrations/006_BoardRuns.ts";

const migrationEntries = [
  [1, "Initial", Migration0001],
  [2, "SensitiveOrigins", Migration0002],
  [3, "ToolGrants", Migration0003],
  [4, "Boards", Migration0004],
  [5, "BoardsSync", Migration0005],
  [6, "BoardRuns", Migration0006],
] as const;

const loader = Migrator.fromRecord(
  Object.fromEntries(migrationEntries.map(([id, name, migration]) => [`${id}_${name}`, migration])),
);

const run = Migrator.make({});

export const runVanatorMigrations = Effect.fn("VanatorMigrations.run")(function* () {
  return yield* run({ loader });
});
