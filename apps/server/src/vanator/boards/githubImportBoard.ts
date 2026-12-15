import {
  BoardColumnId,
  BoardFieldId,
  BoardTaskId,
  BoardColumnRole,
  type BoardCustomField,
  type BoardDetail,
  type BoardGithubFieldMapping,
  type BoardGithubLink,
  type BoardInput,
  type BoardTask,
  type GithubProjectsImportInput,
} from "@t3tools/contracts";
import type {
  GithubProjectField,
  GithubProjectItem,
  GithubProjectSingleSelectField,
  GithubProjectStructure,
} from "@t3tools/source-control-github/projects";
import * as SecureRandom from "effect/crypto/SecureRandom";

import { createBoard } from "./BoardEditor.ts";
import { hashSyncSnapshot, type SyncItemRecord } from "./BoardSyncRepository.ts";
import {
  collectUnsupportedFields,
  extractRemoteCustomFieldValue,
  snapshotFromRemoteItem,
} from "./boardSyncMerge.ts";
import { orderBetween } from "./order.ts";

export function inferColumnRole(name: string): typeof BoardColumnRole.Type {
  const normalized = name.trim().toLowerCase();
  if (normalized === "backlog") return "backlog";
  if (normalized === "to do" || normalized === "todo") return "todo";
  if (normalized === "in progress" || normalized === "doing") return "in-progress";
  if (normalized === "in review" || normalized === "review") return "review";
  if (normalized === "blocked") return "blocked";
  if (normalized === "done" || normalized === "completed" || normalized === "closed") return "done";
  return "custom";
}

export function findStatusField(
  fields: ReadonlyArray<GithubProjectField>,
  preferredFieldId?: string,
): GithubProjectSingleSelectField | null {
  const singleSelects = fields.filter(
    (field): field is GithubProjectSingleSelectField => field.kind === "single_select",
  );
  return (
    singleSelects.find((field) => field.id === preferredFieldId) ??
    singleSelects.find((field) => field.isStatus) ??
    singleSelects[0] ??
    null
  );
}

/** The columns an import creates, in order. Preview shows exactly these. */
export function suggestedColumns(statusField: GithubProjectSingleSelectField | null) {
  if (!statusField?.options.length) {
    return [{ optionId: null, name: "To Do", color: null, role: "todo" as const }];
  }
  return statusField.options.map((option) => ({
    optionId: option.id,
    name: option.name,
    color: option.color,
    role: inferColumnRole(option.name),
  }));
}

export function statusOf(item: GithubProjectItem, statusFieldId: string | null) {
  const value = statusFieldId === null ? undefined : item.fieldValues[statusFieldId];
  return value?.kind === "single_select"
    ? { optionId: value.optionId, name: value.name }
    : { optionId: null, name: null };
}

export function titleOf(item: GithubProjectItem): string {
  return item.content.type === "redacted" ? "Redacted item" : item.content.title;
}

// GitHub's colour names, in the palette native boards use.
const COLORS: Record<string, string> = {
  GRAY: "#64748b",
  BLUE: "#3b82f6",
  GREEN: "#22c55e",
  YELLOW: "#eab308",
  ORANGE: "#f97316",
  RED: "#ef4444",
  PINK: "#ec4899",
  PURPLE: "#a855f7",
};

// Board names are trimmed, non-empty and at most 512 characters.
export const toBoardName = (value: string) => value.trim().slice(0, 512).trim() || "Untitled";

