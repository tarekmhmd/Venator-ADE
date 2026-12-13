import type { ServerSettingsError } from "@t3tools/contracts";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Ref from "effect/Ref";

import * as ProviderInstanceRegistry from "../../provider/ProviderInstanceRegistry.ts";
import * as ServerSettings from "../../serverSettings.ts";
import {
  type AccountBilling,
  type AccountFailoverDecision,
  chooseFailoverAccount,
  classifyAccountFailure,
  type PoolAccount,
  usageLimitCooldownUntilMs,
} from "./AccountPool.ts";

/** A provider failure as the orchestration reports it; only the fields the policy reads. */
export interface AccountTurnFailure {
  readonly class: string;
  readonly code?: string | null | undefined;
  readonly message?: string | undefined;
  readonly resetAt?: string | null | undefined;
}

interface AccountHealth {
  readonly cooldownUntilMs: number;
  readonly authBlocked: boolean;
  readonly lastUsedAtMs: number | undefined;
}

const NO_HEALTH: AccountHealth = {
  cooldownUntilMs: 0,
  authBlocked: false,
  lastUsedAtMs: undefined,
};

export interface AccountRoutingShape {
  /** Records a finished turn on an account. Usage limits start a cooldown; authentication failures block the account. */
  readonly recordTurnFailure: (input: {
    readonly instanceId: string;
    readonly failure: AccountTurnFailure;
    readonly atMs: number;
  }) => Effect.Effect<void>;
  readonly recordTurnCompleted: (input: {
    readonly instanceId: string;
    readonly atMs: number;
  }) => Effect.Effect<void>;
  readonly chooseFailover: (
    fromInstanceId: string,
  ) => Effect.Effect<AccountFailoverDecision, ServerSettingsError>;
  /** True the first time a usage-limited run is considered for failover. Keeps sweeps from dispatching it twice. */
  readonly claimFailover: (key: string) => Effect.Effect<boolean>;
}

export class AccountRoutingService extends Context.Service<
  AccountRoutingService,
  AccountRoutingShape
>()("t3/vanator/accounts/AccountRouting/AccountRoutingService") {}

const billingFromConfig = (
  config: { readonly billing?: AccountBilling } | undefined,
  auth: { readonly status: string; readonly type?: string | undefined },
): AccountBilling | undefined => {
  if (config?.billing !== undefined) return config.billing;
  if (auth.type === "apiKey" || auth.type === "bedrock") return "api";
  return auth.status === "authenticated" && auth.type !== undefined ? "subscription" : undefined;
};

export const layer = Layer.effect(
  AccountRoutingService,
  Effect.gen(function* () {
    const registry = yield* ProviderInstanceRegistry.ProviderInstanceRegistry;
    const settings = yield* ServerSettings.ServerSettingsService;
    const health = yield* Ref.make(new Map<string, AccountHealth>());
    const claims = yield* Ref.make(new Set<string>());

    const healthOf = (instanceId: string) =>
      Ref.get(health).pipe(Effect.map((map) => map.get(instanceId) ?? NO_HEALTH));

    const update = (instanceId: string, change: (current: AccountHealth) => AccountHealth) =>
      Ref.update(health, (map) => {
        const next = new Map(map);
        next.set(instanceId, change(map.get(instanceId) ?? NO_HEALTH));
        return next;
      });

    const accounts = Effect.fn("AccountRouting.accounts")(function* () {
      const instances = yield* registry.listInstances;
      const current = yield* settings.getSettings;
      const built: Array<PoolAccount> = [];
      for (const instance of instances) {
        const snapshot = yield* instance.snapshot.getSnapshot;
        const config = current.providerInstances[instance.instanceId];
        const record = yield* healthOf(instance.instanceId);
        // Only unscoped windows gate the whole account; a model-scoped window is not a block for every model.
        const providerUntil = (snapshot.usageLimits?.windows ?? []).reduce((until, window) => {
          if (window.modelIds !== undefined || window.providerIds !== undefined) return until;
          if (window.usedPercent < 100) return until;
          const resetMs = window.resetsAt === undefined ? NaN : Date.parse(window.resetsAt);
          return Math.max(until, Number.isFinite(resetMs) ? resetMs : Number.POSITIVE_INFINITY);
        }, 0);
        built.push({
          instanceId: instance.instanceId,
          driver: instance.driverKind,
          enabled: instance.enabled,
          autoRouting: config?.autoRouting === true,
          billing: billingFromConfig(config, snapshot.auth),
          routingPriority: config?.routingPriority,
          authBlocked: record.authBlocked || snapshot.auth.status === "unauthenticated",
          unavailableUntilMs: Math.max(record.cooldownUntilMs, providerUntil),
          lastUsedAtMs: record.lastUsedAtMs,
        });
      }
      return built;
    });

    return AccountRoutingService.of({
      recordTurnFailure: Effect.fn("AccountRouting.recordTurnFailure")(function* (input) {
        const kind = classifyAccountFailure(input.failure);
        yield* update(input.instanceId, (current) => ({
          ...current,
          lastUsedAtMs: input.atMs,
          cooldownUntilMs:
            kind === "usage_limit"
              ? usageLimitCooldownUntilMs({
                  resetAt: input.failure.resetAt,
                  recordedAtMs: input.atMs,
                })
              : current.cooldownUntilMs,
          authBlocked: kind === "authentication" ? true : current.authBlocked,
        }));
      }),
      recordTurnCompleted: Effect.fn("AccountRouting.recordTurnCompleted")(function* (input) {
        yield* update(input.instanceId, (current) => ({
          ...current,
          lastUsedAtMs: input.atMs,
          authBlocked: false,
        }));
      }),
      chooseFailover: Effect.fn("AccountRouting.chooseFailover")(function* (fromInstanceId) {
        const nowMs = DateTime.toEpochMillis(yield* DateTime.now);
        const pool = yield* accounts();
        const source = pool.find((account) => account.instanceId === fromInstanceId);
        if (source === undefined) {
          return { type: "stay", reason: "source-not-in-pool", rejected: [] } as const;
        }
        return chooseFailoverAccount({ source, accounts: pool, nowMs });
      }),
      claimFailover: Effect.fn("AccountRouting.claimFailover")(function* (key: string) {
        return yield* Ref.modify(claims, (set) =>
          set.has(key) ? [false, set] : [true, new Set(set).add(key)],
        );
      }),
    });
  }),
);
