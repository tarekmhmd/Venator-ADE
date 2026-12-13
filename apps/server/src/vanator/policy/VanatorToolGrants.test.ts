// @effect-diagnostics nodeBuiltinImport:off -- fixture creates a real SQLite file in a temp directory and removes it.
import * as NodeFS from "node:fs";
import * as NodeOS from "node:os";
import * as NodePath from "node:path";

import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import { assert, describe, it } from "@effect/vitest";
import { afterAll } from "vite-plus/test";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as VanatorStore from "./VanatorStore.ts";

const RUN_ROOT = NodeFS.mkdtempSync(NodePath.join(NodeOS.tmpdir(), "vanator-tool-grants-"));

afterAll(() => {
  NodeFS.rmSync(RUN_ROOT, { recursive: true, force: true });
});

const PROVIDER = "provider-claude-test";
const WORKSPACE = "c:\\fixture\\workspace";
const KEY = { provider: PROVIDER, workspaceKey: WORKSPACE, toolName: "Edit" };

// Each call opens a new SQLite connection and a new store instance on the same file. Using a
// second call after the first models a restart.
const storeLayerFor = (filename: string) =>
  Layer.effect(VanatorStore.VanatorStore, VanatorStore.make).pipe(
    Layer.provideMerge(
      Layer.merge(
        NodeSqliteClient.layer({ filename, readerWorker: false, writerWorker: false }),
        Digest.layerWebCrypto,
      ),
    ),
  );

const runWithStore = <A, E>(
  filename: string,
  effect: Effect.Effect<A, E, VanatorStore.VanatorStore | SqlClient.SqlClient>,
) => effect.pipe(Effect.provide(storeLayerFor(filename)));

const freshDbPath = (name: string) => NodePath.join(RUN_ROOT, `${name}.sqlite`);

describe("persistent tool grants (VanatorStore, file-backed)", () => {
  it.effect("a grant allows only its exact provider, workspace, and tool", () => {
    const db = freshDbPath("scope");
    return runWithStore(
      db,
      Effect.gen(function* () {
        const store = yield* VanatorStore.VanatorStore;
        assert.isFalse(yield* store.hasToolApproval(KEY));
        yield* store.grantToolApproval(KEY);
        assert.isTrue(yield* store.hasToolApproval(KEY));
        assert.isFalse(yield* store.hasToolApproval({ ...KEY, toolName: "Write" }));
        assert.isFalse(
          yield* store.hasToolApproval({ ...KEY, workspaceKey: "c:\\fixture\\other" }),
        );
        assert.isFalse(yield* store.hasToolApproval({ ...KEY, provider: "provider-other" }));
      }),
    );
  });

  it.effect("a grant survives a restart, and a revocation survives a restart", () => {
    const db = freshDbPath("restart");
    return Effect.gen(function* () {
      yield* runWithStore(
        db,
        Effect.gen(function* () {
          const store = yield* VanatorStore.VanatorStore;
          yield* store.grantToolApproval(KEY);
        }),
      );
      const afterGrantRestart = yield* runWithStore(
        db,
        Effect.gen(function* () {
          const store = yield* VanatorStore.VanatorStore;
          return yield* store.hasToolApproval(KEY);
        }),
      );
      assert.isTrue(afterGrantRestart);

      yield* runWithStore(
        db,
        Effect.gen(function* () {
          const store = yield* VanatorStore.VanatorStore;
          yield* store.revokeToolApproval(KEY);
        }),
      );
      const afterRevokeRestart = yield* runWithStore(
        db,
        Effect.gen(function* () {
          const store = yield* VanatorStore.VanatorStore;
          return yield* store.hasToolApproval(KEY);
        }),
      );
      assert.isFalse(afterRevokeRestart);
    });
  });

  it.effect("a revoked grant stays revoked until the person grants it again", () => {
    const db = freshDbPath("regrant");
    return runWithStore(
      db,
      Effect.gen(function* () {
        const store = yield* VanatorStore.VanatorStore;
        yield* store.grantToolApproval(KEY);
        yield* store.revokeToolApproval(KEY);
        assert.isFalse(yield* store.hasToolApproval(KEY));
        yield* store.grantToolApproval(KEY);
        assert.isTrue(yield* store.hasToolApproval(KEY));
      }),
    );
  });

  it.effect("a grant from an older policy version is inactive", () => {
    const db = freshDbPath("policy");
    return runWithStore(
      db,
      Effect.gen(function* () {
        const store = yield* VanatorStore.VanatorStore;
        const sql = yield* SqlClient.SqlClient;
        yield* store.grantToolApproval(KEY);
        assert.isTrue(yield* store.hasToolApproval(KEY));
        // Simulates a grant made under a policy version that is no longer current.
        yield* sql`UPDATE tool_grants SET policy_version = 0`;
        assert.isFalse(yield* store.hasToolApproval(KEY));
      }),
    );
  });

  it.effect("grant, revoke, and use each append an audit event with the grant's scope", () => {
    const db = freshDbPath("audit");
    return runWithStore(
      db,
      Effect.gen(function* () {
        const store = yield* VanatorStore.VanatorStore;
        const sql = yield* SqlClient.SqlClient;
        yield* store.grantToolApproval(KEY);
        yield* store.recordToolApprovalUse(KEY);
        yield* store.revokeToolApproval(KEY);
        const events = yield* sql<{
          readonly action: string;
          readonly provider: string;
          readonly workspace_key: string;
          readonly tool_name: string;
        }>`SELECT action, provider, workspace_key, tool_name FROM tool_grant_events ORDER BY id`;
        assert.deepEqual(
          events.map((event) => event.action),
          ["granted", "used", "revoked"],
        );
        for (const event of events) {
          assert.equal(event.provider, PROVIDER);
          assert.equal(event.workspace_key, WORKSPACE);
          assert.equal(event.tool_name, "Edit");
        }
      }),
    );
  });
});
