import {
  type BoardColumnId,
  BoardFieldId,
  type BoardGithubFieldMapping,
  type BoardGithubLink,
  type BoardSyncState,
  type BoardSyncUnsupportedField,
  type BoardTask,
  type BoardTaskId,
} from "@t3tools/contracts";
import type {
  GithubProjectField,
  GithubProjectFieldValueUpdate,
  GithubProjectItem,
  GithubProjectStructure,
} from "@t3tools/source-control-github/projects";

import type { SyncItemSnapshot } from "./BoardSyncRepository.ts";
import { statusOf, toBoardName } from "./githubImportBoard.ts";

export type BoardSyncConflictEntry = BoardSyncState["conflicts"][number];
export type SyncCustomFieldValue = string | number | null;

export const CUSTOM_FIELD_PREFIX = "customField:";

export function customFieldConflictKey(fieldId: BoardFieldId): string {
  return `${CUSTOM_FIELD_PREFIX}${fieldId}`;
}

export function parseCustomFieldConflictKey(field: string): BoardFieldId | null {
  if (!field.startsWith(CUSTOM_FIELD_PREFIX)) return null;
  const raw = field.slice(CUSTOM_FIELD_PREFIX.length);
  return raw.length > 0 ? BoardFieldId.make(raw) : null;
}

export function snapshotFromTask(
  task: BoardTask,
  link: BoardGithubLink,
  options?: {
    readonly baseStatusOptionId?: string | null;
    readonly fallbackColumnId?: BoardColumnId;
  },
): SyncItemSnapshot {
  const customFields: Record<BoardFieldId, SyncCustomFieldValue> = {};
  for (const fieldId of Object.keys(link.fieldMap ?? {}) as Array<BoardFieldId>) {
    const value = task.customFields[fieldId];
    customFields[fieldId] = value === undefined ? null : value;
  }
  // A task in a local-only column (not in columnOptionMap) keeps its last synced
  // GitHub status so local columns never clear Status remotely. An item imported
  // with no GitHub status sits in the board's fallback column; treat it as still
  // unset until the user moves it to another mapped column.
  const hasColumnMapping =
    link.columnOptionMap !== undefined && Object.hasOwn(link.columnOptionMap, task.columnId);
  let statusOptionId: string | null;
  if (!hasColumnMapping) {
    statusOptionId = options?.baseStatusOptionId ?? null;
  } else if (
    options?.baseStatusOptionId === null &&
    options.fallbackColumnId !== undefined &&
    task.columnId === options.fallbackColumnId
  ) {
    statusOptionId = null;
  } else {
    statusOptionId = link.columnOptionMap![task.columnId] ?? null;
  }
  return {
    title: task.title,
    descriptionMd: task.descriptionMd,
    statusOptionId,
    customFields,
  };
}

export function extractRemoteCustomFieldValue(
  item: GithubProjectItem,
  mapping: BoardGithubFieldMapping,
): SyncCustomFieldValue {
  const raw = item.fieldValues[mapping.githubFieldId];
  if (raw === undefined) return null;
  switch (mapping.kind) {
    case "text":
      return raw.kind === "text" ? (raw.text ?? null) : null;
    case "number":
      return raw.kind === "number" ? (raw.number ?? null) : null;
    case "date":
      return raw.kind === "date" ? (raw.date ?? null) : null;
    case "single_select":
      return raw.kind === "single_select" && raw.name !== null ? toBoardName(raw.name) : null;
    case "iteration":
      return raw.kind === "iteration" ? toBoardName(raw.title) : null;
  }
}

