// @effect-diagnostics nodeBuiltinImport:off - The client is Promise-based and needs a synchronous hash.
import * as NodeCrypto from "node:crypto";
import * as Schema from "effect/Schema";

export const GithubRateLimitInfo = Schema.Struct({
  limit: Schema.Int,
  remaining: Schema.Int,
  used: Schema.Int,
  cost: Schema.Int,
  resetAt: Schema.String,
  resetAtMs: Schema.Finite,
});
export type GithubRateLimitInfo = typeof GithubRateLimitInfo.Type;

export const GithubPageInfo = Schema.Struct({
  hasNextPage: Schema.Boolean,
  endCursor: Schema.NullOr(Schema.String),
});
export type GithubPageInfo = typeof GithubPageInfo.Type;

export const GithubProjectOwnerKind = Schema.Literals(["user", "organization"]);
export type GithubProjectOwnerKind = typeof GithubProjectOwnerKind.Type;

export const GithubProjectOwner = Schema.Struct({
  kind: GithubProjectOwnerKind,
  id: Schema.String,
  login: Schema.String,
});
export type GithubProjectOwner = typeof GithubProjectOwner.Type;

export const GithubOrganizationSummary = Schema.Struct({
  id: Schema.String,
  login: Schema.String,
  name: Schema.NullOr(Schema.String),
  avatarUrl: Schema.NullOr(Schema.String),
});
export type GithubOrganizationSummary = typeof GithubOrganizationSummary.Type;

export const GithubProjectActor = Schema.Struct({
  id: Schema.NullOr(Schema.String),
  login: Schema.String,
  name: Schema.NullOr(Schema.String),
  avatarUrl: Schema.NullOr(Schema.String),
});
export type GithubProjectActor = typeof GithubProjectActor.Type;

export const GithubProjectLabel = Schema.Struct({
  id: Schema.NullOr(Schema.String),
  name: Schema.String,
  color: Schema.NullOr(Schema.String),
  description: Schema.NullOr(Schema.String),
});
export type GithubProjectLabel = typeof GithubProjectLabel.Type;

export const GithubProjectMilestone = Schema.Struct({
  id: Schema.String,
  number: Schema.Int,
  title: Schema.String,
  state: Schema.Literals(["OPEN", "CLOSED"]),
  dueOn: Schema.NullOr(Schema.String),
  url: Schema.String,
});
export type GithubProjectMilestone = typeof GithubProjectMilestone.Type;

export const GithubProjectRepositoryRef = Schema.Struct({
  id: Schema.String,
  nameWithOwner: Schema.String,
  url: Schema.String,
});
export type GithubProjectRepositoryRef = typeof GithubProjectRepositoryRef.Type;

export const GithubProjectSummary = Schema.Struct({
  id: Schema.String,
  number: Schema.Int,
  title: Schema.String,
  shortDescription: Schema.NullOr(Schema.String),
  readme: Schema.NullOr(Schema.String),
  url: Schema.String,
  closed: Schema.Boolean,
  public: Schema.Boolean,
  template: Schema.Boolean,
  viewerCanUpdate: Schema.Boolean,
  owner: GithubProjectOwner,
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type GithubProjectSummary = typeof GithubProjectSummary.Type;

export const GithubProjectSingleSelectOption = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.String,
  description: Schema.NullOr(Schema.String),
});
export type GithubProjectSingleSelectOption = typeof GithubProjectSingleSelectOption.Type;

export const GithubProjectIterationEntry = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  startDate: Schema.String,
  duration: Schema.Int,
});
export type GithubProjectIterationEntry = typeof GithubProjectIterationEntry.Type;

export const GithubProjectIterationConfiguration = Schema.Struct({
  duration: Schema.Int,
  startDay: Schema.Int,
  iterations: Schema.Array(GithubProjectIterationEntry),
  completedIterations: Schema.Array(GithubProjectIterationEntry),
});
export type GithubProjectIterationConfiguration = typeof GithubProjectIterationConfiguration.Type;

