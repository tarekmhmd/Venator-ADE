import * as Struct from "effect/Struct";
import * as Schema from "effect/Schema";
import {
  IsoDateTime,
  NonNegativeInt,
  PositiveInt,
  ProjectId,
  RunId,
  ThreadId,
  TrimmedNonEmptyString,
} from "./baseSchemas.ts";
import { ProviderInstanceId } from "./providerInstance.ts";
import { ProviderOptionSelections } from "./model.ts";

export const BoardId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("BoardId"));
export type BoardId = typeof BoardId.Type;
export const BoardColumnId = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("BoardColumnId"),
);
export type BoardColumnId = typeof BoardColumnId.Type;
export const BoardTaskId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("BoardTaskId"));
export type BoardTaskId = typeof BoardTaskId.Type;
export const BoardFieldId = Schema.String.check(Schema.isUUID()).pipe(Schema.brand("BoardFieldId"));
export type BoardFieldId = typeof BoardFieldId.Type;
export const BoardTemplateId = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("BoardTemplateId"),
);
export type BoardTemplateId = typeof BoardTemplateId.Type;
export const BoardFilterId = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("BoardFilterId"),
);
export type BoardFilterId = typeof BoardFilterId.Type;
export const BoardActivityId = Schema.String.check(Schema.isUUID()).pipe(
  Schema.brand("BoardActivityId"),
);
export type BoardActivityId = typeof BoardActivityId.Type;

const Name = TrimmedNonEmptyString.check(Schema.isMaxLength(512));
const Order = Schema.String.check(Schema.isPattern(/^[0-9]*[1-9]$/));
const JsonMap = Schema.Record(Schema.String, Schema.Json);
export const BoardView = Schema.Literals(["kanban", "table", "list", "roadmap"]);
export const BoardScope = Schema.Literals(["personal", "workspace", "global"]);
export const BoardSource = Schema.Literals([
  "native",
  "github-import",
  "github-readonly",
  "github-sync",
]);
export const BoardColumnRole = Schema.Literals([
  "backlog",
  "todo",
  "in-progress",
  "review",
  "blocked",
  "done",
  "custom",
]);
export const ExecutionState = Schema.Literals([
  "idle",
  "queued",
  "running",
  "waiting-approval",
  "waiting-input",
  "blocked-by-dependency",
  "paused",
  "failed",
  "cancelled",
  "awaiting-review",
  "completed",
]);
export type ExecutionState = typeof ExecutionState.Type;
export const BoardColumn = Schema.Struct({
  id: BoardColumnId,
  boardId: BoardId,
  name: Name,
  color: Schema.String,
  order: Order,
  wipLimit: Schema.NullOr(PositiveInt),
  collapsed: Schema.Boolean,
  role: BoardColumnRole,
});
export type BoardColumn = typeof BoardColumn.Type;
export const BoardViewPrefs = Schema.Struct({
  grouping: Schema.optionalKey(Schema.String),
  sort: Schema.optionalKey(
    Schema.Array(Schema.Struct({ field: Name, direction: Schema.Literals(["asc", "desc"]) })),
  ),
  filters: Schema.optionalKey(JsonMap),
});
export const BoardSavedFilter = Schema.Struct({
  id: BoardFilterId,
  boardId: BoardId,
  name: Name,
  prefs: BoardViewPrefs,
});
export type BoardSavedFilter = typeof BoardSavedFilter.Type;
export const BoardCustomField = Schema.Struct({
  id: BoardFieldId,
  boardId: BoardId,
  name: Name,
  type: Schema.Literals(["text", "number", "date", "select", "iteration"]),
  options: Schema.Array(Name),
});
export type BoardCustomField = typeof BoardCustomField.Type;
export const BoardGithubFieldMapping = Schema.Struct({
  githubFieldId: Name,
  kind: Schema.Literals(["text", "number", "date", "single_select", "iteration"]),
  optionIdsByName: Schema.optionalKey(Schema.Record(Schema.String, Name)),
});
export type BoardGithubFieldMapping = typeof BoardGithubFieldMapping.Type;

