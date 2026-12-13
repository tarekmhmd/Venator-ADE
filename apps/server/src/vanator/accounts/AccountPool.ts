/**
 * Pure account-pool policy for usage-limit failover. No runtime, no I/O: the registry and the
 * health store build `PoolAccount`s, and the worker and the orchestrator both call these rules.
 */

export type AccountBilling = "subscription" | "api";

export interface PoolAccount {
  readonly instanceId: string;
  readonly driver: string;
  readonly enabled: boolean;
  /** The user opted this account into automatic routing. Failover never starts from or lands on an account outside it. */
  readonly autoRouting: boolean;
  /** Undefined when neither the user nor the sign-in says how the account is billed. Never treated as subscription. */
  readonly billing: AccountBilling | undefined;
  readonly routingPriority: number | undefined;
  /** Signed out, or a permanent authentication failure. Cleared only by a later completed turn. */
  readonly authBlocked: boolean;
  /** No new work before this time. 0 when available. Infinity when the provider reports no reset. */
  readonly unavailableUntilMs: number;
  readonly lastUsedAtMs: number | undefined;
}

export type AccountFailureKind = "usage_limit" | "authentication" | "other";

export const UNKNOWN_RESET_COOLDOWN_MS = 60 * 60 * 1000;

const AUTH_MESSAGE =
  /OAuth token has expired|authentication_error|invalid (?:x-api-key|api key)|please run \/login|not logged in|unauthori[sz]ed/i;

export function classifyAccountFailure(failure: {
  readonly class: string;
  readonly code?: string | null | undefined;
  readonly message?: string | undefined;
}): AccountFailureKind {
  if (failure.class === "usage_limit") return "usage_limit";
  if (failure.class !== "provider_error" && failure.class !== "permission_error") return "other";
  if (failure.code === "api_error_401" || AUTH_MESSAGE.test(failure.message ?? "")) {
    return "authentication";
  }
  return "other";
}

/** When an account that just hit a usage limit may take work again. Unknown resets get a fixed, labelled window. */
export function usageLimitCooldownUntilMs(input: {
  readonly resetAt: string | null | undefined;
  readonly recordedAtMs: number;
}): number {
  const resetMs = input.resetAt == null ? NaN : Date.parse(input.resetAt);
  if (!Number.isFinite(resetMs)) return input.recordedAtMs + UNKNOWN_RESET_COOLDOWN_MS;
  return Math.max(resetMs, input.recordedAtMs);
}

export type AccountStayReason =
  | "source-not-in-pool"
  | "source-auth-blocked"
  | "no-eligible-account";

export interface AccountRejection {
  readonly instanceId: string;
  readonly reason: string;
}

export type AccountFailoverDecision =
  | {
      readonly type: "switch";
      readonly toInstanceId: string;
      readonly rejected: ReadonlyArray<AccountRejection>;
    }
  | {
      readonly type: "stay";
      readonly reason: AccountStayReason;
      readonly rejected: ReadonlyArray<AccountRejection>;
    };

/** Why an account cannot take failover work now, or null when it can. */
function targetRejection(target: PoolAccount, source: PoolAccount, nowMs: number): string | null {
  if (target.instanceId === source.instanceId) return "source";
  if (target.driver !== source.driver) return "other-driver";
  if (!target.enabled) return "disabled";
  if (!target.autoRouting) return "not-in-pool";
  if (target.billing === undefined) return "billing-unknown";
  if (target.billing === "api") return "api-billing";
  if (target.authBlocked) return "auth-blocked";
  if (target.unavailableUntilMs > nowMs) return "unavailable";
  return null;
}

function byPriorityThenLeastRecentlyUsed(left: PoolAccount, right: PoolAccount): number {
  const leftRank = left.routingPriority ?? Number.MAX_SAFE_INTEGER;
  const rightRank = right.routingPriority ?? Number.MAX_SAFE_INTEGER;
  if (leftRank !== rightRank) return leftRank - rightRank;
  const leftUsed = left.lastUsedAtMs ?? -Infinity;
  const rightUsed = right.lastUsedAtMs ?? -Infinity;
  if (leftUsed !== rightUsed) return leftUsed - rightUsed;
  return left.instanceId.localeCompare(right.instanceId);
}

/**
 * Picks the account a usage-limited run continues on. Priority orders candidates; within a
 * priority the least recently used account wins. Stays put when nothing qualifies.
 */
export function chooseFailoverAccount(input: {
  readonly source: PoolAccount;
  readonly accounts: ReadonlyArray<PoolAccount>;
  readonly nowMs: number;
}): AccountFailoverDecision {
  const { source, nowMs } = input;
  if (!source.autoRouting || !source.enabled || source.billing !== "subscription") {
    return { type: "stay", reason: "source-not-in-pool", rejected: [] };
  }
  if (source.authBlocked) {
    return { type: "stay", reason: "source-auth-blocked", rejected: [] };
  }
  const rejected: Array<AccountRejection> = [];
  const eligible: Array<PoolAccount> = [];
  for (const account of input.accounts) {
    const reason = targetRejection(account, source, nowMs);
    if (reason === null) eligible.push(account);
    else if (reason !== "source") rejected.push({ instanceId: account.instanceId, reason });
  }
  const [target] = eligible.toSorted(byPriorityThenLeastRecentlyUsed);
  if (target === undefined) {
    return { type: "stay", reason: "no-eligible-account", rejected };
  }
  return { type: "switch", toInstanceId: target.instanceId, rejected };
}

/**
 * Server-side check run when a failover continuation is dispatched. Returns the reason to
 * refuse, or null when the command still matches the thread, the failed run and the decision.
 */
export function accountFailoverRefusal(input: {
  readonly commandFromRunId: string;
  readonly latestFailedRunId: string | undefined;
  readonly latestFailedRunIsUsageLimit: boolean;
  readonly threadInstanceId: string;
  readonly runInstanceId: string;
  readonly commandTargetInstanceId: string | undefined;
  readonly decision: AccountFailoverDecision;
}): string | null {
  if (input.latestFailedRunId !== input.commandFromRunId || !input.latestFailedRunIsUsageLimit) {
    return "The run that hit the usage limit is no longer the latest.";
  }
  if (input.threadInstanceId !== input.runInstanceId) {
    return "The thread has already moved to another account.";
  }
  if (input.decision.type !== "switch") {
    return "No other account is eligible for failover now.";
  }
  if (input.commandTargetInstanceId !== input.decision.toInstanceId) {
    return "The target account is no longer the one eligible for failover.";
  }
  return null;
}