export function snapshotFromRemoteItem(
  item: GithubProjectItem,
  link: BoardGithubLink,
): SyncItemSnapshot {
  const customFields: Record<BoardFieldId, SyncCustomFieldValue> = {};
  for (const [fieldId, mapping] of Object.entries(link.fieldMap ?? {}) as Array<
    [BoardFieldId, BoardGithubFieldMapping]
  >) {
    customFields[fieldId] = extractRemoteCustomFieldValue(item, mapping);
  }
  const linkedContent =
    item.content.type === "issue" || item.content.type === "pull_request" ? item.content : null;
  const labels = linkedContent
    ? linkedContent.labels.map((label) => toBoardName(label.name))
    : undefined;
  const assigneeLogin =
    item.content.type === "redacted" ? null : (item.content.assignees[0]?.login ?? null);
  const repo = linkedContent ? (linkedContent.repository?.nameWithOwner ?? null) : undefined;
  return {
    title: item.content.type === "redacted" ? "Redacted item" : toBoardName(item.content.title),
    descriptionMd: item.content.type === "redacted" ? "" : item.content.body,
    statusOptionId: statusOf(item, link.statusFieldId ?? null).optionId,
    customFields,
    ...(labels !== undefined ? { labels } : {}),
    assigneeLogin,
    ...(repo !== undefined ? { repo } : {}),
  };
}

export interface ThreeWayItemMerge {
  readonly pullTitle?: string;
  readonly pullDescriptionMd?: string;
  readonly pullStatusOptionId?: string | null;
  readonly pullCustomFields: Record<BoardFieldId, SyncCustomFieldValue>;
  readonly pushTitle?: string;
  readonly pushDescriptionMd?: string;
  readonly pushStatusOptionId?: string | null;
  readonly pushCustomFields: Record<BoardFieldId, SyncCustomFieldValue>;
  readonly conflicts: Array<BoardSyncConflictEntry>;
  readonly nextBaseAfterLocalAndConverged: SyncItemSnapshot;
  readonly hasConvergedChanges: boolean;
}

function sameValue(a: unknown, b: unknown): boolean {
  return Object.is(a, b);
}

/**
 * Three-way field merge between the last synced base snapshot, current local task,
 * and current remote GitHub item. Only fields modified on both sides with different
 * values produce conflicts; disjoint changes on the same item merge cleanly.
 */