export const BoardGithubLink = Schema.Struct({
  accountId: Name,
  owner: Name,
  projectId: Name,
  number: PositiveInt,
  url: Schema.String,
  host: Schema.optionalKey(Name),
  statusFieldId: Schema.optionalKey(Schema.NullOr(Name)),
  columnOptionMap: Schema.optionalKey(Schema.Record(BoardColumnId, Name)),
  fieldMap: Schema.optionalKey(Schema.Record(BoardFieldId, BoardGithubFieldMapping)),
  includeArchivedItems: Schema.optionalKey(Schema.Boolean),
});
export type BoardGithubLink = typeof BoardGithubLink.Type;
export const BoardExecutionMapping = Schema.Struct({
  idle: Schema.optionalKey(Schema.NullOr(BoardColumnId)),
  queued: Schema.optionalKey(Schema.NullOr(BoardColumnId)),
  running: Schema.optionalKey(Schema.NullOr(BoardColumnId)),
  "waiting-approval": Schema.optionalKey(Schema.NullOr(BoardColumnId)),
  "waiting-input": Schema.optionalKey(Schema.NullOr(BoardColumnId)),
  "blocked-by-dependency": Schema.optionalKey(Schema.NullOr(BoardColumnId)),
  paused: Schema.optionalKey(Schema.NullOr(BoardColumnId)),
  failed: Schema.optionalKey(Schema.NullOr(BoardColumnId)),
  cancelled: Schema.optionalKey(Schema.NullOr(BoardColumnId)),
  "awaiting-review": Schema.optionalKey(Schema.NullOr(BoardColumnId)),
  completed: Schema.optionalKey(Schema.NullOr(BoardColumnId)),
});
const audited = { createdAt: IsoDateTime, updatedAt: IsoDateTime, version: PositiveInt };
export const Board = Schema.Struct({
  id: BoardId,
  name: Name,
  description: Schema.String,
  icon: Schema.String,
  color: Schema.String,
  scope: BoardScope,
  projectId: Schema.NullOr(ProjectId),
  pinned: Schema.Boolean,
  favorite: Schema.Boolean,
  archivedAt: Schema.NullOr(IsoDateTime),
  columns: Schema.Array(BoardColumn),
  defaultView: BoardView,
  viewPrefs: BoardViewPrefs,
  executionMapping: BoardExecutionMapping,
  source: BoardSource,
  githubLink: Schema.optionalKey(BoardGithubLink),
  ...audited,
});
export type Board = typeof Board.Type;

export const BoardTaskLinks = Schema.Struct({
  threadIds: Schema.Array(ThreadId),
  branch: Schema.optionalKey(Schema.String),
  worktreePath: Schema.optionalKey(Schema.String),
  commits: Schema.Array(Schema.String),
  pullRequests: Schema.Array(Schema.String),
  githubIssue: Schema.optionalKey(Schema.String),
});
export const BoardAssignedAgent = Schema.Struct({
  providerInstanceId: ProviderInstanceId,
  model: Name,
  options: Schema.optionalKey(ProviderOptionSelections),
});
export const BoardPriority = Schema.Literals(["none", "low", "medium", "high", "urgent"]);
export const BoardTaskReference = Schema.Struct({
  kind: Schema.Literals(["url", "file", "attachment"]),
  value: TrimmedNonEmptyString,
  label: Schema.optionalKey(Schema.String),
});
const DateOnly = Schema.String.check(Schema.isPattern(/^\d{4}-\d{2}-\d{2}$/));
const taskFields = {
  title: Name,
  descriptionMd: Schema.String,
  priority: BoardPriority,
  labels: Schema.Array(Name),
  assigneeLogin: Schema.NullOr(Name),
  assignedAgent: Schema.NullOr(BoardAssignedAgent),
  projectId: Schema.NullOr(ProjectId),
  repo: Schema.NullOr(Schema.String),
  startDate: Schema.NullOr(DateOnly),
  dueDate: Schema.NullOr(DateOnly),
  estimateMinutes: Schema.NullOr(NonNegativeInt),
  checklist: Schema.Array(
    Schema.Struct({ id: Name, text: TrimmedNonEmptyString, done: Schema.Boolean }),
  ),
  references: Schema.Array(BoardTaskReference),
  customFields: Schema.Record(
    BoardFieldId,
    Schema.Union([Schema.String, Schema.Finite, Schema.Null]),
  ),
};
export const BoardTask = Schema.Struct({
  ...taskFields,
  id: BoardTaskId,
  boardId: BoardId,
  columnId: BoardColumnId,
  order: Order,
  parentTaskId: Schema.NullOr(BoardTaskId),
  blockedByTaskIds: Schema.Array(BoardTaskId),
  links: BoardTaskLinks,
  executionState: ExecutionState,
  lastThreadId: Schema.optionalKey(ThreadId),
  lastRunId: Schema.optionalKey(RunId),
  lastError: Schema.optionalKey(Schema.String),
  githubItemId: Schema.optionalKey(Schema.String),
  githubContentId: Schema.optionalKey(Schema.String),
  githubNodeId: Schema.optionalKey(Schema.String),
  lastSyncedAt: Schema.optionalKey(IsoDateTime),
  remoteHash: Schema.optionalKey(Schema.String),
  ...audited,
});
export type BoardTask = typeof BoardTask.Type;
export const BoardActivity = Schema.Struct({
  id: BoardActivityId,
  boardId: BoardId,
  taskId: BoardTaskId,
  actor: Schema.String,
  createdAt: IsoDateTime,
  kind: Schema.Literals([
    "created",
    "updated",
    "moved",
    "deleted",
    "copied",
    "dependency",
    "comment",
    "restored",
  ]),
  text: Schema.optionalKey(TrimmedNonEmptyString),
});
export type BoardActivity = typeof BoardActivity.Type;
export const BoardSyncState = Schema.Struct({
  boardId: BoardId,
  mode: Schema.Literals(["import", "readonly", "sync"]),
  lastSyncedAt: Schema.NullOr(IsoDateTime),
  cursor: Schema.NullOr(Schema.String),
  status: Schema.Literals(["idle", "syncing", "error", "conflict", "offline"]),
  queue: Schema.Array(Schema.Struct({ id: Name, kind: Name, payload: JsonMap })),
  conflicts: Schema.Array(
    Schema.Struct({
      taskId: BoardTaskId,
      field: Name,
      local: Schema.Json,
      remote: Schema.Json,
      remoteUpdatedAt: IsoDateTime,
    }),
  ),
});
export type BoardSyncState = typeof BoardSyncState.Type;

