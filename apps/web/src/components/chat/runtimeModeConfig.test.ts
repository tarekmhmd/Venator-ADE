import { describe, expect, it } from "vite-plus/test";

import {
  draftRuntimeModeLimitsInstance,
  draftSupportedRuntimeModes,
  resolveCompatibleRuntimeMode,
  runtimeModeReasonNote,
} from "./runtimeModeConfig";

describe("draftSupportedRuntimeModes", () => {
  const supervisedOnly = {
    instanceId: "fx",
    supportedRuntimeModes: ["approval-required"],
  } as const;
  const noAuto = {
    instanceId: "muse",
    supportedRuntimeModes: ["approval-required", "full-access"],
  } as const;
  const everyMode = { instanceId: "codex" };
  const providers = [supervisedOnly, noAuto, everyMode];

  it.each([
    { label: "one provider that supports it", selections: [supervisedOnly, noAuto] },
    { label: "a provider that reports no modes", selections: [supervisedOnly, everyMode] },
  ])("shows Full access when a multi-model draft includes $label", ({ selections }) => {
    const modes = draftSupportedRuntimeModes(
      supervisedOnly.supportedRuntimeModes,
      selections,
      providers,
    );
    expect(resolveCompatibleRuntimeMode("full-access", modes).mode).toBe("full-access");
  });

  it("falls back only when no selected provider can run the mode", () => {
    const modes = draftSupportedRuntimeModes(undefined, [supervisedOnly, noAuto], providers);
    expect(resolveCompatibleRuntimeMode("auto", modes).mode).toBe("approval-required");
  });
});

describe("resolveCompatibleRuntimeMode", () => {
  it("falls back to the broadest supported mode within the one asked for, not the narrowest", () => {
    expect(
      resolveCompatibleRuntimeMode("full-access", ["approval-required", "auto-accept-edits"]),
    ).toMatchObject({
      mode: "auto-accept-edits",
      reason: "provider-does-not-offer-full-access",
    });
  });

  it("never widens past the mode asked for", () => {
    expect(resolveCompatibleRuntimeMode("auto-accept-edits", ["full-access"]).mode).toBe(
      "approval-required",
    );
  });

  it("reports no reason when the provider offers the mode", () => {
    expect(resolveCompatibleRuntimeMode("auto", undefined)).toMatchObject({
      mode: "auto",
      reason: "none",
    });
  });
});

describe("runtimeModeReasonNote", () => {
  it("says why a provider that lacks a mode lowers it, and stays quiet otherwise", () => {
    expect(
      runtimeModeReasonNote({
        requested: "full-access",
        effective: "approval-required",
        reason: "provider-does-not-offer-full-access",
      }),
    ).toContain("does not offer");
    expect(
      runtimeModeReasonNote({ requested: "auto", effective: "auto", reason: "none" }),
    ).toBeUndefined();
  });
});

describe("draftRuntimeModeLimitsInstance", () => {
  const claude = { instanceId: "claude" };
  const codex = { instanceId: "codex" };

  it.each([
    { label: "no multi-model selection", selections: null, expected: "active" },
    { label: "models that share one provider", selections: [claude, claude], expected: "claude" },
    { label: "models on different providers", selections: [claude, codex], expected: undefined },
  ])("checks the limits of the provider every thread uses: $label", ({ selections, expected }) => {
    expect(draftRuntimeModeLimitsInstance("active", selections)).toBe(expected);
  });
});
