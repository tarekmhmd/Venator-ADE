import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";
import { VanatorDatabase } from "../policy/VanatorStore.ts";
import { runVanatorMigrations } from "../policy/vanatorMigrations.ts";
import * as BoardService from "./BoardService.ts";

export const layerForFile = (filename: string) =>
  BoardService.layer.pipe(
    Layer.provideMerge(
      Layer.effect(
        VanatorDatabase,
        Effect.gen(function* () {
          const sql = yield* SqlClient.SqlClient;
          yield* sql`PRAGMA foreign_keys = ON`;
          yield* runVanatorMigrations();
          return sql;
        }),
      ).pipe(Layer.provide(NodeSqliteClient.layer({ filename }))),
    ),
    Layer.orDie,
  );
export const layer = layerForFile(":memory:");