export const BoardTaskDraft = Schema.Struct({
  ...Struct.map(taskFields, Schema.optionalKey),
  title: Name,
});
export type BoardTaskDraft = typeof BoardTaskDraft.Type;
export const BoardTemplate = Schema.Struct({
  id: BoardTemplateId,
  boardId: BoardId,
  name: Name,
  task: BoardTaskDraft,
});
export type BoardTemplate = typeof BoardTemplate.Type;
export const BoardDetail = Schema.Struct({
  board: Board,
  tasks: Schema.Array(BoardTask),
  customFields: Schema.Array(BoardCustomField),
  templates: Schema.Array(BoardTemplate),
  savedFilters: Schema.Array(BoardSavedFilter),
});
export type BoardDetail = typeof BoardDetail.Type;
export const BoardTaskPatch = Schema.Struct({
  ...Struct.map(taskFields, Schema.optionalKey),
  parentTaskId: Schema.optionalKey(Schema.NullOr(BoardTaskId)),
  links: Schema.optionalKey(BoardTaskLinks),
});
export type BoardTaskPatch = typeof BoardTaskPatch.Type;
const boardPatch = Struct.map(
  Struct.pick(Board.fields, [
    "name",
    "description",
    "icon",
    "color",
    "scope",
    "projectId",
    "pinned",
    "favorite",
    "defaultView",
    "viewPrefs",
  ]),
  Schema.optionalKey,
);
const columnPatch = Struct.map(
  Struct.pick(BoardColumn.fields, ["name", "color", "wipLimit", "collapsed", "role"]),
  Schema.optionalKey,
);
const write = { boardId: BoardId, version: PositiveInt };
const task = { ...write, taskId: BoardTaskId };
const position = { columnId: BoardColumnId, beforeTaskId: Schema.optionalKey(BoardTaskId) };
const destination = {
  ...task,
  ...position,
  destinationBoardId: BoardId,
  destinationVersion: PositiveInt,
};
const dependency = Schema.Struct({ ...task, blockedByTaskId: BoardTaskId });
const empty = Schema.Struct({});
export const BoardInputs = {
  list: Schema.Struct({ includeArchived: Schema.optionalKey(Schema.Boolean) }),
  get: Schema.Struct({ boardId: BoardId }),
  create: Schema.Struct({ ...boardPatch, name: Name }),
  update: Schema.Struct({
    ...write,
    patch: Schema.Struct({
      ...boardPatch,
      executionMapping: Schema.optionalKey(BoardExecutionMapping),
    }),
  }),
  duplicate: Schema.Struct({ ...write, name: Name }),
  archive: Schema.Struct({ ...write, archived: Schema.Boolean }),
  delete: Schema.Struct(write),
  createColumn: Schema.Struct({
    ...write,
    ...columnPatch,
    name: Name,
    beforeColumnId: Schema.optionalKey(BoardColumnId),
  }),
  updateColumn: Schema.Struct({
    ...write,
    columnId: BoardColumnId,
    patch: Schema.Struct(columnPatch),
  }),
  reorderColumn: Schema.Struct({
    ...write,
    columnId: BoardColumnId,
    beforeColumnId: Schema.optionalKey(BoardColumnId),
  }),
  deleteColumn: Schema.Struct({
    ...write,
    columnId: BoardColumnId,
    moveToColumnId: Schema.optionalKey(BoardColumnId),
  }),
  createTask: Schema.Struct({
    ...write,
    ...position,
    ...BoardTaskDraft.fields,
    parentTaskId: Schema.optionalKey(BoardTaskId),
  }),
  updateTask: Schema.Struct({ ...task, patch: BoardTaskPatch }),
  moveTask: Schema.Struct({ ...task, ...position }),
  deleteTask: Schema.Struct(task),
  bulkTasks: Schema.Struct({
    ...write,
    taskIds: Schema.NonEmptyArray(BoardTaskId),
    action: Schema.Union([
      Schema.Struct({ kind: Schema.Literal("update"), patch: BoardTaskPatch }),
      Schema.Struct({ kind: Schema.Literal("move"), ...position }),
      Schema.Struct({ kind: Schema.Literal("delete") }),
    ]),
  }),
  copyTask: Schema.Struct(destination),
  transferTask: Schema.Struct(destination),
  addDependency: dependency,
  removeDependency: dependency,
  readiness: Schema.Struct({ boardId: BoardId }),
  saveTemplate: Schema.Struct({
    ...write,
    id: Schema.optionalKey(BoardTemplateId),
    name: Name,
    task: BoardTaskDraft,
  }),
  deleteTemplate: Schema.Struct({ ...write, id: BoardTemplateId }),
  saveFilter: Schema.Struct({
    ...write,
    id: Schema.optionalKey(BoardFilterId),
    name: Name,
    prefs: BoardViewPrefs,
  }),
  deleteFilter: Schema.Struct({ ...write, id: BoardFilterId }),
  saveField: Schema.Struct({
    ...write,
    id: Schema.optionalKey(BoardFieldId),
    ...Struct.pick(BoardCustomField.fields, ["name", "type", "options"]),
  }),
  deleteField: Schema.Struct({ ...write, id: BoardFieldId }),
  activity: Schema.Struct({ boardId: BoardId, taskId: Schema.optionalKey(BoardTaskId) }),
  comment: Schema.Struct({ ...task, text: TrimmedNonEmptyString }),
  undo: Schema.Struct({ boardId: BoardId }),
  subscribe: empty,
} as const;
export type BoardInput<K extends keyof typeof BoardInputs> = (typeof BoardInputs)[K]["Type"];
export const BoardMutationResult = Schema.Struct({
  board: Board,
  taskIds: Schema.Array(BoardTaskId),
  destination: Schema.optionalKey(Board),
});
export type BoardMutationResult = typeof BoardMutationResult.Type;
export const BoardReadiness = Schema.Struct({
  taskId: BoardTaskId,
  ready: Schema.Boolean,
  unresolved: Schema.Array(BoardTaskId),
});
export const BoardChange = Schema.Struct({ kind: Schema.Literal("refresh") });
export type BoardChange = typeof BoardChange.Type;
export const BoardResults = {
  list: Schema.Array(Board),
  get: BoardDetail,
  create: BoardMutationResult,
  update: BoardMutationResult,
  duplicate: BoardMutationResult,
  archive: BoardMutationResult,
  delete: Schema.Struct({ boardId: BoardId }),
  createColumn: BoardMutationResult,
  updateColumn: BoardMutationResult,
  reorderColumn: BoardMutationResult,
  deleteColumn: BoardMutationResult,
  createTask: BoardMutationResult,
  updateTask: BoardMutationResult,
  moveTask: BoardMutationResult,
  deleteTask: BoardMutationResult,
  bulkTasks: BoardMutationResult,
  copyTask: BoardMutationResult,
  transferTask: BoardMutationResult,
  addDependency: BoardMutationResult,
  removeDependency: BoardMutationResult,
  readiness: Schema.Array(BoardReadiness),
  saveTemplate: BoardMutationResult,
  deleteTemplate: BoardMutationResult,
  saveFilter: BoardMutationResult,
  deleteFilter: BoardMutationResult,
  saveField: BoardMutationResult,
  deleteField: BoardMutationResult,
  activity: Schema.Array(BoardActivity),
  comment: BoardMutationResult,
  undo: BoardMutationResult,
  subscribe: BoardChange,
} as const;
export type BoardResult<K extends keyof typeof BoardResults> = (typeof BoardResults)[K]["Type"];

