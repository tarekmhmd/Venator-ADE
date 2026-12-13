// @effect-diagnostics nodeBuiltinImport:off -- fixture creates a real SQLite file and cleans up its temp directory.
// Approval harness: permission persistence, revocation, subagent scope, repeated grants, and
// fail-closed behavior. Mock/fixture only. The VanatorStore runs on a file-backed SQLite database
// under the validation root, and each "restart" opens a new connection and a new store instance.
// No provider process, no provider credential, and no live data directory are used.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";

import { ThreadId } from "@t3tools/contracts";
import * as NodeSqliteClient from "@t3tools/shared/nodeSqliteClient";
import * as ProviderAdapter from "@t3tools/provider-core/server/ProviderAdapter";
import { assert, describe, it } from "@effect/vitest";
import { afterAll } from "vite-plus/test";
import * as Digest from "effect/crypto/Digest";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";
import * as Layer from "effect/Layer";
import * as SqlClient from "effect/sql/SqlClient";

import * as VanatorStore from "../../vanator/policy/VanatorStore.ts";
import * as ClaudeAdapterV2 from "./ClaudeAdapterV2.ts";

const VALIDATION_ROOT = "C:/vkit/venator-validation/approval-harness";
NodeFS.mkdirSync(VALIDATION_ROOT, { recursive: true });
const RUN_ROOT = NodeFS.mkdtempSync(NodePath.join(VALIDATION_ROOT, "run-"));

afterAll(() => {
  NodeFS.rmSync(RUN_ROOT, { recursive: true, force: true });
});

const THREAD = ThreadId.make("approval-thread-parent");
const CHILD_THREAD = ThreadId.make("approval-thread-child");

// One store layer per call: a new SQLite connection and a new VanatorStore instance. Sharing
// the same file across calls is the in-process restart.
const storeLayerFor = (filename: string) =>
  Layer.effect(VanatorStore.VanatorStore, VanatorStore.make).pipe(
    Layer.provideMerge(
      Layer.merge(
        NodeSqliteClient.layer({ filename, readerWorker: false, writerWorker: false }),
        Digest.layerWebCrypto,
      ),
    ),
  );

// Effects here need the store and the raw SQL client (the row-count check).
const runWithStore = <A, E>(
  filename: string,
  effect: Effect.Effect<A, E, VanatorStore.VanatorStore | SqlClient.SqlClient>,
) => effect.pipe(Effect.provide(storeLayerFor(filename)));

const freshDbPath = (name: string) => NodePath.join(RUN_ROOT, `${name}.sqlite`);

const RUNTIME_APPROVAL = ProviderAdapter.ProviderAdapterV2RuntimePolicy.make({
  runtimeMode: "approval-required",
  interactionMode: "default",
  cwd: "/fixture/workspace",
});

const RUNTIME_FULL_ACCESS = ProviderAdapter.ProviderAdapterV2RuntimePolicy.make({
  runtimeMode: "full-access",
  interactionMode: "default",
  cwd: "/fixture/workspace",
});

describe("approval harness: persistence across restart (VanatorStore, file-backed)", () => {
  it.effect(
    "a consent granted in one store instance is applied by a new instance on the same file",
    () => {
      const db = freshDbPath("persist");
      return Effect.gen(function* () {
        yield* runWithStore(
          db,
          Effect.gen(function* () {
            const store = yield* VanatorStore.VanatorStore;
            assert.isFalse(yield* store.hasConsent(THREAD, "screenshots"));
            yield* store.grantConsent(THREAD, "screenshots");
            assert.isTrue(yield* store.hasConsent(THREAD, "screenshots"));
          }),
        );
        // Simulated restart: the first connection is closed; this is a new store instance.
        const afterRestart = yield* runWithStore(
          db,
          Effect.gen(function* () {
            const store = yield* VanatorStore.VanatorStore;
            return yield* store.hasConsent(THREAD, "screenshots");
          }),
        );
        assert.isTrue(afterRestart);
        // The grant is scoped to its thread; the child thread has none.
        const childAfterRestart = yield* runWithStore(
          db,
          Effect.gen(function* () {
            const store = yield* VanatorStore.VanatorStore;
            return yield* store.hasConsent(CHILD_THREAD, "screenshots");
          }),
        );
        assert.isFalse(childAfterRestart);
      });
    },
  );

  it.effect("a session-scoped Claude grant is never written to a persistent destination", () =>
    Effect.sync(() => {
      // The Claude adapter keeps no grant store of its own. acceptForSession is rewritten to
      // session scope, so nothing is persisted to a settings file that a restart would reload.
      const result = ClaudeAdapterV2.permissionResultFromDecision({
        toolName: "Bash",
        decision: "acceptForSession",
        toolInput: { command: "git status" },
        toolUseID: "persist-1",
        suggestions: [
          {
            type: "addRules",
            rules: [{ toolName: "Bash", ruleContent: "git status" }],
            behavior: "allow",
            destination: "userSettings",
          },
        ],
      });
      assert.equal(result.behavior, "allow");
      if (result.behavior !== "allow") return;
      assert.isTrue(
        (result.updatedPermissions ?? []).every((update) => update.destination === "session"),
      );
    }),
  );
});