export function threeWayMergeItem(input: {
  readonly taskId: BoardTaskId;
  readonly base: SyncItemSnapshot;
  readonly local: SyncItemSnapshot;
  readonly remote: SyncItemSnapshot;
  readonly remoteUpdatedAt: string;
}): ThreeWayItemMerge {
  const { taskId, base, local, remote, remoteUpdatedAt } = input;
  let pullTitle: string | undefined;
  let pullDescriptionMd: string | undefined;
  let pullStatusOptionId: string | null | undefined;
  const pullCustomFields: Record<BoardFieldId, SyncCustomFieldValue> = {};
  let pushTitle: string | undefined;
  let pushDescriptionMd: string | undefined;
  let pushStatusOptionId: string | null | undefined;
  const pushCustomFields: Record<BoardFieldId, SyncCustomFieldValue> = {};
  const conflicts: Array<BoardSyncConflictEntry> = [];
  let hasConvergedChanges = false;

  const unreconciled = new Set<string>(base.unreconciledFields ?? []);
  const nextUnreconciled = new Set<string>();
  const nextBase: {
    title: string;
    descriptionMd: string;
    statusOptionId: string | null;
    customFields: Record<BoardFieldId, SyncCustomFieldValue>;
    labels?: ReadonlyArray<string>;
    assigneeLogin?: string | null;
    repo?: string | null;
    unreconciledFields?: ReadonlyArray<string>;
  } = {
    title: base.title,
    descriptionMd: base.descriptionMd,
    statusOptionId: base.statusOptionId,
    customFields: { ...base.customFields },
    ...(base.labels !== undefined ? { labels: base.labels } : {}),
    ...(base.assigneeLogin !== undefined ? { assigneeLogin: base.assigneeLogin } : {}),
    ...(base.repo !== undefined ? { repo: base.repo } : {}),
  };

  const localTitleChanged = unreconciled.has("title") || !sameValue(local.title, base.title);
  const remoteTitleChanged = unreconciled.has("title") || !sameValue(remote.title, base.title);
  if (localTitleChanged && remoteTitleChanged) {
    if (sameValue(local.title, remote.title)) {
      nextBase.title = remote.title;
      hasConvergedChanges = true;
    } else {
      if (unreconciled.has("title")) nextUnreconciled.add("title");
      conflicts.push({
        taskId,
        field: "title",
        local: local.title,
        remote: remote.title,
        remoteUpdatedAt,
      });
    }
  } else if (remoteTitleChanged) {
    pullTitle = remote.title;
    nextBase.title = remote.title;
  } else if (localTitleChanged) {
    pushTitle = local.title;
  }

  const localBodyChanged =
    unreconciled.has("descriptionMd") || !sameValue(local.descriptionMd, base.descriptionMd);
  const remoteBodyChanged =
    unreconciled.has("descriptionMd") || !sameValue(remote.descriptionMd, base.descriptionMd);
  if (localBodyChanged && remoteBodyChanged) {
    if (sameValue(local.descriptionMd, remote.descriptionMd)) {
      nextBase.descriptionMd = remote.descriptionMd;
      hasConvergedChanges = true;
    } else {
      if (unreconciled.has("descriptionMd")) nextUnreconciled.add("descriptionMd");
      conflicts.push({
        taskId,
        field: "descriptionMd",
        local: local.descriptionMd,
        remote: remote.descriptionMd,
        remoteUpdatedAt,
      });
    }
  } else if (remoteBodyChanged) {
    pullDescriptionMd = remote.descriptionMd;
    nextBase.descriptionMd = remote.descriptionMd;
  } else if (localBodyChanged) {
    pushDescriptionMd = local.descriptionMd;
  }

  const localStatusChanged =
    unreconciled.has("status") || !sameValue(local.statusOptionId, base.statusOptionId);
  const remoteStatusChanged =
    unreconciled.has("status") || !sameValue(remote.statusOptionId, base.statusOptionId);
  if (localStatusChanged && remoteStatusChanged) {
    if (sameValue(local.statusOptionId, remote.statusOptionId)) {
      nextBase.statusOptionId = remote.statusOptionId;
      hasConvergedChanges = true;
    } else {
      if (unreconciled.has("status")) nextUnreconciled.add("status");
      conflicts.push({
        taskId,
        field: "status",
        local: local.statusOptionId,
        remote: remote.statusOptionId,
        remoteUpdatedAt,
      });
    }
  } else if (remoteStatusChanged) {
    pullStatusOptionId = remote.statusOptionId;
    nextBase.statusOptionId = remote.statusOptionId;
  } else if (localStatusChanged) {
    pushStatusOptionId = local.statusOptionId;
  }

  const fieldIds = new Set<BoardFieldId>([
    ...(Object.keys(base.customFields) as Array<BoardFieldId>),
    ...(Object.keys(local.customFields) as Array<BoardFieldId>),
    ...(Object.keys(remote.customFields) as Array<BoardFieldId>),
  ]);
  for (const fieldId of fieldIds) {
    const fieldKey = customFieldConflictKey(fieldId);
    const baseVal = base.customFields[fieldId] ?? null;
    const localVal = local.customFields[fieldId] ?? null;
    const remoteVal = remote.customFields[fieldId] ?? null;
    const localChanged = unreconciled.has(fieldKey) || !sameValue(localVal, baseVal);
    const remoteChanged = unreconciled.has(fieldKey) || !sameValue(remoteVal, baseVal);
    if (localChanged && remoteChanged) {
      if (sameValue(localVal, remoteVal)) {
        nextBase.customFields[fieldId] = remoteVal;
        hasConvergedChanges = true;
      } else {
        if (unreconciled.has(fieldKey)) nextUnreconciled.add(fieldKey);
        conflicts.push({
          taskId,
          field: fieldKey,
          local: localVal,
          remote: remoteVal,
          remoteUpdatedAt,
        });
      }
    } else if (remoteChanged) {
      pullCustomFields[fieldId] = remoteVal;
      nextBase.customFields[fieldId] = remoteVal;
    } else if (localChanged) {
      pushCustomFields[fieldId] = localVal;
    }
  }

  if (nextUnreconciled.size > 0) {
    nextBase.unreconciledFields = Array.from(nextUnreconciled);
  }

  return {
    ...(pullTitle === undefined ? {} : { pullTitle }),
    ...(pullDescriptionMd === undefined ? {} : { pullDescriptionMd }),
    ...(pullStatusOptionId === undefined ? {} : { pullStatusOptionId }),
    pullCustomFields,
    ...(pushTitle === undefined ? {} : { pushTitle }),
    ...(pushDescriptionMd === undefined ? {} : { pushDescriptionMd }),
    ...(pushStatusOptionId === undefined ? {} : { pushStatusOptionId }),
    pushCustomFields,
    conflicts,
    nextBaseAfterLocalAndConverged: nextBase,
    hasConvergedChanges,
  };
}

