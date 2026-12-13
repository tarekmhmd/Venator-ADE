import { assert, describe, it } from "@effect/vitest";

import {
  accountFailoverRefusal,
  chooseFailoverAccount,
  classifyAccountFailure,
  type PoolAccount,
  UNKNOWN_RESET_COOLDOWN_MS,
  usageLimitCooldownUntilMs,
} from "./AccountPool.ts";

const NOW = Date.parse("2026-12-12T10:00:00.000Z");

const account = (
  overrides: Partial<PoolAccount> & { readonly instanceId: string },
): PoolAccount => ({
  driver: "claude",
  enabled: true,
  autoRouting: true,
  billing: "subscription",
  routingPriority: undefined,
  authBlocked: false,
  unavailableUntilMs: 0,
  lastUsedAtMs: undefined,
  ...overrides,
});

describe("chooseFailoverAccount", () => {
  it("moves a usage-limited run to the second account when the first is exhausted", () => {
    const first = account({ instanceId: "claude-a", unavailableUntilMs: NOW + 3_600_000 });
    const second = account({ instanceId: "claude-b" });
    const decision = chooseFailoverAccount({
      source: first,
      accounts: [first, second],
      nowMs: NOW,
    });
    assert.deepStrictEqual(decision, { type: "switch", toInstanceId: "claude-b", rejected: [] });
  });

  it("stays put, with reasons, when every other account is also unavailable", () => {
    const first = account({ instanceId: "claude-a", unavailableUntilMs: NOW + 3_600_000 });
    const second = account({ instanceId: "claude-b", unavailableUntilMs: Infinity });
    const decision = chooseFailoverAccount({
      source: first,
      accounts: [first, second],
      nowMs: NOW,
    });
    assert.deepStrictEqual(decision, {
      type: "stay",
      reason: "no-eligible-account",
      rejected: [{ instanceId: "claude-b", reason: "unavailable" }],
    });
  });

  it("returns to the first account once its cooldown has passed", () => {
    const first = account({ instanceId: "claude-a", unavailableUntilMs: NOW + 60_000 });
    const second = account({ instanceId: "claude-b", unavailableUntilMs: NOW + 120_000 });
    assert.equal(
      chooseFailoverAccount({ source: second, accounts: [first, second], nowMs: NOW }).type,
      "stay",
    );
    const later = NOW + 60_000;
    assert.deepStrictEqual(
      chooseFailoverAccount({ source: second, accounts: [first, second], nowMs: later }),
      { type: "switch", toInstanceId: "claude-a", rejected: [] },
    );
  });

  it("never selects an authentication-blocked account and never fails over from one", () => {
    const first = account({ instanceId: "claude-a", unavailableUntilMs: NOW + 1 });
    const second = account({ instanceId: "claude-b", authBlocked: true });
    assert.deepStrictEqual(
      chooseFailoverAccount({ source: first, accounts: [first, second], nowMs: NOW }),
      {
        type: "stay",
        reason: "no-eligible-account",
        rejected: [{ instanceId: "claude-b", reason: "auth-blocked" }],
      },
    );
    const broken = account({ instanceId: "claude-a", authBlocked: true });
    assert.equal(
      (() => {
        const decision = chooseFailoverAccount({
          source: broken,
          accounts: [broken, account({ instanceId: "claude-b" })],
          nowMs: NOW,
        });
        return decision.type === "stay" && decision.reason;
      })(),
      "source-auth-blocked",
    );
  });

  it("never lands on API billing or on an account whose billing is unknown", () => {
    const first = account({ instanceId: "claude-a", unavailableUntilMs: NOW + 1 });
    const api = account({ instanceId: "claude-api", billing: "api" });
    const unknown = account({ instanceId: "claude-unknown", billing: undefined });
    const decision = chooseFailoverAccount({
      source: first,
      accounts: [first, api, unknown],
      nowMs: NOW,
    });
    assert.deepStrictEqual(decision, {
      type: "stay",
      reason: "no-eligible-account",
      rejected: [
        { instanceId: "claude-api", reason: "api-billing" },
        { instanceId: "claude-unknown", reason: "billing-unknown" },
      ],
    });
  });

  it("uses only accounts the user opted into routing, and only from an opted-in source", () => {
    const first = account({ instanceId: "claude-a", unavailableUntilMs: NOW + 1 });
    const outside = account({ instanceId: "claude-b", autoRouting: false });
    assert.equal(
      chooseFailoverAccount({ source: first, accounts: [first, outside], nowMs: NOW }).type,
      "stay",
    );
    const notOptedIn = account({ instanceId: "claude-a", autoRouting: false });
    assert.equal(
      (() => {
        const decision = chooseFailoverAccount({
          source: notOptedIn,
          accounts: [notOptedIn, account({ instanceId: "claude-b" })],
          nowMs: NOW,
        });
        return decision.type === "stay" && decision.reason;
      })(),
      "source-not-in-pool",
    );
  });

  it("ranks by priority, then by least recently used, and ignores other drivers", () => {
    const first = account({ instanceId: "claude-a", unavailableUntilMs: NOW + 1 });
    const lowPriorityIdle = account({ instanceId: "claude-idle", routingPriority: 5 });
    const highPriority = account({
      instanceId: "claude-high",
      routingPriority: 1,
      lastUsedAtMs: NOW,
    });
    const otherDriver = account({ instanceId: "codex", driver: "codex", routingPriority: 0 });
    const priority = chooseFailoverAccount({
      source: first,
      accounts: [first, lowPriorityIdle, highPriority, otherDriver],
      nowMs: NOW,
    });
    assert.equal(priority.type === "switch" && priority.toInstanceId, "claude-high");
    const tieA = account({ instanceId: "claude-x", lastUsedAtMs: NOW - 10 });
    const tieB = account({ instanceId: "claude-y", lastUsedAtMs: NOW - 99 });
    const decision = chooseFailoverAccount({
      source: first,
      accounts: [first, tieA, tieB],
      nowMs: NOW,
    });
    assert.equal(decision.type === "switch" && decision.toInstanceId, "claude-y");
  });
});