function buildCustomFields(
  boardId: BoardDetail["board"]["id"],
  fields: ReadonlyArray<GithubProjectField>,
  statusFieldId: string | null,
) {
  const customFields: Array<BoardCustomField> = [];
  const fieldMap: Record<BoardFieldId, BoardGithubFieldMapping> = {};

  for (const field of fields) {
    if (field.id === statusFieldId) continue;
    switch (field.kind) {
      case "text":
      case "number":
      case "date": {
        const id = BoardFieldId.make(SecureRandom.uuidV4Unsafe());
        customFields.push({
          id,
          boardId,
          name: toBoardName(field.name),
          type: field.kind,
          options: [],
        });
        fieldMap[id] = { githubFieldId: toBoardName(field.id), kind: field.kind };
        break;
      }
      case "single_select": {
        const id = BoardFieldId.make(SecureRandom.uuidV4Unsafe());
        const optionIdsByName: Record<string, string> = {};
        const options: Array<string> = [];
        for (const option of field.options) {
          const name = toBoardName(option.name);
          if (!(name in optionIdsByName)) {
            optionIdsByName[name] = option.id;
            options.push(name);
          }
        }
        customFields.push({ id, boardId, name: toBoardName(field.name), type: "select", options });
        fieldMap[id] = {
          githubFieldId: toBoardName(field.id),
          kind: "single_select",
          optionIdsByName,
        };
        break;
      }
      case "iteration": {
        const id = BoardFieldId.make(SecureRandom.uuidV4Unsafe());
        const optionIdsByName: Record<string, string> = {};
        const options: Array<string> = [];
        const entries = [
          ...field.configuration.iterations,
          ...field.configuration.completedIterations,
        ];
        for (const entry of entries) {
          const title = toBoardName(entry.title);
          if (!(title in optionIdsByName)) {
            optionIdsByName[title] = entry.id;
            options.push(title);
          }
        }
        customFields.push({
          id,
          boardId,
          name: toBoardName(field.name),
          type: "iteration",
          options,
        });
        fieldMap[id] = {
          githubFieldId: toBoardName(field.id),
          kind: "iteration",
          optionIdsByName,
        };
        break;
      }
      default:
        break;
    }
  }

  return { customFields, fieldMap };
}