export type FieldPushPlan =
  | { readonly action: "clear" }
  | { readonly action: "update"; readonly value: GithubProjectFieldValueUpdate }
  | { readonly action: "unsupported"; readonly reason: string };

export function planCustomFieldPush(
  mapping: BoardGithubFieldMapping,
  value: SyncCustomFieldValue,
): FieldPushPlan {
  if (value === null) return { action: "clear" };
  switch (mapping.kind) {
    case "text":
      return { action: "update", value: { kind: "text", text: String(value) } };
    case "number":
      return typeof value === "number" && Number.isFinite(value)
        ? { action: "update", value: { kind: "number", number: value } }
        : { action: "unsupported", reason: "Number custom field requires a finite number." };
    case "date":
      return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value)
        ? { action: "update", value: { kind: "date", date: value } }
        : { action: "unsupported", reason: "Date custom field requires YYYY-MM-DD format." };
    case "single_select": {
      const optionId = mapping.optionIdsByName?.[String(value)];
      if (!optionId) {
        return {
          action: "unsupported",
          reason: `Single-select option "${String(value)}" does not exist on GitHub.`,
        };
      }
      return { action: "update", value: { kind: "single_select", optionId } };
    }
    case "iteration": {
      const iterationId = mapping.optionIdsByName?.[String(value)];
      if (!iterationId) {
        return {
          action: "unsupported",
          reason: `Iteration "${String(value)}" does not exist on GitHub.`,
        };
      }
      return { action: "update", value: { kind: "iteration", iterationId } };
    }
  }
}

function unsupportedReasonForField(field: GithubProjectField): string | null {
  switch (field.kind) {
    case "unsupported":
      return `Unsupported GitHub Projects V2 field type (${field.rawDataType}); not synced.`;
    case "milestone":
      return "Milestone fields are not mapped to board tasks and are not synced.";
    default:
      return null;
  }
}

export function collectUnsupportedFields(
  structure: GithubProjectStructure,
  items: ReadonlyArray<GithubProjectItem>,
): Array<BoardSyncUnsupportedField> {
  const seen = new Map<string, BoardSyncUnsupportedField>();
  for (const field of structure.fields) {
    const reason = unsupportedReasonForField(field);
    if (reason === null) continue;
    seen.set(field.id, {
      fieldId: field.id,
      fieldName: field.name,
      kind: field.kind === "unsupported" ? field.rawDataType : field.kind,
      reason,
    });
  }
  for (const item of items) {
    for (const value of Object.values(item.fieldValues)) {
      if (value.kind === "unsupported" && !seen.has(value.fieldId)) {
        seen.set(value.fieldId, {
          fieldId: value.fieldId,
          fieldName: value.fieldName,
          kind: value.rawDataType,
          reason: `Unsupported GitHub Projects V2 field value (${value.rawDataType}); not synced.`,
        });
      }
    }
  }
  return Array.from(seen.values());
}