describe("approval harness: revocation", () => {
  it.effect("a revoked consent is not applied after restart and must be granted again", () => {
    const db = freshDbPath("revoke");
    return Effect.gen(function* () {
      yield* runWithStore(
        db,
        Effect.gen(function* () {
          const store = yield* VanatorStore.VanatorStore;
          yield* store.grantConsent(THREAD, "screenshots");
          yield* store.revokeConsent(THREAD, "screenshots");
          assert.isFalse(yield* store.hasConsent(THREAD, "screenshots"));
        }),
      );
      const afterRestart = yield* runWithStore(
        db,
        Effect.gen(function* () {
          const store = yield* VanatorStore.VanatorStore;
          return yield* store.hasConsent(THREAD, "screenshots");
        }),
      );
      assert.isFalse(afterRestart);
      // Re-granting after revocation works and is again persisted.
      yield* runWithStore(
        db,
        Effect.gen(function* () {
          const store = yield* VanatorStore.VanatorStore;
          yield* store.grantConsent(THREAD, "screenshots");
        }),
      );
      const regranted = yield* runWithStore(
        db,
        Effect.gen(function* () {
          const store = yield* VanatorStore.VanatorStore;
          return yield* store.hasConsent(THREAD, "screenshots");
        }),
      );
      assert.isTrue(regranted);
    });
  });

  it("a declined ask after a session grant does not emit a grant", () => {
    const result = ClaudeAdapterV2.permissionResultFromDecision({
      toolName: "Bash",
      decision: "decline",
      toolInput: { command: "git status" },
      toolUseID: "revoke-1",
      suggestions: [
        {
          type: "addRules",
          rules: [{ toolName: "Bash" }],
          behavior: "allow",
          destination: "session",
        },
      ],
    });
    assert.equal(result.behavior, "deny");
    assert.isFalse("updatedPermissions" in result);
  });
});

describe("approval harness: parent-child (subagent) scope", () => {
  it("a child grant under a managed ceiling cannot carry a mode escalation", () => {
    const result = ClaudeAdapterV2.permissionResultFromDecision({
      toolName: "Bash",
      decision: "acceptForSession",
      toolInput: { command: "npm test" },
      toolUseID: "child-1",
      managedCeiling: true,
      suggestions: [
        { type: "setMode", mode: "bypassPermissions", destination: "session" },
        {
          type: "addRules",
          rules: [{ toolName: "Bash", ruleContent: "npm test" }],
          behavior: "allow",
          destination: "session",
        },
      ],
    });
    assert.equal(result.behavior, "allow");
    if (result.behavior !== "allow") return;
    assert.deepEqual(result.updatedPermissions, [
      {
        type: "addRules",
        rules: [{ toolName: "Bash", ruleContent: "npm test" }],
        behavior: "allow",
        destination: "session",
      },
    ]);
  });

  it("a child rule suggested for project or user settings is still forced to session scope", () => {
    for (const destination of ["projectSettings", "userSettings", "localSettings"] as const) {
      const result = ClaudeAdapterV2.permissionResultFromDecision({
        toolName: "Edit",
        decision: "acceptForSession",
        toolInput: {},
        toolUseID: `child-scope-${destination}`,
        suggestions: [
          {
            type: "addRules",
            rules: [{ toolName: "Edit" }],
            behavior: "allow",
            destination,
          },
        ],
      });
      assert.equal(result.behavior, "allow");
      if (result.behavior !== "allow") continue;
      assert.isTrue(
        (result.updatedPermissions ?? []).every((update) => update.destination === "session"),
        `expected session scope for ${destination}`,
      );
    }
  });

  // Current behavior, recorded as a finding: without a managed ceiling, a child's suggested
  // mode switch is forwarded at session scope. This test pins it so a change is visible.
  it("forwards a suggested mode switch at session scope when no managed ceiling applies (current behavior)", () => {
    const result = ClaudeAdapterV2.permissionResultFromDecision({
      toolName: "Bash",
      decision: "acceptForSession",
      toolInput: {},
      toolUseID: "child-mode",
      suggestions: [{ type: "setMode", mode: "acceptEdits", destination: "userSettings" }],
    });
    assert.equal(result.behavior, "allow");
    if (result.behavior !== "allow") return;
    assert.deepEqual(result.updatedPermissions, [
      { type: "setMode", mode: "acceptEdits", destination: "session" },
    ]);
  });
});

