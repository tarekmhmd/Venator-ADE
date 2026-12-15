import * as Schema from "effect/Schema";

import { isRuntimeModeAbove, RuntimeMode } from "./providerPolicy.ts";

/** How much a runtime mode allows, narrowest first. */
const RANK: Record<RuntimeMode, number> = {
  "approval-required": 0,
  "auto-accept-edits": 1,
  auto: 2,
  "full-access": 3,
};

/**
 * Why a thread runs in a mode other than the one asked for, or why it is not full access.
 * `none` means nothing lowered it. Every place that lowers a mode reports one of these, so a
 * restricted thread is never unexplained.
 */
export type RuntimeModeReasonCode =
  | "none"
  /** The caller's own mode capped it, or a child inherited a mode below full access. */
  | "inherited-from-parent"
  /** The administrator's `maxRuntimeMode` capped it. */
  | "managed-policy-max"
  /** The settings file could not be decoded, so the safe default applies. */
  | "settings-decode-failed"
  /** A stored mode the importer did not recognise; it is imported as the safest one. */
  | "unknown-mode-in-import"
  /** An external MCP client approved for read-only access, or with no stored ceiling. */
  | "client-access-ceiling"
  /** The thread's user changed the mode after it was created. */
  | "changed-after-creation"
  /** The provider does not offer the mode that was requested. */
  | `provider-does-not-offer-${RuntimeMode}`;

/**
 * Wire form. A string rather than a closed union, so a client that predates a new reason still
 * decodes the thread.
 */
export const RuntimeModeReason = Schema.String;
export type RuntimeModeReason = typeof RuntimeModeReason.Type;

/** The mode asked for, the one that applies, and why they differ. */
export const RuntimeModeResolution = Schema.Struct({
  requested: RuntimeMode,
  effective: RuntimeMode,
  reason: RuntimeModeReason,
});
export type RuntimeModeResolution = typeof RuntimeModeResolution.Type;

/** A ceiling a requested mode is lowered to, and what to call it when that happens. */
export interface RuntimeModeCap {
  readonly mode: RuntimeMode;
  readonly reason: Exclude<
    RuntimeModeReasonCode,
    "none" | `provider-does-not-offer-${RuntimeMode}`
  >;
}

/** The broadest of `modes` that does not exceed `ceiling`, if any. */
export const broadestRuntimeModeWithin = (
  modes: ReadonlyArray<RuntimeMode>,
  ceiling: RuntimeMode,
): RuntimeMode | undefined =>
  modes
    .filter((mode) => !isRuntimeModeAbove(mode, ceiling))
    .reduce<RuntimeMode | undefined>(
      (best, mode) => (best === undefined || RANK[mode] > RANK[best] ? mode : best),
      undefined,
    );

/**
 * The mode a thread really runs in, and why it is not `requested`. Caps apply in order, then the
 * provider steps down to the broadest mode it offers within it, else `approval-required`. No
 * `supported` means every mode; the reason is the last step that lowered it. `inheritedFromParent`
 * names the parent when the result is below full access and nothing else lowered it.
 */
export function resolveEffectiveRuntimeMode(input: {
  readonly requested: RuntimeMode;
  readonly caps?: ReadonlyArray<RuntimeModeCap | undefined> | undefined;
  readonly supported?: ReadonlyArray<RuntimeMode> | undefined;
  readonly inheritedFromParent?: boolean | undefined;
  /** `safest` runs a mode the provider lacks as `approval-required`, as turns always have. */
  readonly stepDown?: "broadest" | "safest" | undefined;
}): RuntimeModeResolution {
  let effective = input.requested;
  let reason: RuntimeModeReasonCode = "none";
  for (const cap of input.caps ?? []) {
    if (cap !== undefined && isRuntimeModeAbove(effective, cap.mode)) {
      effective = cap.mode;
      reason = cap.reason;
    }
  }
  const supported = input.supported;
  if (supported !== undefined && supported.length > 0 && !supported.includes(effective)) {
    const offered =
      input.stepDown === "safest" ? undefined : broadestRuntimeModeWithin(supported, effective);
    reason = `provider-does-not-offer-${effective}`;
    effective = offered ?? "approval-required";
  }
  if (reason === "none" && input.inheritedFromParent === true && effective !== "full-access") {
    reason = "inherited-from-parent";
  }
  return { requested: input.requested, effective, reason };
}

/**
 * What a tool that starts a thread returns, so a mode lower than the one asked for is never
 * silent. Optional: a thread started in a linked environment may predate the fields.
 */
export const RuntimeModeResolutionFields = {
  requestedRuntimeMode: Schema.optional(RuntimeMode),
  effectiveRuntimeMode: Schema.optional(RuntimeMode),
  runtimeModeReason: Schema.optional(RuntimeModeReason),
};

/** The result fields for `resolution`. */
export const runtimeModeResolutionResult = (resolution: RuntimeModeResolution) => ({
  requestedRuntimeMode: resolution.requested,
  effectiveRuntimeMode: resolution.effective,
  runtimeModeReason: resolution.reason,
});