export class BoardVersionConflict extends Schema.TaggedError<BoardVersionConflict>()(
  "BoardVersionConflict",
  {
    boardId: BoardId,
    expected: PositiveInt,
    actual: Schema.NullOr(PositiveInt),
  },
) {
  override get message() {
    return "Board changed. Refresh before editing.";
  }
}
export class BoardError extends Schema.TaggedError<BoardError>()("BoardError", {
  reason: Schema.Literals([
    "not-found",
    "invalid-position",
    "invalid-field",
    "invalid-project",
    "column-not-empty",
    "last-column",
    "cycle",
    "invalid-dependency",
    "invalid-parent",
    "no-undo",
    "read-only",
    "run-not-allowed",
    "storage",
  ]),
}) {
  override get message() {
    return `Board operation failed (${this.reason}).`;
  }
}
export const BoardFailure = Schema.Union([BoardError, BoardVersionConflict]);
export type BoardFailure = typeof BoardFailure.Type;

export const GithubProjectOwnerSummary = Schema.Struct({
  kind: Schema.Literals(["user", "organization"]),
  login: Schema.String,
});
export type GithubProjectOwnerSummary = typeof GithubProjectOwnerSummary.Type;

export const GithubProjectDiscoveryItem = Schema.Struct({
  id: Schema.String,
  number: Schema.Number,
  title: Schema.String,
  url: Schema.String,
  closed: Schema.Boolean,
  shortDescription: Schema.NullOr(Schema.String),
  owner: GithubProjectOwnerSummary,
});
export type GithubProjectDiscoveryItem = typeof GithubProjectDiscoveryItem.Type;

