import {
  BoardColumnId,
  BoardTaskId,
  BoardColumnRole,
  type BoardDetail,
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
const toName = (value: string) => value.trim().slice(0, 512).trim() || "Untitled";

export function buildImportedBoard(input: {
  readonly request: GithubProjectsImportInput;
  readonly structure: GithubProjectStructure;
  readonly items: ReadonlyArray<GithubProjectItem>;
  readonly now: string;
}) {
  const { request, structure, items, now } = input;
  const statusField = findStatusField(structure.fields, request.statusFieldId);
  const base = createBoard(
    {
      name: toName(request.boardName ?? structure.project.title),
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
      name: toName(source.name),
      role: source.role,
      color: COLORS[source.color ?? "GRAY"] ?? "#64748b",
      collapsed: false,
      wipLimit: null,
      order: columnOrder,
    };
  });
  const columnByOption = new Map(sources.map((source, i) => [source.optionId, columns[i]!.id]));
  const running = columns.find((column) => column.role === "in-progress");
  const review = columns.find((column) => column.role === "review");

  const lastOrder = new Map<string, string>();
  const tasks: Array<BoardTask> = [];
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
    const linked = content.type === "draft_issue" ? null : content;
    tasks.push({
      id: BoardTaskId.make(SecureRandom.uuidV4Unsafe()),
      boardId,
      columnId,
      order,
      parentTaskId: null,
      blockedByTaskIds: [],
      title: toName(content.title),
      descriptionMd: content.body,
      priority: "none",
      labels: (linked?.labels ?? []).map((label) => toName(label.name)),
      assigneeLogin: content.assignees[0]?.login ?? null,
      assignedAgent: null,
      projectId: base.board.projectId,
      repo: linked?.repository?.nameWithOwner ?? null,
      startDate: null,
      dueDate: null,
      estimateMinutes: null,
      checklist: [],
      references: linked ? [{ kind: "url", value: linked.url }] : [],
      customFields: {},
      links: {
        threadIds: [],
        commits: [],
        pullRequests: content.type === "pull_request" ? [content.url] : [],
        ...(content.type === "issue" ? { githubIssue: content.url } : {}),
      },
      executionState: "idle",
      githubItemId: item.id,
      githubContentId: content.nodeId,
      lastSyncedAt: now,
      createdAt: now,
      updatedAt: now,
      version: 1,
    });
  }

  const detail: BoardDetail = {
    ...base,
    board: {
      ...base.board,
      columns,
      executionMapping: {
        ...(running ? { running: running.id } : {}),
        ...(review ? { "awaiting-review": review.id } : {}),
      },
      source: request.source ?? "github-import",
    },
    tasks,
  };
  return { detail, skippedItemCount };
}
