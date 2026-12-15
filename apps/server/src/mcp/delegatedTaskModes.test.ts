import { assert, it } from "@effect/vitest";
import { ProviderInstanceId, type RuntimeMode } from "@t3tools/contracts";
import * as Effect from "effect/Effect";
import * as Exit from "effect/Exit";

import { resolveRuntimeMode, resolveRuntimeModeWithReason } from "./delegatedTaskModes.ts";

const target = (supportedRuntimeModes: ReadonlyArray<RuntimeMode> | undefined) => ({
  modelSelection: { instanceId: ProviderInstanceId.make("opencode"), model: "m" },
  supportedRuntimeModes,
});

it.effect("an inherited mode the provider offers is unchanged", () =>
  Effect.gen(function* () {
    assert.deepEqual(
      yield* resolveRuntimeModeWithReason("full-access", undefined, target(undefined)),
      { requested: "full-access", effective: "full-access", reason: "none" },
    );
  }),
);

it.effect("steps an inherited mode down to the broadest the provider offers", () =>
  Effect.gen(function* () {
    const resolution = yield* resolveRuntimeModeWithReason(
      "full-access",
      "inherit",
      target(["approval-required", "auto-accept-edits"]),
    );
    assert.deepEqual(resolution, {
      requested: "full-access",
      effective: "auto-accept-edits",
      reason: "provider-does-not-offer-full-access",
    });
    assert.equal(
      yield* resolveRuntimeMode("full-access", "inherit", target(["approval-required"])),
      "approval-required",
    );
  }),
);

it.effect("says a child is restricted because its parent is", () =>
  Effect.gen(function* () {
    assert.deepEqual(yield* resolveRuntimeModeWithReason("approval-required", undefined), {
      requested: "approval-required",
      effective: "approval-required",
      reason: "inherited-from-parent",
    });
  }),
);

it.effect("refuses an explicit mode the provider does not offer, and an escalation", () =>
  Effect.gen(function* () {
    const unoffered = yield* Effect.exit(
      resolveRuntimeModeWithReason("full-access", "auto", target(["approval-required"])),
    );
    assert.isTrue(Exit.isFailure(unoffered));
    const escalation = yield* Effect.exit(
      resolveRuntimeModeWithReason("approval-required", "full-access"),
    );
    assert.isTrue(Exit.isFailure(escalation));
  }),
);

it.effect("never widens past the parent", () =>
  Effect.gen(function* () {
    const modes: ReadonlyArray<RuntimeMode> = [
      "approval-required",
      "auto-accept-edits",
      "auto",
      "full-access",
    ];
    for (const parent of modes) {
      for (const supported of [
        undefined,
        ["full-access"] as const,
        ["approval-required", "auto"] as const,
      ]) {
        const { effective } = yield* resolveRuntimeModeWithReason(
          parent,
          "inherit",
          target(supported),
        );
        assert.isAtMost(modes.indexOf(effective), modes.indexOf(parent));
      }
    }
  }),
);