export const GithubProjectSingleSelectField = Schema.Struct({
  kind: Schema.Literal("single_select"),
  id: Schema.String,
  name: Schema.String,
  isStatus: Schema.Boolean,
  options: Schema.Array(GithubProjectSingleSelectOption),
  createdAt: Schema.NullOr(Schema.String),
  updatedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectSingleSelectField = typeof GithubProjectSingleSelectField.Type;

export const GithubProjectIterationField = Schema.Struct({
  kind: Schema.Literal("iteration"),
  id: Schema.String,
  name: Schema.String,
  configuration: GithubProjectIterationConfiguration,
  createdAt: Schema.NullOr(Schema.String),
  updatedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectIterationField = typeof GithubProjectIterationField.Type;

export const GithubProjectScalarFieldKind = Schema.Literals([
  "date",
  "number",
  "text",
  "title",
  "assignees",
  "labels",
  "milestone",
  "repository",
]);
export type GithubProjectScalarFieldKind = typeof GithubProjectScalarFieldKind.Type;

export const GithubProjectScalarField = Schema.Struct({
  kind: GithubProjectScalarFieldKind,
  id: Schema.String,
  name: Schema.String,
  createdAt: Schema.NullOr(Schema.String),
  updatedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectScalarField = typeof GithubProjectScalarField.Type;

export const GithubProjectUnsupportedField = Schema.Struct({
  kind: Schema.Literal("unsupported"),
  id: Schema.String,
  name: Schema.String,
  rawDataType: Schema.String,
  rawTypename: Schema.String,
  createdAt: Schema.NullOr(Schema.String),
  updatedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectUnsupportedField = typeof GithubProjectUnsupportedField.Type;

export const GithubProjectField = Schema.Union([
  GithubProjectSingleSelectField,
  GithubProjectIterationField,
  GithubProjectScalarField,
  GithubProjectUnsupportedField,
]);
export type GithubProjectField = typeof GithubProjectField.Type;

export const GithubProjectViewLayout = Schema.Literals(["board", "table", "roadmap", "unknown"]);
export type GithubProjectViewLayout = typeof GithubProjectViewLayout.Type;

export const GithubProjectViewSortField = Schema.Struct({
  fieldId: Schema.String,
  direction: Schema.Literals(["ASC", "DESC"]),
});
export type GithubProjectViewSortField = typeof GithubProjectViewSortField.Type;

export const GithubProjectView = Schema.Struct({
  id: Schema.String,
  number: Schema.Int,
  name: Schema.String,
  layout: GithubProjectViewLayout,
  filter: Schema.NullOr(Schema.String),
  visibleFieldIds: Schema.Array(Schema.String),
  groupByFieldIds: Schema.Array(Schema.String),
  verticalGroupByFieldIds: Schema.Array(Schema.String),
  sortBy: Schema.Array(GithubProjectViewSortField),
  createdAt: Schema.NullOr(Schema.String),
  updatedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectView = typeof GithubProjectView.Type;

export const GithubProjectStructure = Schema.Struct({
  project: GithubProjectSummary,
  statusFieldId: Schema.NullOr(Schema.String),
  fields: Schema.Array(GithubProjectField),
  views: Schema.Array(GithubProjectView),
  viewsAvailable: Schema.Boolean,
});
export type GithubProjectStructure = typeof GithubProjectStructure.Type;

export const GithubProjectSingleSelectFieldValue = Schema.Struct({
  kind: Schema.Literal("single_select"),
  fieldId: Schema.String,
  fieldName: Schema.String,
  optionId: Schema.NullOr(Schema.String),
  name: Schema.NullOr(Schema.String),
  color: Schema.NullOr(Schema.String),
  updatedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectSingleSelectFieldValue = typeof GithubProjectSingleSelectFieldValue.Type;

export const GithubProjectIterationFieldValue = Schema.Struct({
  kind: Schema.Literal("iteration"),
  fieldId: Schema.String,
  fieldName: Schema.String,
  iterationId: Schema.String,
  title: Schema.String,
  startDate: Schema.String,
  duration: Schema.Int,
  updatedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectIterationFieldValue = typeof GithubProjectIterationFieldValue.Type;

export const GithubProjectDateFieldValue = Schema.Struct({
  kind: Schema.Literal("date"),
  fieldId: Schema.String,
  fieldName: Schema.String,
  date: Schema.NullOr(Schema.String),
  updatedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectDateFieldValue = typeof GithubProjectDateFieldValue.Type;

export const GithubProjectNumberFieldValue = Schema.Struct({
  kind: Schema.Literal("number"),
  fieldId: Schema.String,
  fieldName: Schema.String,
  number: Schema.NullOr(Schema.Finite),
  updatedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectNumberFieldValue = typeof GithubProjectNumberFieldValue.Type;

export const GithubProjectTextFieldValue = Schema.Struct({
  kind: Schema.Literal("text"),
  fieldId: Schema.String,
  fieldName: Schema.String,
  text: Schema.NullOr(Schema.String),
  updatedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectTextFieldValue = typeof GithubProjectTextFieldValue.Type;

export const GithubProjectAssigneesFieldValue = Schema.Struct({
  kind: Schema.Literal("assignees"),
  fieldId: Schema.String,
  fieldName: Schema.String,
  users: Schema.Array(GithubProjectActor),
});
export type GithubProjectAssigneesFieldValue = typeof GithubProjectAssigneesFieldValue.Type;

export const GithubProjectLabelsFieldValue = Schema.Struct({
  kind: Schema.Literal("labels"),
  fieldId: Schema.String,
  fieldName: Schema.String,
  labels: Schema.Array(GithubProjectLabel),
});
export type GithubProjectLabelsFieldValue = typeof GithubProjectLabelsFieldValue.Type;

export const GithubProjectMilestoneFieldValue = Schema.Struct({
  kind: Schema.Literal("milestone"),
  fieldId: Schema.String,
  fieldName: Schema.String,
  milestone: Schema.NullOr(GithubProjectMilestone),
});
export type GithubProjectMilestoneFieldValue = typeof GithubProjectMilestoneFieldValue.Type;

export const GithubProjectRepositoryFieldValue = Schema.Struct({
  kind: Schema.Literal("repository"),
  fieldId: Schema.String,
  fieldName: Schema.String,
  repository: Schema.NullOr(GithubProjectRepositoryRef),
});
export type GithubProjectRepositoryFieldValue = typeof GithubProjectRepositoryFieldValue.Type;

export const GithubProjectUnsupportedFieldValue = Schema.Struct({
  kind: Schema.Literal("unsupported"),
  fieldId: Schema.String,
  fieldName: Schema.String,
  rawDataType: Schema.String,
  rawTypename: Schema.String,
  updatedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectUnsupportedFieldValue = typeof GithubProjectUnsupportedFieldValue.Type;

export const GithubProjectFieldValue = Schema.Union([
  GithubProjectSingleSelectFieldValue,
  GithubProjectIterationFieldValue,
  GithubProjectDateFieldValue,
  GithubProjectNumberFieldValue,
  GithubProjectTextFieldValue,
  GithubProjectAssigneesFieldValue,
  GithubProjectLabelsFieldValue,
  GithubProjectMilestoneFieldValue,
  GithubProjectRepositoryFieldValue,
  GithubProjectUnsupportedFieldValue,
]);
export type GithubProjectFieldValue = typeof GithubProjectFieldValue.Type;

export const GithubProjectItemContentType = Schema.Literals([
  "issue",
  "pull_request",
  "draft_issue",
  "redacted",
]);
export type GithubProjectItemContentType = typeof GithubProjectItemContentType.Type;

export const GithubProjectIssueContent = Schema.Struct({
  type: Schema.Literal("issue"),
  nodeId: Schema.String,
  number: Schema.Int,
  title: Schema.String,
  body: Schema.String,
  url: Schema.String,
  state: Schema.Literals(["OPEN", "CLOSED"]),
  stateReason: Schema.NullOr(Schema.String),
  repository: Schema.NullOr(GithubProjectRepositoryRef),
  author: Schema.NullOr(GithubProjectActor),
  assignees: Schema.Array(GithubProjectActor),
  labels: Schema.Array(GithubProjectLabel),
  milestone: Schema.NullOr(GithubProjectMilestone),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  closedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectIssueContent = typeof GithubProjectIssueContent.Type;

export const GithubProjectPullRequestContent = Schema.Struct({
  type: Schema.Literal("pull_request"),
  nodeId: Schema.String,
  number: Schema.Int,
  title: Schema.String,
  body: Schema.String,
  url: Schema.String,
  state: Schema.Literals(["OPEN", "CLOSED", "MERGED"]),
  isDraft: Schema.Boolean,
  headRefName: Schema.String,
  baseRefName: Schema.String,
  repository: Schema.NullOr(GithubProjectRepositoryRef),
  author: Schema.NullOr(GithubProjectActor),
  assignees: Schema.Array(GithubProjectActor),
  labels: Schema.Array(GithubProjectLabel),
  milestone: Schema.NullOr(GithubProjectMilestone),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  closedAt: Schema.NullOr(Schema.String),
  mergedAt: Schema.NullOr(Schema.String),
});
export type GithubProjectPullRequestContent = typeof GithubProjectPullRequestContent.Type;

export const GithubProjectDraftIssueContent = Schema.Struct({
  type: Schema.Literal("draft_issue"),
  nodeId: Schema.String,
  title: Schema.String,
  body: Schema.String,
  creator: Schema.NullOr(GithubProjectActor),
  assignees: Schema.Array(GithubProjectActor),
  createdAt: Schema.String,
  updatedAt: Schema.String,
});
export type GithubProjectDraftIssueContent = typeof GithubProjectDraftIssueContent.Type;

export const GithubProjectRedactedContent = Schema.Struct({
  type: Schema.Literal("redacted"),
});
export type GithubProjectRedactedContent = typeof GithubProjectRedactedContent.Type;

export const GithubProjectItemContent = Schema.Union([
  GithubProjectIssueContent,
  GithubProjectPullRequestContent,
  GithubProjectDraftIssueContent,
  GithubProjectRedactedContent,
]);
export type GithubProjectItemContent = typeof GithubProjectItemContent.Type;

export const GithubProjectItem = Schema.Struct({
  id: Schema.String,
  projectId: Schema.String,
  contentType: GithubProjectItemContentType,
  contentNodeId: Schema.NullOr(Schema.String),
  isArchived: Schema.Boolean,
  createdAt: Schema.String,
  updatedAt: Schema.String,
  content: GithubProjectItemContent,
  fieldValues: Schema.Record(Schema.String, GithubProjectFieldValue),
  contentHash: Schema.String,
});
export type GithubProjectItem = typeof GithubProjectItem.Type;

export const GithubIssueSummary = Schema.Struct({
  id: Schema.String,
  number: Schema.Int,
  title: Schema.String,
  body: Schema.String,
  url: Schema.String,
  state: Schema.Literals(["OPEN", "CLOSED"]),
  stateReason: Schema.NullOr(Schema.String),
  repository: Schema.NullOr(GithubProjectRepositoryRef),
  author: Schema.NullOr(GithubProjectActor),
  assignees: Schema.Array(GithubProjectActor),
  labels: Schema.Array(GithubProjectLabel),
  milestone: Schema.NullOr(GithubProjectMilestone),
  createdAt: Schema.String,
  updatedAt: Schema.String,
  closedAt: Schema.NullOr(Schema.String),
});
export type GithubIssueSummary = typeof GithubIssueSummary.Type;

export const decodeGithubProjectSummary = Schema.decodeUnknownSync(GithubProjectSummary);
export const decodeGithubProjectStructure = Schema.decodeUnknownSync(GithubProjectStructure);
export const decodeGithubProjectItem = Schema.decodeUnknownSync(GithubProjectItem);

function canonicalizeForHash(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map(canonicalizeForHash);
  const record = value as Record<string, unknown>;
  const sorted: Record<string, unknown> = {};
  for (const key of Object.keys(record).toSorted()) {
    sorted[key] = canonicalizeForHash(record[key]);
  }
  return sorted;
}

/**
 * Deterministic SHA-256 content hash over an item's normalized identity, archive state, content,
 * and sorted field-value map (excluding volatile per-field updatedAt timestamps so idempotent
 * re-fetches compare cleanly, while capturing every semantic value change).
 */
export function computeProjectItemHash(input: {
  readonly id: string;
  readonly projectId: string;
  readonly contentType: GithubProjectItemContentType;
  readonly contentNodeId: string | null;
  readonly isArchived: boolean;
  readonly content: GithubProjectItemContent;
  readonly fieldValues: Readonly<Record<string, GithubProjectFieldValue>>;
}): string {
  const normalizedFieldValues: Record<string, unknown> = {};
  for (const fieldId of Object.keys(input.fieldValues).toSorted()) {
    const entry = input.fieldValues[fieldId];
    if (entry === undefined) continue;
    if ("updatedAt" in entry) {
      const { updatedAt: _ignoredUpdatedAt, ...semantic } = entry;
      normalizedFieldValues[fieldId] = semantic;
    } else {
      normalizedFieldValues[fieldId] = entry;
    }
  }

  const normalizedContent = (() => {
    switch (input.content.type) {
      case "issue": {
        const { updatedAt: _u, createdAt: _c, ...semantic } = input.content;
        return semantic;
      }
      case "pull_request": {
        const { updatedAt: _u, createdAt: _c, ...semantic } = input.content;
        return semantic;
      }
      case "draft_issue": {
        const { updatedAt: _u, createdAt: _c, ...semantic } = input.content;
        return semantic;
      }
      case "redacted":
        return input.content;
    }
  })();

  const payload = JSON.stringify(
    canonicalizeForHash({
      id: input.id,
      projectId: input.projectId,
      contentType: input.contentType,
      contentNodeId: input.contentNodeId,
      isArchived: input.isArchived,
      content: normalizedContent,
      fieldValues: normalizedFieldValues,
    }),
  );

  return NodeCrypto.createHash("sha256").update(payload).digest("hex");
}
