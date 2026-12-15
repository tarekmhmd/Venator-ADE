import { describe, expect, it } from "vite-plus/test";

import { resolveEffectiveRuntimeMode } from "./runtimeModeDiagnostic.ts";

describe("resolveEffectiveRuntimeMode", () => {
  it("leaves a mode nothing lowers alone", () => {
    expect(resolveEffectiveRuntimeMode({ requested: "full-access" })).toEqual({
      requested: "full-access",
      effective: "full-access",
      reason: "none",
    });
    expect(
      resolveEffectiveRuntimeMode({
        requested: "auto",
        supported: ["approval-required", "auto", "full-access"],
        caps: [{ mode: "full-access", reason: "inherited-from-parent" }],
      }),
    ).toEqual({ requested: "auto", effective: "auto", reason: "none" });
  });

  it("treats a provider that lists no modes as offering all of them", () => {
    expect(resolveEffectiveRuntimeMode({ requested: "full-access", supported: [] }).effective).toBe(
      "full-access",
    );
    expect(
      resolveEffectiveRuntimeMode({ requested: "full-access", supported: undefined }).effective,
    ).toBe("full-access");
  });

  it("steps down to the broadest supported mode, not the narrowest", () => {
    expect(
      resolveEffectiveRuntimeMode({
        requested: "full-access",
        supported: ["approval-required", "auto-accept-edits"],
      }),
    ).toEqual({
      requested: "full-access",
      effective: "auto-accept-edits",
      reason: "provider-does-not-offer-full-access",
    });
  });

  it("falls back to approval-required when asked for the safest step-down", () => {
    expect(
      resolveEffectiveRuntimeMode({
        requested: "full-access",
        supported: ["approval-required", "auto"],
        stepDown: "safest",
      }),
    ).toEqual({
      requested: "full-access",
      effective: "approval-required",
      reason: "provider-does-not-offer-full-access",
    });
  });

  it("never steps up past the requested mode", () => {
    // Only broader modes are offered: nothing fits, so the safest applies.
    expect(
      resolveEffectiveRuntimeMode({ requested: "auto-accept-edits", supported: ["full-access"] }),
    ).toEqual({
      requested: "auto-accept-edits",
      effective: "approval-required",
      reason: "provider-does-not-offer-auto-accept-edits",
    });
  });

  it("caps a request at the parent's mode and says so", () => {
    expect(
      resolveEffectiveRuntimeMode({
        requested: "full-access",
        caps: [{ mode: "approval-required", reason: "inherited-from-parent" }],
      }),
    ).toEqual({
      requested: "full-access",
      effective: "approval-required",
      reason: "inherited-from-parent",
    });
  });

  it("names the administrator's ceiling, and the last step that lowered the mode", () => {
    expect(
      resolveEffectiveRuntimeMode({
        requested: "full-access",
        caps: [
          { mode: "full-access", reason: "inherited-from-parent" },
          { mode: "auto", reason: "managed-policy-max" },
        ],
      }).reason,
    ).toBe("managed-policy-max");
    // The provider then lowers the capped mode further.
    expect(
      resolveEffectiveRuntimeMode({
        requested: "full-access",
        caps: [{ mode: "auto", reason: "managed-policy-max" }],
        supported: ["approval-required", "full-access"],
      }),
    ).toEqual({
      requested: "full-access",
      effective: "approval-required",
      reason: "provider-does-not-offer-auto",
    });
  });

  it("reports a child that is restricted only because its parent is", () => {
    expect(
      resolveEffectiveRuntimeMode({ requested: "approval-required", inheritedFromParent: true }),
    ).toEqual({
      requested: "approval-required",
      effective: "approval-required",
      reason: "inherited-from-parent",
    });
    expect(
      resolveEffectiveRuntimeMode({ requested: "full-access", inheritedFromParent: true }).reason,
    ).toBe("none");
  });

  it("is never broader than the request", () => {
    const modes = ["approval-required", "auto-accept-edits", "auto", "full-access"] as const;
    const rank = (mode: (typeof modes)[number]) => modes.indexOf(mode);
    for (const requested of modes) {
      for (const cap of modes) {
        for (const offered of [
          undefined,
          [],
          ["full-access"],
          ["approval-required", "auto"],
        ] as const) {
          const { effective } = resolveEffectiveRuntimeMode({
            requested,
            caps: [{ mode: cap, reason: "managed-policy-max" }],
            supported: offered,
          });
          expect(rank(effective)).toBeLessThanOrEqual(rank(requested));
        }
      }
    }
  });
});