export const GithubOrganizationDiscoveryItem = Schema.Struct({
  id: Schema.String,
  login: Schema.String,
  name: Schema.NullOr(Schema.String),
  avatarUrl: Schema.NullOr(Schema.String),
});
export type GithubOrganizationDiscoveryItem = typeof GithubOrganizationDiscoveryItem.Type;

export const GithubProjectsDiscoverInput = Schema.Struct({
  host: Schema.optionalKey(TrimmedNonEmptyString),
  ownerLogin: Schema.optionalKey(TrimmedNonEmptyString),
  includeOrganizations: Schema.optionalKey(Schema.Boolean),
});
export type GithubProjectsDiscoverInput = typeof GithubProjectsDiscoverInput.Type;

export const GithubProjectsDiscoverResult = Schema.Struct({
  projects: Schema.Array(GithubProjectDiscoveryItem),
  organizations: Schema.Array(GithubOrganizationDiscoveryItem),
});
export type GithubProjectsDiscoverResult = typeof GithubProjectsDiscoverResult.Type;

/**
 * Asks GitHub for the Projects scopes through the server's own GitHub sign-in. `start` begins
 * the device-code grant and returns the code; `status` reports whether the user approved it.
 */
export const GithubProjectsAuthorizeInput = Schema.Struct({
  action: Schema.Literals(["start", "status"]),
  host: Schema.optionalKey(TrimmedNonEmptyString),
});
export type GithubProjectsAuthorizeInput = typeof GithubProjectsAuthorizeInput.Type;

export const GithubProjectsAuthorizeResult = Schema.Struct({
  state: Schema.Literals(["idle", "pending", "authorized", "failed"]),
  userCode: Schema.NullOr(Schema.String),
  verificationUri: Schema.NullOr(Schema.String),
  message: Schema.NullOr(Schema.String),
});
export type GithubProjectsAuthorizeResult = typeof GithubProjectsAuthorizeResult.Type;

