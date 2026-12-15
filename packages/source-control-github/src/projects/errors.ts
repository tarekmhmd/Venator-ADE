import * as Redacted from "effect/Redacted";
import * as Schema from "effect/Schema";

const GITHUB_TOKEN_PATTERN =
  /\b(?:gh[pousr]_[A-Za-z0-9_]{8,}|github_pat_[A-Za-z0-9_]{8,}|v1\.[0-9a-f]{20,})\b/g;

const AUTH_BEARER_PATTERN = /\b(Bearer|token)\s+([^\s"',;}\]]+)/gi;

const AUTH_JSON_HEADER_PATTERN =
  /("(?:authorization|proxy-authorization|cookie)"\s*:\s*")([^"]*)(")/gi;

const SENSITIVE_HEADER_NAMES = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-github-token",
]);

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function redactGitHubTokens(
  input: string,
  extraSecrets?: ReadonlyArray<string | Redacted.Redacted<string> | undefined>,
): string {
  let output = input
    .replace(AUTH_JSON_HEADER_PATTERN, "$1[REDACTED]$3")
    .replace(AUTH_BEARER_PATTERN, "$1 [REDACTED]")
    .replace(GITHUB_TOKEN_PATTERN, "[REDACTED]");

  if (extraSecrets !== undefined) {
    for (const entry of extraSecrets) {
      if (entry === undefined) continue;
      const raw = typeof entry === "string" ? entry : Redacted.value(entry);
      const trimmed = raw.trim();
      if (trimmed.length >= 4) {
        output = output.replace(new RegExp(escapeRegExp(trimmed), "g"), "[REDACTED]");
      }
    }
  }
  return output;
}

function sanitizeValue(
  value: unknown,
  secrets: ReadonlyArray<string | Redacted.Redacted<string> | undefined>,
  depth: number,
  seen: WeakSet<object>,
): unknown {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactGitHubTokens(value, secrets);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (Redacted.isRedacted(value)) return "<redacted>";
  if (typeof value !== "object") return String(value);
  if (seen.has(value)) return "[Circular]";
  if (depth >= 4) return "[Truncated]";
  seen.add(value);

  if (value instanceof Error) {
    const sanitized = new Error(redactGitHubTokens(value.message, secrets));
    sanitized.name = redactGitHubTokens(value.name, secrets);
    if (value.stack !== undefined) {
      sanitized.stack = redactGitHubTokens(value.stack, secrets);
    }
    return sanitized;
  }

  if (Array.isArray(value)) {
    return value.slice(0, 20).map((item) => sanitizeValue(item, secrets, depth + 1, seen));
  }

  const record = value as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(record)) {
    if (SENSITIVE_HEADER_NAMES.has(key.toLowerCase())) {
      next[key] = "[REDACTED]";
    } else {
      next[key] = sanitizeValue(entry, secrets, depth + 1, seen);
    }
  }
  return next;
}

/** Scrubs authorization headers and token strings before retaining an underlying cause. */
export function sanitizeErrorCause(
  cause: unknown,
  extraSecrets?: ReadonlyArray<string | Redacted.Redacted<string> | undefined>,
): unknown {
  return sanitizeValue(cause, extraSecrets ?? [], 0, new WeakSet());
}

export const GithubProjectsAuthFailureReason = Schema.Literals([
  "unauthenticated",
  "forbidden",
  "insufficient-scope",
  "host-disabled",
  "missing-cli",
]);
export type GithubProjectsAuthFailureReason = typeof GithubProjectsAuthFailureReason.Type;