export function buildTaskFromRemoteItem(input: {
  readonly board: BoardDetail["board"];
  readonly item: GithubProjectItem;
  readonly link: BoardGithubLink;
  readonly columnId: BoardColumnId;
  readonly order: string;
  readonly now: string;
}): BoardTask {
  const { board, item, link, columnId, order, now } = input;
  const content = item.content;
  const linked = content.type === "issue" || content.type === "pull_request" ? content : null;
  const customFields: Record<BoardFieldId, string | number | null> = {};
  for (const [fieldId, mapping] of Object.entries(link.fieldMap ?? {}) as Array<
    [BoardFieldId, BoardGithubFieldMapping]
  >) {
    const value = extractRemoteCustomFieldValue(item, mapping);
    if (value !== null) customFields[fieldId] = value;
  }

  return {
    id: BoardTaskId.make(SecureRandom.uuidV4Unsafe()),
    boardId: board.id,
    columnId,
    order,
    parentTaskId: null,
    blockedByTaskIds: [],
    title: content.type === "redacted" ? "Redacted item" : toBoardName(content.title),
    descriptionMd: content.type === "redacted" ? "" : content.body,
    priority: "none",
    labels: (linked?.labels ?? []).map((label) => toBoardName(label.name)),
    assigneeLogin: content.type === "redacted" ? null : (content.assignees[0]?.login ?? null),
    assignedAgent: null,
    projectId: board.projectId,
    repo: linked?.repository?.nameWithOwner ?? null,
    startDate: null,
    dueDate: null,
    estimateMinutes: null,
    checklist: [],
    references: linked ? [{ kind: "url", value: linked.url }] : [],
    customFields,
    links: {
      threadIds: [],
      commits: [],
      pullRequests: content.type === "pull_request" ? [content.url] : [],
      ...(content.type === "issue" ? { githubIssue: content.url } : {}),
    },
    executionState: "idle",
    githubItemId: item.id,
    ...(item.contentNodeId !== null ? { githubContentId: item.contentNodeId } : {}),
    githubNodeId: item.id,
    lastSyncedAt: now,
    remoteHash: item.contentHash,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

export function buildImportedBoard(input: {
  readonly request: GithubProjectsImportInput;
  readonly structure: GithubProjectStructure;
  readonly items: ReadonlyArray<GithubProjectItem>;
  readonly now: string;
  readonly host?: string;
}) {
  const { request, structure, items, now } = input;
  const host = (input.host ?? request.host ?? "github.com").trim().toLowerCase() || "github.com";
  const statusField = findStatusField(structure.fields, request.statusFieldId);
  const base = createBoard(
    {
      name: toBoardName(request.boardName ?? structure.project.title),
      scope: request.scope ?? "personal",
      ...(request.projectIdRef ? { projectId: request.projectIdRef } : {}),
    } as BoardInput<"create">,
    now,
  );
  const boardId = base.board.id;

  let columnOrder: string | null = null;
  const sources = suggestedColumns(statusField);
  const columns = sources.map((source) => {
    columnOrder = orderBetween(columnOrder, null);
    return {
      id: BoardColumnId.make(SecureRandom.uuidV4Unsafe()),
      boardId,
      name: toBoardName(source.name),
      role: source.role,
      color: COLORS[source.color ?? "GRAY"] ?? "#64748b",
      collapsed: false,
      wipLimit: null,
      order: columnOrder,
    };
  });
  const columnByOption = new Map(sources.map((source, i) => [source.optionId, columns[i]!.id]));
  const columnOptionMap: Record<BoardColumnId, string> = {};
  for (let i = 0; i < sources.length; i++) {
    const optionId = sources[i]?.optionId;
    if (optionId) columnOptionMap[columns[i]!.id] = optionId;
  }

  const { customFields, fieldMap } = buildCustomFields(
    boardId,
    structure.fields,
    statusField?.id ?? null,
  );

  const githubLink: BoardGithubLink = {
    accountId: toBoardName(host),
    owner: toBoardName(structure.project.owner.login || "github"),
    projectId: toBoardName(structure.project.id),
    number: structure.project.number,
    url: structure.project.url,
    host: toBoardName(host),
    statusFieldId: statusField ? toBoardName(statusField.id) : null,
    columnOptionMap,
    fieldMap,
    includeArchivedItems: request.includeArchivedItems ?? false,
  };

  const running = columns.find((column) => column.role === "in-progress");
  const review = columns.find((column) => column.role === "review");
  const boardWithLink: BoardDetail["board"] = {
    ...base.board,
    columns,
    executionMapping: {
      ...(running ? { running: running.id } : {}),
      ...(review ? { "awaiting-review": review.id } : {}),
    },
    source: request.source ?? "github-import",
    githubLink,
  };

  const lastOrder = new Map<string, string>();
  const tasks: Array<BoardTask> = [];
  const syncItems: Array<SyncItemRecord> = [];
  let skippedItemCount = 0;
  for (const item of items) {
    const content = item.content;
    if (content.type === "redacted" || (item.isArchived && !request.includeArchivedItems)) {
      skippedItemCount += 1;
      continue;
    }
    const columnId =
      columnByOption.get(statusOf(item, statusField?.id ?? null).optionId) ?? columns[0]!.id;
    const order = orderBetween(lastOrder.get(columnId) ?? null, null);
    lastOrder.set(columnId, order);
    const task = buildTaskFromRemoteItem({
      board: boardWithLink,
      item,
      link: githubLink,
      columnId,
      order,
      now,
    });
    tasks.push(task);

    const snapshot = snapshotFromRemoteItem(item, githubLink);
    syncItems.push({
      boardId,
      taskId: task.id,
      githubItemId: item.id,
      githubContentId: item.contentNodeId,
      contentType: item.contentType,
      issueState:
        content.type === "issue" || content.type === "pull_request" ? content.state : null,
      baseSnapshot: snapshot,
      baseHash: hashSyncSnapshot(snapshot),
      remoteUpdatedAt: item.updatedAt,
      lastSyncedAt: now,
      deletedLocally: false,
    });
  }

  const detail: BoardDetail = {
    ...base,
    board: boardWithLink,
    tasks,
    customFields,
  };
  const unsupportedFields = collectUnsupportedFields(structure, items);
  return { detail, skippedItemCount, syncItems, unsupportedFields };
}