export const GithubProjectsPreviewInput = Schema.Struct({
  host: Schema.optionalKey(TrimmedNonEmptyString),
  projectId: Schema.optionalKey(TrimmedNonEmptyString),
  ownerLogin: Schema.optionalKey(TrimmedNonEmptyString),
  projectNumber: Schema.optionalKey(PositiveInt),
  includeItems: Schema.optionalKey(Schema.Boolean),
  maxItems: Schema.optionalKey(PositiveInt),
});
export type GithubProjectsPreviewInput = typeof GithubProjectsPreviewInput.Type;

export const GithubProjectFieldOptionPreview = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  color: Schema.String,
  description: Schema.NullOr(Schema.String),
});

export const GithubProjectFieldPreview = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  kind: Schema.String,
  options: Schema.optionalKey(Schema.Array(GithubProjectFieldOptionPreview)),
});

export const GithubProjectViewPreview = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  number: Schema.Number,
  layout: Schema.Literals(["board", "table", "roadmap", "unknown"]),
});

export const GithubProjectSuggestedColumn = Schema.Struct({
  optionId: Schema.NullOr(Schema.String),
  name: Schema.String,
  color: Schema.NullOr(Schema.String),
  role: BoardColumnRole,
});

export const GithubProjectItemPreview = Schema.Struct({
  id: Schema.String,
  title: Schema.String,
  type: Schema.Literals(["issue", "pull_request", "draft_issue", "redacted"]),
  url: Schema.NullOr(Schema.String),
  state: Schema.NullOr(Schema.String),
  number: Schema.NullOr(Schema.Number),
  repositoryNameWithOwner: Schema.NullOr(Schema.String),
  statusOptionId: Schema.NullOr(Schema.String),
  statusName: Schema.NullOr(Schema.String),
  assignees: Schema.Array(Schema.String),
  labels: Schema.Array(Schema.String),
});

export const GithubProjectsPreviewResult = Schema.Struct({
  project: GithubProjectDiscoveryItem,
  fields: Schema.Array(GithubProjectFieldPreview),
  views: Schema.Array(GithubProjectViewPreview),
  suggestedStatusFieldId: Schema.NullOr(Schema.String),
  suggestedColumns: Schema.Array(GithubProjectSuggestedColumn),
  items: Schema.Array(GithubProjectItemPreview),
  totalItemCount: NonNegativeInt,
});
export type GithubProjectsPreviewResult = typeof GithubProjectsPreviewResult.Type;

export const GithubProjectsImportInput = Schema.Struct({
  host: Schema.optionalKey(TrimmedNonEmptyString),
  projectId: Schema.optionalKey(TrimmedNonEmptyString),
  ownerLogin: Schema.optionalKey(TrimmedNonEmptyString),
  projectNumber: Schema.optionalKey(PositiveInt),
  boardName: Schema.optionalKey(Name),
  scope: Schema.optionalKey(BoardScope),
  projectIdRef: Schema.optionalKey(ProjectId),
  source: Schema.optionalKey(Schema.Literals(["github-import", "github-readonly", "github-sync"])),
  statusFieldId: Schema.optionalKey(TrimmedNonEmptyString),
  includeArchivedItems: Schema.optionalKey(Schema.Boolean),
});
export type GithubProjectsImportInput = typeof GithubProjectsImportInput.Type;

export const GithubProjectsImportResult = Schema.Struct({
  board: Board,
  importedTaskCount: NonNegativeInt,
  skippedItemCount: NonNegativeInt,
  columnCount: NonNegativeInt,
});
export type GithubProjectsImportResult = typeof GithubProjectsImportResult.Type;

export class GithubProjectsRpcError extends Schema.TaggedError<GithubProjectsRpcError>()(
  "GithubProjectsRpcError",
  {
    code: Schema.Literals([
      "unauthenticated",
      "forbidden",
      "insufficient-scope",
      "already-linked",
      "not-found",
      "rate-limited",
      "validation",
      "transport",
      "board-error",
    ]),
    message: Schema.String,
    existingBoardId: Schema.optionalKey(BoardId),
    existingBoardName: Schema.optionalKey(Schema.String),
  },
) {}