export class GithubProjectsAuthError extends Schema.TaggedError<GithubProjectsAuthError>()(
  "GithubProjectsAuthError",
  {
    host: Schema.String,
    operation: Schema.String,
    reason: GithubProjectsAuthFailureReason,
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {
  override get message(): string {
    switch (this.reason) {
      case "forbidden":
        return `GitHub denied access during ${this.operation} on ${this.host}. Ensure the credential has project and repo scopes.`;
      case "insufficient-scope":
        return `GitHub credential for ${this.host} is missing the required project scope during ${this.operation}.`;
      case "host-disabled":
        return `GitHub host ${this.host} is disabled in settings.`;
      case "missing-cli":
        return `No GitHub credential is available for ${this.host}. Sign in or configure a token.`;
      case "unauthenticated":
        return `GitHub rejected the credential for ${this.host} during ${this.operation}.`;
    }
  }
}

export class GithubProjectsRateLimitError extends Schema.TaggedError<GithubProjectsRateLimitError>()(
  "GithubProjectsRateLimitError",
  {
    host: Schema.String,
    operation: Schema.String,
    isSecondary: Schema.Boolean,
    remaining: Schema.optionalKey(Schema.Int),
    limit: Schema.optionalKey(Schema.Int),
    resetAt: Schema.optionalKey(Schema.String),
    retryAtMs: Schema.optionalKey(Schema.Finite),
  },
) {
  override get message(): string {
    const kind = this.isSecondary ? "secondary rate limit" : "API rate limit";
    const reset = this.resetAt === undefined ? "" : ` Resets at ${this.resetAt}.`;
    return `GitHub ${kind} exceeded during ${this.operation} on ${this.host}.${reset}`;
  }
}

export const GithubProjectsResourceKind = Schema.Literals([
  "project",
  "organization",
  "user",
  "repository",
  "issue",
  "item",
]);
export type GithubProjectsResourceKind = typeof GithubProjectsResourceKind.Type;

export class GithubProjectsNotFoundError extends Schema.TaggedError<GithubProjectsNotFoundError>()(
  "GithubProjectsNotFoundError",
  {
    host: Schema.String,
    operation: Schema.String,
    resource: GithubProjectsResourceKind,
    identifier: Schema.optionalKey(Schema.String),
  },
) {
  override get message(): string {
    const suffix = this.identifier === undefined ? "" : ` (${this.identifier})`;
    return `GitHub ${this.resource}${suffix} was not found on ${this.host}.`;
  }
}

export const GithubProjectsValidationReason = Schema.Literals([
  "invalid-host",
  "invalid-repository",
  "invalid-pagination",
  "invalid-field-value",
  "missing-label",
  "missing-assignee",
  "empty-title",
]);
export type GithubProjectsValidationReason = typeof GithubProjectsValidationReason.Type;

export class GithubProjectsValidationError extends Schema.TaggedError<GithubProjectsValidationError>()(
  "GithubProjectsValidationError",
  {
    operation: Schema.String,
    reason: GithubProjectsValidationReason,
    target: Schema.optionalKey(Schema.String),
  },
) {
  override get message(): string {
    const suffix = this.target === undefined ? "" : `: ${this.target}`;
    return `Invalid GitHub Projects input for ${this.operation} (${this.reason}${suffix}).`;
  }
}

export class GithubProjectsGraphQlError extends Schema.TaggedError<GithubProjectsGraphQlError>()(
  "GithubProjectsGraphQlError",
  {
    host: Schema.String,
    operation: Schema.String,
    status: Schema.Int,
    errorTypes: Schema.Array(Schema.String),
    errorCount: Schema.Int,
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {
  override get message(): string {
    const types = this.errorTypes.length > 0 ? ` [${this.errorTypes.join(", ")}]` : "";
    return `GitHub GraphQL operation ${this.operation} on ${this.host} returned ${this.errorCount} error(s)${types}.`;
  }
}

export const GithubProjectsTransportStage = Schema.Literals([
  "network",
  "timeout",
  "decode",
  "http-status",
]);
export type GithubProjectsTransportStage = typeof GithubProjectsTransportStage.Type;

export class GithubProjectsTransportError extends Schema.TaggedError<GithubProjectsTransportError>()(
  "GithubProjectsTransportError",
  {
    host: Schema.String,
    operation: Schema.String,
    stage: GithubProjectsTransportStage,
    status: Schema.optionalKey(Schema.Int),
    cause: Schema.optionalKey(Schema.Defect()),
  },
) {
  override get message(): string {
    if (this.stage === "http-status" && this.status !== undefined) {
      return `GitHub GraphQL transport failed during ${this.operation} on ${this.host} with HTTP ${this.status}.`;
    }
    return `GitHub GraphQL transport failed (${this.stage}) during ${this.operation} on ${this.host}.`;
  }
}

export type GithubProjectsError =
  | GithubProjectsAuthError
  | GithubProjectsRateLimitError
  | GithubProjectsNotFoundError
  | GithubProjectsValidationError
  | GithubProjectsGraphQlError
  | GithubProjectsTransportError;

export const isGithubProjectsAuthError = Schema.is(GithubProjectsAuthError);
export const isGithubProjectsRateLimitError = Schema.is(GithubProjectsRateLimitError);
export const isGithubProjectsNotFoundError = Schema.is(GithubProjectsNotFoundError);
export const isGithubProjectsValidationError = Schema.is(GithubProjectsValidationError);
export const isGithubProjectsGraphQlError = Schema.is(GithubProjectsGraphQlError);
export const isGithubProjectsTransportError = Schema.is(GithubProjectsTransportError);