describe("classifyAccountFailure", () => {
  it("separates usage limits, authentication failures and everything else", () => {
    assert.equal(
      classifyAccountFailure({ class: "usage_limit", code: "api_error_429" }),
      "usage_limit",
    );
    assert.equal(
      classifyAccountFailure({ class: "provider_error", code: "api_error_401", message: "" }),
      "authentication",
    );
    assert.equal(
      classifyAccountFailure({
        class: "provider_error",
        code: "authentication_error",
        message: "OAuth token has expired. Please run /login.",
      }),
      "authentication",
    );
    assert.equal(
      classifyAccountFailure({ class: "provider_error", code: "api_error_500", message: "boom" }),
      "other",
    );
    assert.equal(
      classifyAccountFailure({ class: "transport_error", message: "OAuth token has expired" }),
      "other",
    );
  });
});

describe("usageLimitCooldownUntilMs", () => {
  it("uses the provider's reset time, and a labelled fixed window when none is reported", () => {
    const reset = "2026-12-12T11:00:00.000Z";
    assert.equal(
      usageLimitCooldownUntilMs({ resetAt: reset, recordedAtMs: NOW }),
      Date.parse(reset),
    );
    assert.equal(
      usageLimitCooldownUntilMs({ resetAt: null, recordedAtMs: NOW }),
      NOW + UNKNOWN_RESET_COOLDOWN_MS,
    );
    assert.equal(
      usageLimitCooldownUntilMs({ resetAt: "2026-12-12T09:00:00.000Z", recordedAtMs: NOW }),
      NOW,
    );
  });
});

describe("accountFailoverRefusal", () => {
  const switchTo = {
    type: "switch",
    toInstanceId: "claude-b",
    rejected: [],
  } as const;
  const base = {
    commandFromRunId: "run-1",
    latestFailedRunId: "run-1",
    latestFailedRunIsUsageLimit: true,
    threadInstanceId: "claude-a",
    runInstanceId: "claude-a",
    commandTargetInstanceId: "claude-b",
    decision: switchTo,
  };

  it("allows the continuation that still matches the thread, the failed run and the decision", () => {
    assert.equal(accountFailoverRefusal(base), null);
  });

  it("refuses when the run is no longer the latest usage-limited failure", () => {
    assert.notEqual(accountFailoverRefusal({ ...base, latestFailedRunId: "run-2" }), null);
    assert.notEqual(accountFailoverRefusal({ ...base, latestFailedRunIsUsageLimit: false }), null);
  });

  it("refuses when the thread already moved, or the target no longer matches", () => {
    assert.notEqual(accountFailoverRefusal({ ...base, threadInstanceId: "claude-b" }), null);
    assert.notEqual(accountFailoverRefusal({ ...base, commandTargetInstanceId: "claude-c" }), null);
    assert.notEqual(
      accountFailoverRefusal({
        ...base,
        decision: { type: "stay", reason: "no-eligible-account", rejected: [] },
      }),
      null,
    );
  });
});