describe("approval harness: repeated authorized operations", () => {
  it("five identical session-granted calls produce identical single-rule results and do not mutate input", () => {
    const toolInput = { command: "git status --short" };
    const frozen = JSON.stringify(toolInput);
    const results = Array.from({ length: 5 }, (_, index) =>
      ClaudeAdapterV2.permissionResultFromDecision({
        toolName: "Bash",
        decision: "acceptForSession",
        toolInput,
        toolUseID: `repeat-${index}`,
        suggestions: [
          {
            type: "addRules",
            rules: [{ toolName: "Bash", ruleContent: "git status --short" }],
            behavior: "allow",
            destination: "session",
          },
        ],
      }),
    );
    for (const result of results) {
      assert.equal(result.behavior, "allow");
      if (result.behavior !== "allow") continue;
      assert.equal(result.updatedPermissions?.length, 1);
    }
    const signatures = new Set(
      results.map((result) =>
        JSON.stringify(result.behavior === "allow" ? result.updatedPermissions : null),
      ),
    );
    assert.equal(signatures.size, 1);
    assert.equal(JSON.stringify(toolInput), frozen);
  });

  it.effect(
    "five repeated grants of one consent leave exactly one row and one active grant",
    () => {
      const db = freshDbPath("repeat");
      return Effect.gen(function* () {
        yield* runWithStore(
          db,
          Effect.gen(function* () {
            const store = yield* VanatorStore.VanatorStore;
            for (let index = 0; index < 5; index += 1) {
              yield* store.grantConsent(THREAD, "screenshots");
            }
            assert.isTrue(yield* store.hasConsent(THREAD, "screenshots"));
          }),
        );
        const rows = yield* runWithStore(
          db,
          Effect.gen(function* () {
            const sql = yield* SqlClient.SqlClient;
            return yield* sql<{ readonly n: number }>`
          SELECT COUNT(*) AS n FROM consents WHERE thread_id = ${THREAD} AND scope = 'screenshots'
        `;
          }),
        );
        assert.equal(rows[0]?.n, 1);
        // One revoke still ends the grant, so repeats did not stack extra active grants.
        yield* runWithStore(
          db,
          Effect.gen(function* () {
            const store = yield* VanatorStore.VanatorStore;
            yield* store.revokeConsent(THREAD, "screenshots");
          }),
        );
        const active = yield* runWithStore(
          db,
          Effect.gen(function* () {
            const store = yield* VanatorStore.VanatorStore;
            return yield* store.hasConsent(THREAD, "screenshots");
          }),
        );
        assert.isFalse(active);
      });
    },
  );
});

describe("approval harness: fail-closed", () => {
  it("falls back to per-tool approval when bypass settings are unresolved (full access)", () => {
    // Same fallback the adapter applies when resolveBypassAvailability fails for a turn.
    const policy = ClaudeAdapterV2.claudeRuntimeQueryPolicyForRuntimePolicy(RUNTIME_FULL_ACCESS, {
      bypassDisabled: true,
      autoDisabled: false,
    });
    assert.notEqual(policy.permissionMode, "bypassPermissions");
    assert.isUndefined(policy.allowDangerouslySkipPermissions);
    assert.isTrue(policy.installPermissionCallback);
  });

  it("never grants bypass for an approval-required policy, with or without unresolved settings", () => {
    const resolved = ClaudeAdapterV2.claudeRuntimeQueryPolicyForRuntimePolicy(RUNTIME_APPROVAL);
    assert.equal(resolved.permissionMode, "default");
    assert.isUndefined(resolved.allowDangerouslySkipPermissions);
    assert.isTrue(resolved.installPermissionCallback);

    const unresolved = ClaudeAdapterV2.claudeRuntimeQueryPolicyForRuntimePolicy(RUNTIME_APPROVAL, {
      bypassDisabled: true,
      autoDisabled: true,
    });
    assert.equal(unresolved.permissionMode, "default");
    assert.isUndefined(unresolved.allowDangerouslySkipPermissions);
    assert.isTrue(unresolved.installPermissionCallback);
  });

  it("keeps the permission callback installed for every approval-gated mode, so a missing prompt path has a callback to deny through", () => {
    const modes = [RUNTIME_APPROVAL, RUNTIME_FULL_ACCESS];
    for (const policy of modes) {
      const query = ClaudeAdapterV2.claudeRuntimeQueryPolicyForRuntimePolicy(policy, {
        bypassDisabled: true,
        autoDisabled: true,
      });
      assert.isTrue(query.installPermissionCallback);
    }
  });

  it.effect(
    "an unreadable store file fails the store open instead of yielding a usable store",
    () => {
      const db = freshDbPath("corrupt");
      NodeFS.writeFileSync(db, "this is not a sqlite database\n".repeat(64));
      return Effect.gen(function* () {
        const exit = yield* Effect.exit(
          runWithStore(
            db,
            Effect.gen(function* () {
              const store = yield* VanatorStore.VanatorStore;
              return yield* store.hasConsent(THREAD, "screenshots");
            }),
          ),
        );
        assert.isTrue(Exit.isFailure(exit));
      });
    },
  );

  it.effect(
    "a store under a path that cannot be opened fails the open rather than allowing",
    () => {
      const db = NodePath.join(RUN_ROOT, "missing-dir", "nested", "store.sqlite");
      return Effect.gen(function* () {
        const exit = yield* Effect.exit(
          runWithStore(
            db,
            Effect.gen(function* () {
              const store = yield* VanatorStore.VanatorStore;
              return yield* store.hasConsent(THREAD, "screenshots");
            }),
          ),
        );
        assert.isTrue(Exit.isFailure(exit));
      });
    },
  );
});
