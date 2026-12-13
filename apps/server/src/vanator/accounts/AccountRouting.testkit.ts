import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";

import { AccountRoutingService } from "./AccountRouting.ts";

/** Inert routing for harnesses that do not exercise failover: nothing is switched, nothing is recorded. */
export const layerTestAccountRouting = Layer.mock(AccountRoutingService)({
  recordTurnFailure: () => Effect.void,
  recordTurnCompleted: () => Effect.void,
  chooseFailover: () =>
    Effect.succeed({ type: "stay", reason: "source-not-in-pool", rejected: [] } as const),
  claimFailover: () => Effect.succeed(false),
});
