import {
  BOARD_AUTO_SYNC_DEFAULT_INTERVAL_MS,
  BoardActivityId,
  BoardColumnId,
  BoardError,
  BoardFieldId,
  BoardVersionConflict,
  GithubProjectsSyncRpcError,
  SourceControlProviderKind,
  type Board,
  type BoardActivity,
  type BoardColumn,
  type BoardCustomField,
  type BoardDetail,
  type BoardGithubFieldMapping,
  type BoardGithubLink,
  type BoardId,
  type BoardSyncErrorCode,
  type BoardSyncItemFailure,
  type BoardSyncMode,
  type BoardSyncState,
  type BoardSyncUnsupportedField,
  type BoardTask,
  type GithubProjectsResolveConflictInput,
  type GithubProjectsResolveConflictResult,
  type GithubProjectsSetSyncModeInput,
  type GithubProjectsSetSyncModeResult,
  type GithubProjectsStatusInput,
  type GithubProjectsStatusResult,
  type GithubProjectsSyncInput,
  type GithubProjectsSyncResult,
} from "@t3tools/contracts";
import {
  GitHubProjectsClient,
  GithubProjectsTransportError,
  computeProjectItemHash,
  isGithubProjectsAuthError,
  isGithubProjectsGraphQlError,
  isGithubProjectsNotFoundError,
  isGithubProjectsRateLimitError,
  isGithubProjectsTransportError,
  isGithubProjectsValidationError,
  sanitizeErrorCause,
  toProjectsTransport,
  type GithubProjectField,
  type GithubProjectItem,
  type GithubProjectStructure,
  type GithubProjectsError,
} from "@t3tools/source-control-github/projects";
import * as Clock from "effect/Clock";
import * as Context from "effect/Context";
import * as DateTime from "effect/DateTime";
import * as Duration from "effect/Duration";
import * as Effect from "effect/Effect";
import * as Fiber from "effect/Fiber";
import * as Layer from "effect/Layer";
import * as Schema from "effect/Schema";
import * as Scope from "effect/Scope";
import * as Semaphore from "effect/Semaphore";
import * as Struct from "effect/Struct";
import * as SecureRandom from "effect/crypto/SecureRandom";

import * as SourceControlBuiltInDrivers from "../../sourceControl/builtInDrivers.ts";
import { validate } from "./BoardEditor.ts";
import * as BoardRepository from "./BoardRepository.ts";
import * as BoardService from "./BoardService.ts";
import * as BoardSyncRepository from "./BoardSyncRepository.ts";
import {
  collectUnsupportedFields,
  customFieldConflictKey,
  parseCustomFieldConflictKey,
  planCustomFieldPush,
  snapshotFromRemoteItem,
  snapshotFromTask,
  threeWayMergeItem,
  type BoardSyncConflictEntry,
  type SyncCustomFieldValue,
} from "./boardSyncMerge.ts";
import {
  buildTaskFromRemoteItem,
  findStatusField,
  inferColumnRole,
  statusOf,
  toBoardName,
} from "./githubImportBoard.ts";
import { orderBetween } from "./order.ts";

const MAX_TRANSIENT_RETRIES = 2;
const MAX_VERSION_CONFLICT_RETRIES = 5;
const INITIAL_RETRY_DELAY_MS = 250;
const BASE_COOLDOWN_MS = 30_000;
const MAX_COOLDOWN_MS = 15 * 60_000;
const SYNC_ACTOR = "github-sync";
const CREATE_DRAFT_QUEUE_KIND = "create-draft";
const GRAPHQL_MUTATION_RE = /(?:^|\n)\s*mutation\b/;

const GITHUB_COLUMN_COLORS: Record<string, string> = {
  GRAY: "#64748b",
  BLUE: "#3b82f6",
  GREEN: "#22c55e",
  YELLOW: "#eab308",
  ORANGE: "#f97316",
  RED: "#ef4444",
  PINK: "#ec4899",
  PURPLE: "#a855f7",
};

const isBoardError = Schema.is(BoardError);
const isSyncRpcError = Schema.is(GithubProjectsSyncRpcError);
const isVersionConflict = Schema.is(BoardVersionConflict);

export class GithubProjectsSyncService extends Context.Service<
  GithubProjectsSyncService,
  {
    readonly sync: (
      input: GithubProjectsSyncInput,
    ) => Effect.Effect<GithubProjectsSyncResult, GithubProjectsSyncRpcError>;
    readonly status: (
      input: GithubProjectsStatusInput,
    ) => Effect.Effect<GithubProjectsStatusResult, GithubProjectsSyncRpcError>;
    readonly resolveConflict: (
      input: GithubProjectsResolveConflictInput,
    ) => Effect.Effect<GithubProjectsResolveConflictResult, GithubProjectsSyncRpcError>;
    readonly setSyncMode: (
      input: GithubProjectsSetSyncModeInput,
    ) => Effect.Effect<GithubProjectsSetSyncModeResult, GithubProjectsSyncRpcError>;
  }
>()("t3/vanator/boards/GithubProjectsSyncService") {}

interface ClassifiedSyncError {
  readonly rpcCode: GithubProjectsSyncRpcError["code"];
  readonly syncErrorCode: BoardSyncErrorCode;
  readonly syncStatus: BoardSyncState["status"];
  readonly message: string;
  readonly retryAt: string | null;
  readonly abortBatch: boolean;
}

function formatIsoMs(ms: number): string {
  return DateTime.formatIso(DateTime.makeUnsafe(ms));
}

function backoffCooldownIso(nowMs: number, consecutiveFailures: number): string {
  const backoffMs = Math.min(
    MAX_COOLDOWN_MS,
    BASE_COOLDOWN_MS * 2 ** Math.min(consecutiveFailures, 5),
  );
  return formatIsoMs(nowMs + backoffMs);
}

function toGithubProjectsError(error: unknown, host: string): GithubProjectsError {
  if (
    isGithubProjectsAuthError(error) ||
    isGithubProjectsRateLimitError(error) ||
    isGithubProjectsNotFoundError(error) ||
    isGithubProjectsValidationError(error) ||
    isGithubProjectsGraphQlError(error) ||
    isGithubProjectsTransportError(error)
  ) {
    return error;
  }
  return new GithubProjectsTransportError({
    host,
    operation: "sync",
    stage: "network",
    cause: sanitizeErrorCause(error),
  });
}

function isTransientGithubError(error: GithubProjectsError): boolean {
  if (!isGithubProjectsTransportError(error)) return false;
  if (error.stage === "network" || error.stage === "timeout") return true;
  return error.stage === "http-status" && (error.status ?? 0) >= 500;
}

function classifyGithubError(
  error: GithubProjectsError,
  nowMs: number,
  consecutiveFailures: number,
): ClassifiedSyncError {
  const fallbackMessage = error instanceof Error ? error.message : "GitHub Projects sync failed.";
  if (isGithubProjectsAuthError(error)) {
    if (error.reason === "insufficient-scope" || error.reason === "forbidden") {
      return {
        rpcCode: "missing-scope",
        syncErrorCode: "missing-scope",
        syncStatus: "error",
        message: error.message,
        retryAt: null,
        abortBatch: true,
      };
    }
    return {
      rpcCode: "unauthenticated",
      syncErrorCode: "auth-expired",
      syncStatus: "error",
      message: error.message,
      retryAt: null,
      abortBatch: true,
    };
  }
  if (isGithubProjectsRateLimitError(error)) {
    const parsedResetMs = error.resetAt !== undefined ? Date.parse(error.resetAt) : Number.NaN;
    const candidateMs =
      error.retryAtMs !== undefined && Number.isFinite(error.retryAtMs)
        ? error.retryAtMs
        : Number.isFinite(parsedResetMs)
          ? parsedResetMs
          : nowMs + 60_000;
    const retryAt = formatIsoMs(Math.max(candidateMs, nowMs + 1_000));
    return {
      rpcCode: "rate-limited",
      syncErrorCode: "rate-limited",
      syncStatus: "error",
      message: error.message,
      retryAt,
      abortBatch: true,
    };
  }
  if (isGithubProjectsNotFoundError(error)) {
    return {
      rpcCode: "not-found",
      syncErrorCode: "not-found",
      syncStatus: "error",
      message: error.message,
      retryAt: null,
      abortBatch: false,
    };
  }
  if (isGithubProjectsValidationError(error)) {
    return {
      rpcCode: "validation",
      syncErrorCode: "unknown",
      syncStatus: "error",
      message: error.message,
      retryAt: null,
      abortBatch: false,
    };
  }
  if (isGithubProjectsTransportError(error)) {
    const isOffline = error.stage === "network" || error.stage === "timeout";
    return {
      rpcCode: "transport",
      syncErrorCode: isOffline ? "offline" : "unknown",
      syncStatus: isOffline ? "offline" : "error",
      message: error.message,
      retryAt: backoffCooldownIso(nowMs, consecutiveFailures),
      abortBatch: isOffline,
    };
  }
  return {
    rpcCode: "transport",
    syncErrorCode: "unknown",
    syncStatus: "error",
    message: fallbackMessage,
    retryAt: null,
    abortBatch: false,
  };
}

function toRpcError(classified: ClassifiedSyncError): GithubProjectsSyncRpcError {
  return new GithubProjectsSyncRpcError({
    code: classified.rpcCode,
    message: classified.message,
    ...(classified.retryAt === null ? {} : { retryAt: classified.retryAt }),
  });
}

function mapRepoError(error: unknown, fallback: string): GithubProjectsSyncRpcError {
  if (isSyncRpcError(error)) return error;
  if (isBoardError(error) && error.reason === "not-found") {
    return new GithubProjectsSyncRpcError({
      code: "not-found",
      message: "Board not found.",
    });
  }
  return new GithubProjectsSyncRpcError({
    code: "storage",
    message: fallback,
  });
}

function modeForBoardSource(source: Board["source"]): BoardSyncMode {
  if (source === "github-sync") return "sync";
  if (source === "github-readonly") return "readonly";
  return "import";
}

function sourceForSyncMode(mode: BoardSyncMode): Board["source"] {
  if (mode === "sync") return "github-sync";
  if (mode === "readonly") return "github-readonly";
  return "github-import";
}

function cloneSnapshot(snapshot: BoardSyncRepository.SyncItemSnapshot): {
  title: string;
  descriptionMd: string;
  statusOptionId: string | null;
  customFields: Record<BoardFieldId, SyncCustomFieldValue>;
  labels?: ReadonlyArray<string>;
  assigneeLogin?: string | null;
  repo?: string | null;
  unreconciledFields?: ReadonlyArray<string>;
} {
  return {
    title: snapshot.title,
    descriptionMd: snapshot.descriptionMd,
    statusOptionId: snapshot.statusOptionId,
    customFields: { ...snapshot.customFields },
    ...(snapshot.labels !== undefined ? { labels: [...snapshot.labels] } : {}),
    ...(snapshot.assigneeLogin !== undefined ? { assigneeLogin: snapshot.assigneeLogin } : {}),
    ...(snapshot.repo !== undefined ? { repo: snapshot.repo } : {}),
    ...(snapshot.unreconciledFields !== undefined && snapshot.unreconciledFields.length > 0
      ? { unreconciledFields: [...snapshot.unreconciledFields] }
      : {}),
  };
}

function withRecomputedItemHash(item: GithubProjectItem): GithubProjectItem {
  return {
    ...item,
    contentHash: computeProjectItemHash({
      id: item.id,
      projectId: item.projectId,
      contentType: item.contentType,
      contentNodeId: item.contentNodeId,
      isArchived: item.isArchived,
      content: item.content,
      fieldValues: item.fieldValues,
    }),
  };
}

function buildFallbackBaseSnapshot(input: {
  readonly mode: BoardSyncMode;
  readonly local: BoardSyncRepository.SyncItemSnapshot;
  readonly remote: BoardSyncRepository.SyncItemSnapshot;
}): BoardSyncRepository.SyncItemSnapshot {
  if (input.mode !== "sync") {
    return input.local;
  }
  const unreconciledFields: Array<string> = [];
  if (!Object.is(input.local.title, input.remote.title)) unreconciledFields.push("title");
  if (!Object.is(input.local.descriptionMd, input.remote.descriptionMd)) {
    unreconciledFields.push("descriptionMd");
  }
  if (!Object.is(input.local.statusOptionId, input.remote.statusOptionId)) {
    unreconciledFields.push("status");
  }
  const fieldIds = new Set<BoardFieldId>([
    ...(Object.keys(input.local.customFields) as Array<BoardFieldId>),
    ...(Object.keys(input.remote.customFields) as Array<BoardFieldId>),
  ]);
  for (const fieldId of fieldIds) {
    const localVal = input.local.customFields[fieldId] ?? null;
    const remoteVal = input.remote.customFields[fieldId] ?? null;
    if (!Object.is(localVal, remoteVal)) {
      unreconciledFields.push(customFieldConflictKey(fieldId));
    }
  }
  return {
    ...input.remote,
    ...(unreconciledFields.length > 0 ? { unreconciledFields } : {}),
  };
}

function nextOrderForColumn(tasks: ReadonlyArray<BoardTask>, columnId: BoardColumnId): string {
  let maxOrder: string | null = null;
  for (const task of tasks) {
    if (task.columnId !== columnId) continue;
    if (maxOrder === null || task.order > maxOrder) maxOrder = task.order;
  }
  return orderBetween(maxOrder, null);
}

function sameStringArray(a: ReadonlyArray<string>, b: ReadonlyArray<string>): boolean {
  return a.length === b.length && a.every((entry, idx) => entry === b[idx]);
}

function ensureOptionPresent(
  customFields: ReadonlyArray<BoardCustomField>,
  fieldId: BoardFieldId,
  value: SyncCustomFieldValue,
): ReadonlyArray<BoardCustomField> {
  if (typeof value !== "string") return customFields;
  const target = customFields.find((field) => field.id === fieldId);
  if (!target || (target.type !== "select" && target.type !== "iteration")) return customFields;
  if (target.options.includes(value)) return customFields;
  return customFields.map((field) =>
    field.id === fieldId ? { ...field, options: [...field.options, value] } : field,
  );
}

function reconcileProjectStructure(
  detail: BoardDetail,
  link: BoardGithubLink,
  structure: GithubProjectStructure,
  now: string,
): {
  readonly detail: BoardDetail;
  readonly link: BoardGithubLink;
  readonly changed: boolean;
} {
  let changed = false;
  const columns: Array<BoardColumn> = [...detail.board.columns];
  let customFields: Array<BoardCustomField> = [...detail.customFields];
  const columnOptionMap: Record<BoardColumnId, string> = { ...link.columnOptionMap };
  const fieldMap: Record<BoardFieldId, BoardGithubFieldMapping> = {};
  for (const [id, mapping] of Object.entries(link.fieldMap ?? {}) as Array<
    [BoardFieldId, BoardGithubFieldMapping]
  >) {
    fieldMap[id] = {
      ...mapping,
      ...(mapping.optionIdsByName ? { optionIdsByName: { ...mapping.optionIdsByName } } : {}),
    };
  }

  const statusField = findStatusField(structure.fields, link.statusFieldId ?? undefined);
  const nextStatusFieldId = statusField ? toBoardName(statusField.id) : null;
  if (nextStatusFieldId !== (link.statusFieldId ?? null)) changed = true;

  if (statusField !== null) {
    const mappedOptionIds = new Set(Object.values(columnOptionMap));
    let lastColumnOrder = columns.reduce<string | null>(
      (max, col) => (max === null || col.order > max ? col.order : max),
      null,
    );
    for (const option of statusField.options) {
      if (mappedOptionIds.has(option.id)) continue;
      const optionName = toBoardName(option.name);
      const unmappedByName = columns.find(
        (col) =>
          !(col.id in columnOptionMap) && col.name.toLowerCase() === optionName.toLowerCase(),
      );
      if (unmappedByName) {
        columnOptionMap[unmappedByName.id] = option.id;
        mappedOptionIds.add(option.id);
        changed = true;
        continue;
      }
      lastColumnOrder = orderBetween(lastColumnOrder, null);
      const newColumn: BoardColumn = {
        id: BoardColumnId.make(SecureRandom.uuidV4Unsafe()),
        boardId: detail.board.id,
        name: optionName,
        role: inferColumnRole(option.name),
        color: GITHUB_COLUMN_COLORS[option.color] ?? "#64748b",
        collapsed: false,
        wipLimit: null,
        order: lastColumnOrder,
      };
      columns.push(newColumn);
      columnOptionMap[newColumn.id] = option.id;
      mappedOptionIds.add(option.id);
      changed = true;
    }
  }

  const boardFieldIdByGithubId = new Map<string, BoardFieldId>();
  for (const [boardFieldId, mapping] of Object.entries(fieldMap) as Array<
    [BoardFieldId, BoardGithubFieldMapping]
  >) {
    boardFieldIdByGithubId.set(mapping.githubFieldId, boardFieldId);
  }

  const syncOptionsField = (
    field: GithubProjectField,
    kind: "single_select" | "iteration",
    entries: ReadonlyArray<{ readonly id: string; readonly label: string }>,
  ) => {
    const existingFieldId = boardFieldIdByGithubId.get(field.id);
    if (existingFieldId) {
      const mapping = fieldMap[existingFieldId]!;
      const optionIdsByName: Record<string, string> = { ...mapping.optionIdsByName };
      const existingCustom = customFields.find((cf) => cf.id === existingFieldId);
      const options = existingCustom ? [...existingCustom.options] : [];
      let fieldChanged = false;
      for (const entry of entries) {
        const name = toBoardName(entry.label);
        if (optionIdsByName[name] !== entry.id) {
          optionIdsByName[name] = entry.id;
          fieldChanged = true;
        }
        if (!options.includes(name)) {
          options.push(name);
          fieldChanged = true;
        }
      }
      if (fieldChanged) {
        fieldMap[existingFieldId] = { ...mapping, optionIdsByName };
        if (existingCustom) {
          customFields = customFields.map((cf) =>
            cf.id === existingFieldId ? { ...cf, options } : cf,
          );
        }
        changed = true;
      }
      return;
    }

    const id = BoardFieldId.make(SecureRandom.uuidV4Unsafe());
    const optionIdsByName: Record<string, string> = {};
    const options: Array<string> = [];
    for (const entry of entries) {
      const name = toBoardName(entry.label);
      if (!(name in optionIdsByName)) {
        optionIdsByName[name] = entry.id;
        options.push(name);
      }
    }
    customFields = [
      ...customFields,
      {
        id,
        boardId: detail.board.id,
        name: toBoardName(field.name),
        type: kind === "single_select" ? "select" : "iteration",
        options,
      },
    ];
    fieldMap[id] = { githubFieldId: toBoardName(field.id), kind, optionIdsByName };
    boardFieldIdByGithubId.set(field.id, id);
    changed = true;
  };

  for (const field of structure.fields) {
    if (field.id === nextStatusFieldId) continue;
    switch (field.kind) {
      case "text":
      case "number":
      case "date": {
        if (boardFieldIdByGithubId.has(field.id)) break;
        const id = BoardFieldId.make(SecureRandom.uuidV4Unsafe());
        customFields = [
          ...customFields,
          {
            id,
            boardId: detail.board.id,
            name: toBoardName(field.name),
            type: field.kind,
            options: [],
          },
        ];
        fieldMap[id] = { githubFieldId: toBoardName(field.id), kind: field.kind };
        boardFieldIdByGithubId.set(field.id, id);
        changed = true;
        break;
      }
      case "single_select":
        syncOptionsField(
          field,
          "single_select",
          field.options.map((option) => ({ id: option.id, label: option.name })),
        );
        break;
      case "iteration":
        syncOptionsField(field, "iteration", [
          ...field.configuration.iterations.map((it) => ({ id: it.id, label: it.title })),
          ...field.configuration.completedIterations.map((it) => ({ id: it.id, label: it.title })),
        ]);
        break;
      default:
        break;
    }
  }

  const nextLink: BoardGithubLink = {
    ...link,
    statusFieldId: nextStatusFieldId,
    columnOptionMap,
    fieldMap,
  };

  if (!changed) return { detail, link: nextLink, changed: false };

  return {
    detail: {
      ...detail,
      board: {
        ...detail.board,
        columns,
        githubLink: nextLink,
        updatedAt: now,
        version: detail.board.version + 1,
      },
      customFields,
    },
    link: nextLink,
    changed: true,
  };
}

function buildOptionToColumnMap(link: BoardGithubLink): Map<string, BoardColumnId> {
  const map = new Map<string, BoardColumnId>();
  for (const [columnId, optionId] of Object.entries(link.columnOptionMap ?? {}) as Array<
    [BoardColumnId, string]
  >) {
    map.set(optionId, columnId);
  }
  return map;
}

function deduplicateUnsupported(
  entries: ReadonlyArray<BoardSyncUnsupportedField>,
): Array<BoardSyncUnsupportedField> {
  const byKey = new Map<string, BoardSyncUnsupportedField>();
  for (const entry of entries) {
    const key = `${entry.fieldId}:${entry.reason}`;
    if (!byKey.has(key)) byKey.set(key, entry);
  }
  return Array.from(byKey.values());
}

function applyTaskFieldLocally(input: {
  readonly detail: BoardDetail;
  readonly task: BoardTask;
  readonly link: BoardGithubLink;
  readonly field: string;
  readonly value: unknown;
  readonly now: string;
}): { readonly detail: BoardDetail; readonly task: BoardTask } {
  const { detail, task, link, field, value, now } = input;
  const fallbackColumnId = detail.board.columns[0]!.id;
  const optionToColumn = buildOptionToColumnMap(link);
  let nextCustomFields = detail.customFields;
  let updatedTask: BoardTask = { ...task, updatedAt: now, version: task.version + 1 };

  if (field === "title") {
    updatedTask = { ...updatedTask, title: toBoardName(String(value ?? "")) };
  } else if (field === "descriptionMd") {
    updatedTask = { ...updatedTask, descriptionMd: String(value ?? "") };
  } else if (field === "status") {
    const optionId = typeof value === "string" ? value : null;
    const nextColumnId =
      optionId !== null ? (optionToColumn.get(optionId) ?? fallbackColumnId) : fallbackColumnId;
    if (nextColumnId !== updatedTask.columnId) {
      updatedTask = {
        ...updatedTask,
        columnId: nextColumnId,
        order: nextOrderForColumn(
          detail.tasks.filter((entry) => entry.id !== task.id),
          nextColumnId,
        ),
      };
    }
  } else {
    const fieldId = parseCustomFieldConflictKey(field);
    if (fieldId !== null) {
      const nextMap: Record<BoardFieldId, SyncCustomFieldValue> = { ...updatedTask.customFields };
      if (value === null || value === undefined) {
        delete nextMap[fieldId];
      } else {
        const castValue: SyncCustomFieldValue = typeof value === "number" ? value : String(value);
        nextCustomFields = ensureOptionPresent(nextCustomFields, fieldId, castValue);
        nextMap[fieldId] = castValue;
      }
      updatedTask = { ...updatedTask, customFields: nextMap };
    }
  }

  const nextDetail: BoardDetail = {
    ...detail,
    board: {
      ...detail.board,
      updatedAt: now,
      version: detail.board.version + 1,
    },
    customFields: nextCustomFields,
    tasks: detail.tasks.map((entry) => (entry.id === task.id ? updatedTask : entry)),
  };
  return { detail: nextDetail, task: updatedTask };
}

function setSnapshotField(
  snapshot: BoardSyncRepository.SyncItemSnapshot,
  field: string,
  value: unknown,
): BoardSyncRepository.SyncItemSnapshot {
  const next = cloneSnapshot(snapshot);
  if (field === "title") {
    next.title = toBoardName(String(value ?? ""));
  } else if (field === "descriptionMd") {
    next.descriptionMd = String(value ?? "");
  } else if (field === "status") {
    next.statusOptionId = typeof value === "string" ? value : null;
  } else {
    const fieldId = parseCustomFieldConflictKey(field);
    if (fieldId !== null) {
      next.customFields[fieldId] =
        value === null || value === undefined
          ? null
          : typeof value === "number"
            ? value
            : String(value);
    }
  }
  if (next.unreconciledFields !== undefined) {
    const remaining = next.unreconciledFields.filter((entry) => entry !== field);
    if (remaining.length > 0) {
      next.unreconciledFields = remaining;
    } else {
      delete next.unreconciledFields;
    }
  }
  return next;
}

const make = Effect.gen(function* () {
  const boardService = yield* BoardService.BoardService;
  const boardRepo = yield* BoardRepository.make;
  const syncRepo = yield* BoardSyncRepository.make;
  const drivers = yield* SourceControlBuiltInDrivers.SourceControlDrivers;
  const scope = yield* Scope.Scope;

  const locks = new Map<BoardId, Semaphore.Semaphore>();
  const activeSyncs = new Set<BoardId>();
  const autoFibers = new Map<BoardId, Fiber.Fiber<void, never>>();

  const lockFor = (boardId: BoardId) => {
    let semaphore = locks.get(boardId);
    if (!semaphore) {
      semaphore = Semaphore.makeUnsafe(1);
      locks.set(boardId, semaphore);
    }
    return semaphore;
  };

  const resolveClient = Effect.fn("GithubProjectsSyncService.resolveClient")(function* (
    host = "github.com",
  ) {
    const driver = yield* drivers.get(SourceControlProviderKind.make("github"));
    const graphql = driver?.graphql;
    if (!graphql) {
      return yield* new GithubProjectsSyncRpcError({
        code: "transport",
        message: "GitHub is not available on this server.",
      });
    }
    // Retry transient network/5xx errors per GraphQL read page rather than restarting
    // multi-page pagination from page 1. Mutations are never auto-retried here.
    const transport = yield* toProjectsTransport((request) => {
      if (GRAPHQL_MUTATION_RE.test(request.query)) {
        return graphql(host, request);
      }
      return Effect.gen(function* () {
        let attempt = 0;
        for (;;) {
          const outcome = yield* graphql(host, request).pipe(Effect.result);
          if (outcome._tag === "Success") {
            if (outcome.success.status < 500 || attempt >= MAX_TRANSIENT_RETRIES) {
              return outcome.success;
            }
          } else {
            const mapped = toGithubProjectsError(outcome.failure, host);
            if (!isTransientGithubError(mapped) || attempt >= MAX_TRANSIENT_RETRIES) {
              return yield* Effect.fail(outcome.failure);
            }
          }
          const delayMs = INITIAL_RETRY_DELAY_MS * 2 ** attempt;
          attempt += 1;
          yield* Effect.sleep(Duration.millis(delayMs));
        }
      });
    });
    return new GitHubProjectsClient(transport, { host });
  });

  const callGithubWithRetry = Effect.fnUntraced(function* <A>(
    host: string,
    run: () => Promise<A>,
  ): Effect.fn.Return<A, GithubProjectsError> {
    let attempt = 0;
    for (;;) {
      const outcome = yield* Effect.tryPromise({
        try: run,
        catch: (error) => toGithubProjectsError(error, host),
      }).pipe(Effect.result);
      if (outcome._tag === "Success") return outcome.success;
      const error = outcome.failure;
      if (!isTransientGithubError(error) || attempt >= MAX_TRANSIENT_RETRIES) {
        return yield* error;
      }
      const delayMs = INITIAL_RETRY_DELAY_MS * 2 ** attempt;
      attempt += 1;
      yield* Effect.sleep(Duration.millis(delayMs));
    }
  });

  const loadLinkedBoard = Effect.fn("GithubProjectsSyncService.loadLinkedBoard")(function* (
    boardId: BoardId,
  ) {
    const detail = yield* boardRepo
      .get(boardId)
      .pipe(Effect.mapError((error) => mapRepoError(error, "Failed to load board.")));
    const link = detail.board.githubLink;
    if (!link) {
      return yield* new GithubProjectsSyncRpcError({
        code: "not-linked",
        message: "Board is not linked to a GitHub Project.",
      });
    }
    return { detail, link };
  });

  const commitBoardChange = Effect.fn("GithubProjectsSyncService.commitBoardChange")(function* <A>(
    boardId: BoardId,
    initialDetail: BoardDetail,
    prepare: (latest: BoardDetail) => {
      readonly next: BoardDetail;
      readonly activities?: ReadonlyArray<BoardActivity>;
      readonly syncItem?: BoardSyncRepository.SyncItemRecord;
      readonly syncState?: BoardSyncState;
      readonly syncMeta?: BoardSyncRepository.BoardSyncMeta;
      readonly result: A;
    },
    fallbackMessage: string,
  ): Effect.fn.Return<
    { readonly detail: BoardDetail; readonly result: A },
    GithubProjectsSyncRpcError
  > {
    let attempt = 0;
    const runAttempt = Effect.gen(function* () {
      const latest = attempt === 0 ? initialDetail : yield* boardRepo.get(boardId);
      attempt += 1;
      const prepared = prepare(latest);
      if (prepared.next !== latest) {
        yield* Effect.try({
          try: () => validate(prepared.next),
          catch: (error) => mapRepoError(error, "Synced board state failed validation."),
        });
      }
      yield* boardRepo.sql.withTransaction(
        Effect.gen(function* () {
          // Assert the board version inside the write transaction so concurrent edits
          // trigger a retry that rebases onto the latest state instead of clobbering.
          yield* boardRepo.get(boardId, latest.board.version);
          if (prepared.next !== latest) {
            yield* boardRepo.save(latest, prepared.next);
          }
          for (const activity of prepared.activities ?? []) {
            yield* boardRepo.append(activity);
          }
          if (prepared.syncItem) {
            yield* syncRepo.upsertItem(prepared.syncItem);
          }
          if (prepared.syncState) {
            yield* syncRepo.saveState(prepared.syncState);
          }
          if (prepared.syncMeta) {
            yield* syncRepo.saveMeta(boardId, prepared.syncMeta);
          }
        }),
      );
      return { detail: prepared.next, result: prepared.result };
    });
    return yield* runAttempt.pipe(
      Effect.retry({ times: MAX_VERSION_CONFLICT_RETRIES, while: isVersionConflict }),
      Effect.mapError((error) => mapRepoError(error, fallbackMessage)),
    );
  });

  const pushSingleField = Effect.fn("GithubProjectsSyncService.pushSingleField")(function* (input: {
    readonly host: string;
    readonly client: GitHubProjectsClient;
    readonly link: BoardGithubLink;
    readonly githubItemId: string;
    readonly githubContentId: string | null;
    readonly contentType: BoardSyncRepository.SyncItemContentType;
    readonly field: string;
    readonly value: unknown;
  }) {
    const { host, client, link, githubItemId, githubContentId, contentType, field, value } = input;
    if (field === "title" || field === "descriptionMd") {
      if (contentType === "draft_issue" && githubContentId) {
        yield* callGithubWithRetry(host, () =>
          client.updateDraftIssue({
            draftIssueId: githubContentId,
            ...(field === "title"
              ? { title: toBoardName(String(value ?? "")) }
              : { body: String(value ?? "") }),
          }),
        );
        return null;
      }
      if (contentType === "issue" && githubContentId) {
        yield* callGithubWithRetry(host, () =>
          client.updateIssue({
            issueId: githubContentId,
            ...(field === "title"
              ? { title: toBoardName(String(value ?? "")) }
              : { body: String(value ?? "") }),
          }),
        );
        return null;
      }
      return yield* new GithubProjectsSyncRpcError({
        code: "validation",
        message: `Cannot push ${field} changes for GitHub ${contentType} items.`,
      });
    }

    if (field === "status") {
      if (!link.statusFieldId) {
        return yield* new GithubProjectsSyncRpcError({
          code: "validation",
          message: "Linked GitHub project has no status field configured.",
        });
      }
      const optionId = typeof value === "string" && value.length > 0 ? value : null;
      if (optionId === null) {
        return yield* callGithubWithRetry(host, () =>
          client.clearItemFieldValue({
            projectId: link.projectId,
            itemId: githubItemId,
            fieldId: link.statusFieldId!,
          }),
        );
      }
      return yield* callGithubWithRetry(host, () =>
        client.updateItemFieldValue({
          projectId: link.projectId,
          itemId: githubItemId,
          fieldId: link.statusFieldId!,
          value: { kind: "single_select", optionId },
        }),
      );
    }

    const fieldId = parseCustomFieldConflictKey(field);
    const mapping = fieldId === null ? undefined : link.fieldMap?.[fieldId];
    if (!mapping) {
      return yield* new GithubProjectsSyncRpcError({
        code: "validation",
        message: `Field "${field}" is not mapped to GitHub.`,
      });
    }
    const castValue: SyncCustomFieldValue =
      value === null || value === undefined
        ? null
        : typeof value === "number"
          ? value
          : String(value);
    const plan = planCustomFieldPush(mapping, castValue);
    if (plan.action === "unsupported") {
      return yield* new GithubProjectsSyncRpcError({
        code: "validation",
        message: plan.reason,
      });
    }
    if (plan.action === "clear") {
      return yield* callGithubWithRetry(host, () =>
        client.clearItemFieldValue({
          projectId: link.projectId,
          itemId: githubItemId,
          fieldId: mapping.githubFieldId,
        }),
      );
    }
    return yield* callGithubWithRetry(host, () =>
      client.updateItemFieldValue({
        projectId: link.projectId,
        itemId: githubItemId,
        fieldId: mapping.githubFieldId,
        value: plan.value,
      }),
    );
  });

  const runSync = Effect.fn("GithubProjectsSyncService.runSync")(function* (
    boardId: BoardId,
    force: boolean,
  ): Effect.fn.Return<GithubProjectsSyncResult, GithubProjectsSyncRpcError> {
    return yield* lockFor(boardId).withPermits(1)(
      Effect.gen(function* () {
        const loaded = yield* loadLinkedBoard(boardId);
        if (loaded.detail.board.archivedAt !== null) {
          yield* stopAutoSyncFiber(boardId);
          return yield* new GithubProjectsSyncRpcError({
            code: "validation",
            message: "Archived boards cannot be synced.",
          });
        }
        let currentDetail = loaded.detail;
        let link = loaded.link;
        const existingState = yield* syncRepo
          .getState(boardId)
          .pipe(Effect.mapError((error) => mapRepoError(error, "Failed to load sync state.")));
        const existingMeta =
          (yield* syncRepo
            .getMeta(boardId)
            .pipe(
              Effect.mapError((error) => mapRepoError(error, "Failed to load sync metadata.")),
            )) ?? BoardSyncRepository.defaultBoardSyncMeta();
        const mode: BoardSyncMode =
          existingState?.mode ?? modeForBoardSource(currentDetail.board.source);

        const startedMs = yield* Clock.currentTimeMillis;
        const startedAt = formatIsoMs(startedMs);

        if (!force && existingMeta.nextRetryAt !== null) {
          const retryMs = Date.parse(existingMeta.nextRetryAt);
          if (Number.isFinite(retryMs) && retryMs > startedMs) {
            return yield* new GithubProjectsSyncRpcError({
              code: existingMeta.lastErrorCode === "rate-limited" ? "rate-limited" : "transport",
              message: `GitHub sync is paused until ${existingMeta.nextRetryAt}.`,
              retryAt: existingMeta.nextRetryAt,
            });
          }
        }

        const host = link.host ?? link.accountId ?? "github.com";
        const client = yield* resolveClient(host);

        let workingQueue: Array<BoardSyncState["queue"][number]> = [
          ...(existingState?.queue ?? []),
        ];
        const baseState: BoardSyncState = existingState ?? {
          boardId,
          mode,
          lastSyncedAt: null,
          cursor: null,
          status: "idle",
          queue: workingQueue,
          conflicts: [],
        };

        activeSyncs.add(boardId);
        return yield* Effect.gen(function* () {
          yield* syncRepo
            .saveState({ ...baseState, mode, status: "syncing" })
            .pipe(
              Effect.mapError((error) => mapRepoError(error, "Failed to persist syncing state.")),
            );

          const fetchResult = yield* Effect.gen(function* () {
            const structure = yield* Effect.tryPromise({
              try: () => client.getProjectStructure(link.projectId),
              catch: (error) => toGithubProjectsError(error, host),
            });
            const remoteItems = yield* Effect.tryPromise({
              try: () => client.listProjectItems(link.projectId),
              catch: (error) => toGithubProjectsError(error, host),
            });
            return { structure, remoteItems };
          }).pipe(Effect.result);

          if (fetchResult._tag === "Failure") {
            const failNowMs = yield* Clock.currentTimeMillis;
            const classified = classifyGithubError(
              fetchResult.failure,
              failNowMs,
              existingMeta.consecutiveFailures,
            );
            const failedState: BoardSyncState = {
              ...baseState,
              mode,
              status: classified.syncStatus,
              queue: workingQueue,
            };
            const failedMeta: BoardSyncRepository.BoardSyncMeta = {
              ...existingMeta,
              lastErrorCode: classified.syncErrorCode,
              lastErrorMessage: classified.message,
              nextRetryAt: classified.retryAt,
              consecutiveFailures: existingMeta.consecutiveFailures + 1,
            };
            yield* boardRepo.sql
              .withTransaction(
                Effect.gen(function* () {
                  yield* syncRepo.saveState(failedState);
                  yield* syncRepo.saveMeta(boardId, failedMeta);
                }),
              )
              .pipe(
                Effect.mapError((error) => mapRepoError(error, "Failed to persist sync error.")),
              );
            yield* boardService.notifyChange();
            return yield* toRpcError(classified);
          }

          const { structure, remoteItems } = fetchResult.success;
          let boardChanged = false;

          const structureOutcome = yield* commitBoardChange(
            boardId,
            currentDetail,
            (latest) => {
              const latestLink = latest.board.githubLink ?? link;
              const reconciled = reconcileProjectStructure(
                latest,
                latestLink,
                structure,
                startedAt,
              );
              return {
                next: reconciled.changed ? reconciled.detail : latest,
                result: { changed: reconciled.changed, link: reconciled.link },
              };
            },
            "Failed to persist synced project structure.",
          );
          currentDetail = structureOutcome.detail;
          link = structureOutcome.result.link;
          if (structureOutcome.result.changed) {
            boardChanged = true;
          }

          const extraUnsupported: Array<BoardSyncUnsupportedField> = [];
          const itemFailures: Array<BoardSyncItemFailure> = [];
          const nextConflicts: Array<BoardSyncConflictEntry> = [];
          let pulled = 0;
          let pushed = 0;
          let createdRemote = 0;
          let skipped = 0;
          let failed = 0;
          let abortedError: ClassifiedSyncError | null = null;
          const canPush = mode === "sync";

          const storedRecords = yield* syncRepo
            .listItems(boardId)
            .pipe(
              Effect.mapError((error) => mapRepoError(error, "Failed to load sync item records.")),
            );
          const recordsByTaskId = new Map<BoardTask["id"], BoardSyncRepository.SyncItemRecord>();
          const recordsByGithubId = new Map<string, BoardSyncRepository.SyncItemRecord>();
          for (const record of storedRecords) {
            recordsByTaskId.set(record.taskId, record);
            if (record.githubItemId !== null) recordsByGithubId.set(record.githubItemId, record);
          }

          const tasksById = new Map<BoardTask["id"], BoardTask>();
          const tasksByGithubId = new Map<string, BoardTask>();
          const syncDetailCache = (nextDetail: BoardDetail) => {
            currentDetail = nextDetail;
            if (nextDetail.board.githubLink) link = nextDetail.board.githubLink;
            tasksById.clear();
            tasksByGithubId.clear();
            for (const entry of currentDetail.tasks) {
              tasksById.set(entry.id, entry);
              if (entry.githubItemId) tasksByGithubId.set(entry.githubItemId, entry);
            }
          };
          syncDetailCache(currentDetail);

          for (const record of storedRecords) {
            const existsLocally = tasksById.has(record.taskId);
            if (!existsLocally && !record.deletedLocally) {
              yield* syncRepo
                .markItemDeletedLocally(boardId, record.taskId, true)
                .pipe(
                  Effect.mapError((error) =>
                    mapRepoError(error, "Failed to mark locally deleted sync item."),
                  ),
                );
              const updated = { ...record, deletedLocally: true };
              recordsByTaskId.set(record.taskId, updated);
              if (record.githubItemId !== null) recordsByGithubId.set(record.githubItemId, updated);
            } else if (existsLocally && record.deletedLocally) {
              yield* syncRepo
                .markItemDeletedLocally(boardId, record.taskId, false)
                .pipe(
                  Effect.mapError((error) =>
                    mapRepoError(error, "Failed to restore locally undeleted sync item."),
                  ),
                );
              const updated = { ...record, deletedLocally: false };
              recordsByTaskId.set(record.taskId, updated);
              if (record.githubItemId !== null) recordsByGithubId.set(record.githubItemId, updated);
            }
          }

          const findPendingDraftTaskForRemote = (
            remoteItem: GithubProjectItem,
          ): BoardTask | null => {
            if (remoteItem.content.type !== "draft_issue") return null;
            const remoteTitle = toBoardName(remoteItem.content.title);
            const remoteBody = remoteItem.content.body;
            for (const entry of workingQueue) {
              if (entry.kind !== CREATE_DRAFT_QUEUE_KIND) continue;
              const queuedTaskId = entry.payload["taskId"];
              const queuedTitle = entry.payload["title"];
              const queuedBody = entry.payload["descriptionMd"];
              if (
                typeof queuedTaskId !== "string" ||
                queuedTitle !== remoteTitle ||
                queuedBody !== remoteBody
              ) {
                continue;
              }
              const candidate = tasksById.get(queuedTaskId as BoardTask["id"]);
              if (candidate && !candidate.githubItemId) return candidate;
            }
            return null;
          };

          for (const remoteItem of remoteItems) {
            const content = remoteItem.content;
            if (
              content.type === "redacted" ||
              (remoteItem.isArchived && !link.includeArchivedItems)
            ) {
              skipped += 1;
              continue;
            }

            let record = recordsByGithubId.get(remoteItem.id);
            let task =
              (record ? tasksById.get(record.taskId) : undefined) ??
              tasksByGithubId.get(remoteItem.id);

            if (record?.deletedLocally && !task) {
              skipped += 1;
              continue;
            }

            const nowIso = formatIsoMs(yield* Clock.currentTimeMillis);
            const remoteSnapshot = snapshotFromRemoteItem(remoteItem, link);

            if (!task) {
              const adoptedTask = findPendingDraftTaskForRemote(remoteItem);
              if (adoptedTask) {
                const adoptedOutcome = yield* commitBoardChange(
                  boardId,
                  currentDetail,
                  (latest) => {
                    const currentCandidate = latest.tasks.find(
                      (entry) => entry.id === adoptedTask.id,
                    );
                    if (!currentCandidate) {
                      return { next: latest, result: null };
                    }
                    const linkedTask: BoardTask = {
                      ...currentCandidate,
                      githubItemId: remoteItem.id,
                      ...(remoteItem.contentNodeId !== null
                        ? { githubContentId: remoteItem.contentNodeId }
                        : {}),
                      githubNodeId: remoteItem.id,
                      lastSyncedAt: nowIso,
                      remoteHash: remoteItem.contentHash,
                      updatedAt: nowIso,
                      version: currentCandidate.version + 1,
                    };
                    const nextDetail: BoardDetail = {
                      ...latest,
                      board: {
                        ...latest.board,
                        updatedAt: nowIso,
                        version: latest.board.version + 1,
                      },
                      tasks: latest.tasks.map((entry) =>
                        entry.id === linkedTask.id ? linkedTask : entry,
                      ),
                    };
                    const adoptedRecord: BoardSyncRepository.SyncItemRecord = {
                      boardId,
                      taskId: linkedTask.id,
                      githubItemId: remoteItem.id,
                      githubContentId: remoteItem.contentNodeId,
                      contentType: remoteItem.contentType,
                      issueState: null,
                      baseSnapshot: remoteSnapshot,
                      baseHash: BoardSyncRepository.hashSyncSnapshot(remoteSnapshot),
                      remoteUpdatedAt: remoteItem.updatedAt,
                      lastSyncedAt: nowIso,
                      deletedLocally: false,
                    };
                    return {
                      next: nextDetail,
                      syncItem: adoptedRecord,
                      result: { linkedTask, adoptedRecord },
                    };
                  },
                  "Failed to persist adopted GitHub draft.",
                );
                syncDetailCache(adoptedOutcome.detail);
                if (adoptedOutcome.result !== null) {
                  const { linkedTask, adoptedRecord } = adoptedOutcome.result;
                  boardChanged = true;
                  workingQueue = workingQueue.filter(
                    (entry) =>
                      !(
                        entry.kind === CREATE_DRAFT_QUEUE_KIND &&
                        entry.payload["taskId"] === linkedTask.id
                      ),
                  );
                  task = linkedTask;
                  record = adoptedRecord;
                  recordsByTaskId.set(linkedTask.id, adoptedRecord);
                  recordsByGithubId.set(remoteItem.id, adoptedRecord);
                }
              }
            }

            if (!task) {
              const statusOptionId = statusOf(remoteItem, link.statusFieldId ?? null).optionId;
              const createdOutcome = yield* commitBoardChange(
                boardId,
                currentDetail,
                (latest) => {
                  const latestLink = latest.board.githubLink ?? link;
                  const latestFallback = latest.board.columns[0]!.id;
                  const latestOptionToColumn = buildOptionToColumnMap(latestLink);
                  const columnId =
                    (statusOptionId !== null
                      ? latestOptionToColumn.get(statusOptionId)
                      : undefined) ?? latestFallback;
                  const order = nextOrderForColumn(latest.tasks, columnId);
                  const createdTask = buildTaskFromRemoteItem({
                    board: latest.board,
                    item: remoteItem,
                    link: latestLink,
                    columnId,
                    order,
                    now: nowIso,
                  });
                  let nextCustomFields = latest.customFields;
                  for (const [fieldId, val] of Object.entries(createdTask.customFields) as Array<
                    [BoardFieldId, SyncCustomFieldValue]
                  >) {
                    nextCustomFields = ensureOptionPresent(nextCustomFields, fieldId, val);
                  }
                  const nextDetail: BoardDetail = {
                    ...latest,
                    board: {
                      ...latest.board,
                      updatedAt: nowIso,
                      version: latest.board.version + 1,
                    },
                    customFields: nextCustomFields,
                    tasks: [...latest.tasks, createdTask],
                  };
                  const newRecord: BoardSyncRepository.SyncItemRecord = {
                    boardId,
                    taskId: createdTask.id,
                    githubItemId: remoteItem.id,
                    githubContentId: remoteItem.contentNodeId,
                    contentType: remoteItem.contentType,
                    issueState:
                      content.type === "issue" || content.type === "pull_request"
                        ? content.state
                        : null,
                    baseSnapshot: remoteSnapshot,
                    baseHash: BoardSyncRepository.hashSyncSnapshot(remoteSnapshot),
                    remoteUpdatedAt: remoteItem.updatedAt,
                    lastSyncedAt: nowIso,
                    deletedLocally: false,
                  };
                  return {
                    next: nextDetail,
                    activities: [
                      {
                        id: BoardActivityId.make(SecureRandom.uuidV4Unsafe()),
                        boardId,
                        taskId: createdTask.id,
                        actor: SYNC_ACTOR,
                        createdAt: nowIso,
                        kind: "created",
                      },
                    ],
                    syncItem: newRecord,
                    result: { createdTask, newRecord },
                  };
                },
                "Failed to persist synced remote task.",
              );
              syncDetailCache(createdOutcome.detail);
              const { createdTask, newRecord } = createdOutcome.result;
              boardChanged = true;
              recordsByTaskId.set(createdTask.id, newRecord);
              recordsByGithubId.set(remoteItem.id, newRecord);
              pulled += 1;
              continue;
            }

            const existingRecord = record;
            const targetTaskId = task.id;
            const pullOutcome = yield* commitBoardChange(
              boardId,
              currentDetail,
              (latest) => {
                const latestTask = latest.tasks.find((entry) => entry.id === targetTaskId);
                if (!latestTask) {
                  return { next: latest, result: null };
                }
                const latestLink = latest.board.githubLink ?? link;
                const latestFallback = latest.board.columns[0]!.id;
                const latestOptionToColumn = buildOptionToColumnMap(latestLink);
                const localSnapshot = snapshotFromTask(latestTask, latestLink, {
                  ...(existingRecord
                    ? { baseStatusOptionId: existingRecord.baseSnapshot.statusOptionId }
                    : {}),
                  fallbackColumnId: latestFallback,
                });
                const baseSnapshot =
                  existingRecord?.baseSnapshot ??
                  buildFallbackBaseSnapshot({
                    mode,
                    local: localSnapshot,
                    remote: remoteSnapshot,
                  });
                const merge = threeWayMergeItem({
                  taskId: latestTask.id,
                  base: baseSnapshot,
                  local: localSnapshot,
                  remote: remoteSnapshot,
                  remoteUpdatedAt: remoteItem.updatedAt,
                });
                const workingBase = cloneSnapshot(merge.nextBaseAfterLocalAndConverged);
                const pullFieldEntries = Object.entries(merge.pullCustomFields) as Array<
                  [BoardFieldId, SyncCustomFieldValue]
                >;
                const hasPullFieldChange =
                  merge.pullTitle !== undefined ||
                  merge.pullDescriptionMd !== undefined ||
                  merge.pullStatusOptionId !== undefined ||
                  pullFieldEntries.length > 0;

                const linkedContent =
                  content.type === "issue" || content.type === "pull_request" ? content : null;
                const remoteLabels = linkedContent
                  ? linkedContent.labels.map((label) => toBoardName(label.name))
                  : undefined;
                const remoteAssignee = content.assignees[0]?.login ?? null;
                const remoteRepo = linkedContent
                  ? (linkedContent.repository?.nameWithOwner ?? null)
                  : undefined;

                const pullRemoteMetaWithoutBase = !existingRecord && mode !== "sync";
                const nextLabels =
                  remoteLabels !== undefined &&
                  (pullRemoteMetaWithoutBase ||
                    (existingRecord?.baseSnapshot.labels !== undefined &&
                      !sameStringArray(remoteLabels, existingRecord.baseSnapshot.labels)))
                    ? remoteLabels
                    : latestTask.labels;
                const nextAssignee =
                  pullRemoteMetaWithoutBase ||
                  (existingRecord?.baseSnapshot.assigneeLogin !== undefined &&
                    remoteAssignee !== existingRecord.baseSnapshot.assigneeLogin)
                    ? remoteAssignee
                    : latestTask.assigneeLogin;
                const nextRepo =
                  remoteRepo !== undefined &&
                  (pullRemoteMetaWithoutBase ||
                    (existingRecord?.baseSnapshot.repo !== undefined &&
                      remoteRepo !== existingRecord.baseSnapshot.repo))
                    ? remoteRepo
                    : latestTask.repo;

                if (remoteLabels !== undefined) workingBase.labels = remoteLabels;
                workingBase.assigneeLogin = remoteAssignee;
                if (remoteRepo !== undefined) workingBase.repo = remoteRepo;

                const nextGithubIssue = content.type === "issue" ? content.url : undefined;
                const nextPrLinks =
                  content.type === "pull_request"
                    ? latestTask.links.pullRequests.includes(content.url)
                      ? latestTask.links.pullRequests
                      : [...latestTask.links.pullRequests, content.url]
                    : latestTask.links.pullRequests;
                const hasMetaChange =
                  !sameStringArray(latestTask.labels, nextLabels) ||
                  latestTask.assigneeLogin !== nextAssignee ||
                  latestTask.repo !== nextRepo ||
                  latestTask.links.githubIssue !== nextGithubIssue ||
                  !sameStringArray(latestTask.links.pullRequests, nextPrLinks) ||
                  latestTask.githubContentId !== (remoteItem.contentNodeId ?? undefined) ||
                  latestTask.remoteHash !== remoteItem.contentHash;
                const nextBaseHash = BoardSyncRepository.hashSyncSnapshot(workingBase);
                const hasBaseChange = !existingRecord || existingRecord.baseHash !== nextBaseHash;

                const unmappedLocalColumn =
                  canPush &&
                  latestLink.statusFieldId !== null &&
                  latestLink.statusFieldId !== undefined &&
                  !Object.hasOwn(latestLink.columnOptionMap ?? {}, latestTask.columnId) &&
                  !(baseSnapshot.statusOptionId === null && latestTask.columnId === latestFallback)
                    ? (latest.board.columns.find((col) => col.id === latestTask.columnId)?.name ??
                      latestTask.columnId)
                    : null;

                if (
                  !hasPullFieldChange &&
                  !hasMetaChange &&
                  !merge.hasConvergedChanges &&
                  !hasBaseChange
                ) {
                  return {
                    next: latest,
                    result: {
                      task: latestTask,
                      record: existingRecord,
                      merge,
                      workingBase,
                      hasPullFieldChange,
                      hasMetaChange,
                      unmappedLocalColumn,
                    },
                  };
                }

                let nextCustomFields = latest.customFields;
                const nextTaskCustomFields: Record<BoardFieldId, SyncCustomFieldValue> = {
                  ...latestTask.customFields,
                };
                for (const [fieldId, val] of pullFieldEntries) {
                  if (val === null) {
                    delete nextTaskCustomFields[fieldId];
                  } else {
                    nextCustomFields = ensureOptionPresent(nextCustomFields, fieldId, val);
                    nextTaskCustomFields[fieldId] = val;
                  }
                }

                let nextColumnId = latestTask.columnId;
                let nextOrder = latestTask.order;
                let moved = false;
                if (merge.pullStatusOptionId !== undefined) {
                  const mappedColumn =
                    merge.pullStatusOptionId !== null
                      ? (latestOptionToColumn.get(merge.pullStatusOptionId) ?? latestFallback)
                      : latestFallback;
                  if (mappedColumn !== latestTask.columnId) {
                    nextColumnId = mappedColumn;
                    nextOrder = nextOrderForColumn(
                      latest.tasks.filter((entry) => entry.id !== latestTask.id),
                      mappedColumn,
                    );
                    moved = true;
                  }
                }

                const updatedTask: BoardTask =
                  hasPullFieldChange || hasMetaChange
                    ? {
                        ...Struct.omit(latestTask, ["githubContentId"]),
                        title: merge.pullTitle ?? latestTask.title,
                        descriptionMd: merge.pullDescriptionMd ?? latestTask.descriptionMd,
                        columnId: nextColumnId,
                        order: nextOrder,
                        labels: nextLabels,
                        assigneeLogin: nextAssignee,
                        repo: nextRepo,
                        customFields: nextTaskCustomFields,
                        links: {
                          ...Struct.omit(latestTask.links, ["githubIssue"]),
                          pullRequests: nextPrLinks,
                          ...(nextGithubIssue !== undefined
                            ? { githubIssue: nextGithubIssue }
                            : {}),
                        },
                        githubItemId: remoteItem.id,
                        ...(remoteItem.contentNodeId !== null
                          ? { githubContentId: remoteItem.contentNodeId }
                          : {}),
                        githubNodeId: remoteItem.id,
                        lastSyncedAt: nowIso,
                        remoteHash: remoteItem.contentHash,
                        updatedAt: nowIso,
                        version: latestTask.version + 1,
                      }
                    : latestTask;

                const updatedRecord: BoardSyncRepository.SyncItemRecord = {
                  boardId,
                  taskId: updatedTask.id,
                  githubItemId: remoteItem.id,
                  githubContentId: remoteItem.contentNodeId,
                  contentType: remoteItem.contentType,
                  issueState:
                    content.type === "issue" || content.type === "pull_request"
                      ? content.state
                      : null,
                  baseSnapshot: workingBase,
                  baseHash: nextBaseHash,
                  remoteUpdatedAt: remoteItem.updatedAt,
                  lastSyncedAt: nowIso,
                  deletedLocally: false,
                };

                const nextDetail: BoardDetail =
                  hasPullFieldChange || hasMetaChange
                    ? {
                        ...latest,
                        board: {
                          ...latest.board,
                          updatedAt: nowIso,
                          version: latest.board.version + 1,
                        },
                        customFields: nextCustomFields,
                        tasks: latest.tasks.map((entry) =>
                          entry.id === updatedTask.id ? updatedTask : entry,
                        ),
                      }
                    : latest;
                const activities: Array<BoardActivity> = hasPullFieldChange
                  ? [
                      {
                        id: BoardActivityId.make(SecureRandom.uuidV4Unsafe()),
                        boardId,
                        taskId: updatedTask.id,
                        actor: SYNC_ACTOR,
                        createdAt: nowIso,
                        kind: moved ? "moved" : "updated",
                      },
                    ]
                  : [];
                return {
                  next: nextDetail,
                  activities,
                  syncItem: updatedRecord,
                  result: {
                    task: updatedTask,
                    record: updatedRecord,
                    merge,
                    workingBase,
                    hasPullFieldChange,
                    hasMetaChange,
                    unmappedLocalColumn,
                  },
                };
              },
              "Failed to persist synced changes.",
            );
            syncDetailCache(pullOutcome.detail);
            if (pullOutcome.result === null) {
              skipped += 1;
              continue;
            }
            const { merge, workingBase, hasPullFieldChange, hasMetaChange, unmappedLocalColumn } =
              pullOutcome.result;
            task = pullOutcome.result.task;
            record = pullOutcome.result.record;
            for (const conflict of merge.conflicts) nextConflicts.push(conflict);
            if (unmappedLocalColumn !== null && link.statusFieldId) {
              extraUnsupported.push({
                fieldId: link.statusFieldId,
                fieldName: "Status",
                kind: "single_select",
                reason: `Local column "${unmappedLocalColumn}" is not mapped to a GitHub Status option; remote Status was preserved.`,
              });
            }
            if (hasPullFieldChange || hasMetaChange) boardChanged = true;
            if (record) {
              recordsByTaskId.set(task.id, record);
              recordsByGithubId.set(remoteItem.id, record);
            }
            if (hasPullFieldChange) pulled += 1;

            const pushFieldEntries = Object.entries(merge.pushCustomFields) as Array<
              [BoardFieldId, SyncCustomFieldValue]
            >;
            const hasContentPush =
              merge.pushTitle !== undefined || merge.pushDescriptionMd !== undefined;
            const hasStatusPush =
              merge.pushStatusOptionId !== undefined && link.statusFieldId !== null;
            const hasAnyPush = hasContentPush || hasStatusPush || pushFieldEntries.length > 0;

            if (!canPush || !hasAnyPush || abortedError !== null) continue;

            let itemMutatedRemote = false;
            let itemFailed = false;
            let latestRemoteItem = remoteItem;
            const currentTask = task;

            const recordPushFailure = Effect.fnUntraced(function* (error: GithubProjectsError) {
              const failNowMs = yield* Clock.currentTimeMillis;
              const classified = classifyGithubError(
                error,
                failNowMs,
                existingMeta.consecutiveFailures,
              );
              itemFailures.push({
                taskId: currentTask.id,
                githubItemId: remoteItem.id,
                code: classified.syncErrorCode,
                message: classified.message,
              });
              itemFailed = true;
              failed += 1;
              if (classified.abortBatch) abortedError = classified;
            });

            if (hasContentPush) {
              if (content.type === "draft_issue" && remoteItem.contentNodeId) {
                const contentId = remoteItem.contentNodeId;
                const outcome = yield* callGithubWithRetry(host, () =>
                  client.updateDraftIssue({
                    draftIssueId: contentId,
                    ...(merge.pushTitle === undefined ? {} : { title: merge.pushTitle }),
                    ...(merge.pushDescriptionMd === undefined
                      ? {}
                      : { body: merge.pushDescriptionMd }),
                  }),
                ).pipe(Effect.result);
                if (outcome._tag === "Success") {
                  const updatedDraft = outcome.success;
                  if (merge.pushTitle !== undefined) workingBase.title = merge.pushTitle;
                  if (merge.pushDescriptionMd !== undefined) {
                    workingBase.descriptionMd = merge.pushDescriptionMd;
                  }
                  latestRemoteItem = withRecomputedItemHash({
                    ...latestRemoteItem,
                    updatedAt: updatedDraft.updatedAt,
                    content: updatedDraft,
                  });
                  itemMutatedRemote = true;
                } else {
                  yield* recordPushFailure(outcome.failure);
                }
              } else if (content.type === "issue" && remoteItem.contentNodeId) {
                const contentId = remoteItem.contentNodeId;
                const outcome = yield* callGithubWithRetry(host, () =>
                  client.updateIssue({
                    issueId: contentId,
                    ...(merge.pushTitle === undefined ? {} : { title: merge.pushTitle }),
                    ...(merge.pushDescriptionMd === undefined
                      ? {}
                      : { body: merge.pushDescriptionMd }),
                  }),
                ).pipe(Effect.result);
                if (outcome._tag === "Success") {
                  const updatedIssue = outcome.success;
                  if (merge.pushTitle !== undefined) workingBase.title = merge.pushTitle;
                  if (merge.pushDescriptionMd !== undefined) {
                    workingBase.descriptionMd = merge.pushDescriptionMd;
                  }
                  if (latestRemoteItem.content.type === "issue") {
                    latestRemoteItem = withRecomputedItemHash({
                      ...latestRemoteItem,
                      updatedAt: updatedIssue.updatedAt,
                      content: {
                        ...latestRemoteItem.content,
                        title: updatedIssue.title,
                        body: updatedIssue.body,
                        state: updatedIssue.state,
                        stateReason: updatedIssue.stateReason,
                        updatedAt: updatedIssue.updatedAt,
                        closedAt: updatedIssue.closedAt,
                      },
                    });
                  }
                  itemMutatedRemote = true;
                } else {
                  yield* recordPushFailure(outcome.failure);
                }
              } else {
                extraUnsupported.push({
                  fieldId: "content",
                  fieldName: "Title / Description",
                  kind: content.type,
                  reason: `GitHub Projects sync does not support mutating ${content.type} title or body.`,
                });
              }
            }

            if (hasStatusPush && !itemFailed && link.statusFieldId) {
              const statusFieldId = link.statusFieldId;
              const statusOptionId = merge.pushStatusOptionId!;
              const outcome = yield* callGithubWithRetry(host, () =>
                statusOptionId === null
                  ? client.clearItemFieldValue({
                      projectId: link.projectId,
                      itemId: remoteItem.id,
                      fieldId: statusFieldId,
                    })
                  : client.updateItemFieldValue({
                      projectId: link.projectId,
                      itemId: remoteItem.id,
                      fieldId: statusFieldId,
                      value: { kind: "single_select", optionId: statusOptionId },
                    }),
              ).pipe(Effect.result);
              if (outcome._tag === "Success") {
                latestRemoteItem = outcome.success;
                workingBase.statusOptionId = statusOptionId;
                itemMutatedRemote = true;
              } else {
                yield* recordPushFailure(outcome.failure);
              }
            }

            for (const [fieldId, fieldValue] of pushFieldEntries) {
              if (itemFailed) break;
              const mapping = link.fieldMap?.[fieldId];
              if (!mapping) continue;
              const plan = planCustomFieldPush(mapping, fieldValue);
              if (plan.action === "unsupported") {
                const customField = currentDetail.customFields.find((cf) => cf.id === fieldId);
                extraUnsupported.push({
                  fieldId: mapping.githubFieldId,
                  fieldName: customField?.name ?? fieldId,
                  kind: mapping.kind,
                  reason: plan.reason,
                });
                continue;
              }
              const outcome = yield* callGithubWithRetry(host, () =>
                plan.action === "clear"
                  ? client.clearItemFieldValue({
                      projectId: link.projectId,
                      itemId: remoteItem.id,
                      fieldId: mapping.githubFieldId,
                    })
                  : client.updateItemFieldValue({
                      projectId: link.projectId,
                      itemId: remoteItem.id,
                      fieldId: mapping.githubFieldId,
                      value: plan.value,
                    }),
              ).pipe(Effect.result);
              if (outcome._tag === "Success") {
                latestRemoteItem = outcome.success;
                workingBase.customFields[fieldId] = fieldValue;
                itemMutatedRemote = true;
              } else {
                yield* recordPushFailure(outcome.failure);
              }
            }

            if (itemMutatedRemote) {
              const pushedAt = formatIsoMs(yield* Clock.currentTimeMillis);
              const pushedTaskId = task.id;
              const updatedRecord: BoardSyncRepository.SyncItemRecord = {
                boardId,
                taskId: pushedTaskId,
                githubItemId: latestRemoteItem.id,
                githubContentId: latestRemoteItem.contentNodeId,
                contentType: latestRemoteItem.contentType,
                issueState:
                  latestRemoteItem.content.type === "issue" ||
                  latestRemoteItem.content.type === "pull_request"
                    ? latestRemoteItem.content.state
                    : null,
                baseSnapshot: workingBase,
                baseHash: BoardSyncRepository.hashSyncSnapshot(workingBase),
                remoteUpdatedAt: latestRemoteItem.updatedAt,
                lastSyncedAt: pushedAt,
                deletedLocally: false,
              };
              const pushedOutcome = yield* commitBoardChange(
                boardId,
                currentDetail,
                (latest) => {
                  const latestTask = latest.tasks.find((entry) => entry.id === pushedTaskId);
                  if (!latestTask) {
                    return { next: latest, syncItem: updatedRecord, result: null };
                  }
                  const updatedTask: BoardTask = {
                    ...latestTask,
                    lastSyncedAt: pushedAt,
                    remoteHash: latestRemoteItem.contentHash,
                  };
                  const nextDetail: BoardDetail = {
                    ...latest,
                    tasks: latest.tasks.map((entry) =>
                      entry.id === updatedTask.id ? updatedTask : entry,
                    ),
                  };
                  return {
                    next: nextDetail,
                    syncItem: updatedRecord,
                    result: updatedTask,
                  };
                },
                "Failed to persist pushed sync metadata.",
              );
              syncDetailCache(pushedOutcome.detail);
              boardChanged = true;
              recordsByTaskId.set(pushedTaskId, updatedRecord);
              recordsByGithubId.set(latestRemoteItem.id, updatedRecord);
              if (!itemFailed) pushed += 1;
            }
          }

          // Prune orphaned outbound draft queue entries whose local tasks were deleted or already linked.
          workingQueue = workingQueue.filter((entry) => {
            if (entry.kind !== CREATE_DRAFT_QUEUE_KIND) return true;
            const queuedTaskId = entry.payload["taskId"];
            if (typeof queuedTaskId !== "string") return false;
            const localTask = tasksById.get(queuedTaskId as BoardTask["id"]);
            return localTask !== undefined && !localTask.githubItemId;
          });

          if (canPush && abortedError === null) {
            const unlinkedTasks = currentDetail.tasks.filter((entry) => !entry.githubItemId);
            for (const localTask of unlinkedTasks) {
              if (abortedError !== null) break;
              const localSnapshot = snapshotFromTask(localTask, link);
              const queueId = `${CREATE_DRAFT_QUEUE_KIND}:${localTask.id}`;
              if (!workingQueue.some((entry) => entry.id === queueId)) {
                workingQueue = [
                  ...workingQueue,
                  {
                    id: queueId,
                    kind: CREATE_DRAFT_QUEUE_KIND,
                    payload: {
                      taskId: localTask.id,
                      title: localTask.title,
                      descriptionMd: localTask.descriptionMd,
                    },
                  },
                ];
                yield* syncRepo
                  .saveState({
                    ...baseState,
                    mode,
                    status: "syncing",
                    queue: workingQueue,
                    conflicts: nextConflicts,
                  })
                  .pipe(
                    Effect.mapError((error) =>
                      mapRepoError(error, "Failed to persist outbound draft queue entry."),
                    ),
                  );
              }

              // Never auto-retry non-idempotent addDraftIssue: if the mutation committed
              // before a timeout/disconnect, the persisted queue adopts it on the next sync.
              const createOutcome = yield* Effect.tryPromise({
                try: () =>
                  client.addDraftIssue({
                    projectId: link.projectId,
                    title: localTask.title,
                    ...(localTask.descriptionMd.length > 0
                      ? { body: localTask.descriptionMd }
                      : {}),
                  }),
                catch: (error) => toGithubProjectsError(error, host),
              }).pipe(Effect.result);

              if (createOutcome._tag === "Failure") {
                const failNowMs = yield* Clock.currentTimeMillis;
                const classified = classifyGithubError(
                  createOutcome.failure,
                  failNowMs,
                  existingMeta.consecutiveFailures,
                );
                itemFailures.push({
                  taskId: localTask.id,
                  githubItemId: null,
                  code: classified.syncErrorCode,
                  message: classified.message,
                });
                failed += 1;
                if (classified.abortBatch) abortedError = classified;
                continue;
              }

              let remoteCreated = createOutcome.success;
              const createdAt = formatIsoMs(yield* Clock.currentTimeMillis);
              const workingBase = cloneSnapshot(snapshotFromRemoteItem(remoteCreated, link));

              // Persist the remote identity before pushing field values so a later
              // failure retries only the remaining field updates without duplicating the draft.
              let linkedRecord: BoardSyncRepository.SyncItemRecord = {
                boardId,
                taskId: localTask.id,
                githubItemId: remoteCreated.id,
                githubContentId: remoteCreated.contentNodeId,
                contentType: remoteCreated.contentType,
                issueState: null,
                baseSnapshot: workingBase,
                baseHash: BoardSyncRepository.hashSyncSnapshot(workingBase),
                remoteUpdatedAt: remoteCreated.updatedAt,
                lastSyncedAt: createdAt,
                deletedLocally: false,
              };
              workingQueue = workingQueue.filter((entry) => entry.id !== queueId);
              const linkedOutcome = yield* commitBoardChange(
                boardId,
                currentDetail,
                (latest) => {
                  const latestTask = latest.tasks.find((entry) => entry.id === localTask.id);
                  if (!latestTask) {
                    return {
                      next: latest,
                      syncItem: linkedRecord,
                      syncState: {
                        ...baseState,
                        mode,
                        status: "syncing",
                        queue: workingQueue,
                        conflicts: nextConflicts,
                      },
                      result: null,
                    };
                  }
                  const updatedTask: BoardTask = {
                    ...latestTask,
                    githubItemId: remoteCreated.id,
                    ...(remoteCreated.contentNodeId !== null
                      ? { githubContentId: remoteCreated.contentNodeId }
                      : {}),
                    githubNodeId: remoteCreated.id,
                    lastSyncedAt: createdAt,
                    remoteHash: remoteCreated.contentHash,
                  };
                  return {
                    next: {
                      ...latest,
                      tasks: latest.tasks.map((entry) =>
                        entry.id === updatedTask.id ? updatedTask : entry,
                      ),
                    },
                    syncItem: linkedRecord,
                    syncState: {
                      ...baseState,
                      mode,
                      status: "syncing",
                      queue: workingQueue,
                      conflicts: nextConflicts,
                    },
                    result: updatedTask,
                  };
                },
                "Failed to persist created GitHub draft link.",
              );
              syncDetailCache(linkedOutcome.detail);
              const linkedTask = linkedOutcome.result ?? localTask;
              boardChanged = true;
              createdRemote += 1;

              let followupMutated = false;
              let followupFailed = false;

              if (link.statusFieldId && localSnapshot.statusOptionId !== null) {
                const statusFieldId = link.statusFieldId;
                const statusOptionId = localSnapshot.statusOptionId;
                const statusOutcome = yield* callGithubWithRetry(host, () =>
                  client.updateItemFieldValue({
                    projectId: link.projectId,
                    itemId: remoteCreated.id,
                    fieldId: statusFieldId,
                    value: { kind: "single_select", optionId: statusOptionId },
                  }),
                ).pipe(Effect.result);
                if (statusOutcome._tag === "Success") {
                  remoteCreated = statusOutcome.success;
                  workingBase.statusOptionId = statusOptionId;
                  followupMutated = true;
                } else {
                  const failNowMs = yield* Clock.currentTimeMillis;
                  const classified = classifyGithubError(
                    statusOutcome.failure,
                    failNowMs,
                    existingMeta.consecutiveFailures,
                  );
                  itemFailures.push({
                    taskId: linkedTask.id,
                    githubItemId: remoteCreated.id,
                    code: classified.syncErrorCode,
                    message: classified.message,
                  });
                  failed += 1;
                  followupFailed = true;
                  if (classified.abortBatch) abortedError = classified;
                }
              }

              for (const [fieldId, fieldValue] of Object.entries(
                localSnapshot.customFields,
              ) as Array<[BoardFieldId, SyncCustomFieldValue]>) {
                if (followupFailed || fieldValue === null) continue;
                const mapping = link.fieldMap?.[fieldId];
                if (!mapping) continue;
                const plan = planCustomFieldPush(mapping, fieldValue);
                if (plan.action === "unsupported") {
                  const customField = currentDetail.customFields.find((cf) => cf.id === fieldId);
                  extraUnsupported.push({
                    fieldId: mapping.githubFieldId,
                    fieldName: customField?.name ?? fieldId,
                    kind: mapping.kind,
                    reason: plan.reason,
                  });
                  continue;
                }
                if (plan.action !== "update") continue;
                const fieldOutcome = yield* callGithubWithRetry(host, () =>
                  client.updateItemFieldValue({
                    projectId: link.projectId,
                    itemId: remoteCreated.id,
                    fieldId: mapping.githubFieldId,
                    value: plan.value,
                  }),
                ).pipe(Effect.result);
                if (fieldOutcome._tag === "Success") {
                  remoteCreated = fieldOutcome.success;
                  workingBase.customFields[fieldId] = fieldValue;
                  followupMutated = true;
                } else {
                  const failNowMs = yield* Clock.currentTimeMillis;
                  const classified = classifyGithubError(
                    fieldOutcome.failure,
                    failNowMs,
                    existingMeta.consecutiveFailures,
                  );
                  itemFailures.push({
                    taskId: linkedTask.id,
                    githubItemId: remoteCreated.id,
                    code: classified.syncErrorCode,
                    message: classified.message,
                  });
                  failed += 1;
                  followupFailed = true;
                  if (classified.abortBatch) abortedError = classified;
                }
              }

              if (followupMutated) {
                const updatedAt = formatIsoMs(yield* Clock.currentTimeMillis);
                linkedRecord = {
                  ...linkedRecord,
                  baseSnapshot: workingBase,
                  baseHash: BoardSyncRepository.hashSyncSnapshot(workingBase),
                  remoteUpdatedAt: remoteCreated.updatedAt,
                  lastSyncedAt: updatedAt,
                };
                const followupOutcome = yield* commitBoardChange(
                  boardId,
                  currentDetail,
                  (latest) => {
                    const latestTask = latest.tasks.find((entry) => entry.id === linkedTask.id);
                    if (!latestTask) {
                      return { next: latest, syncItem: linkedRecord, result: null };
                    }
                    const updatedTask: BoardTask = {
                      ...latestTask,
                      lastSyncedAt: updatedAt,
                      remoteHash: remoteCreated.contentHash,
                    };
                    return {
                      next: {
                        ...latest,
                        tasks: latest.tasks.map((entry) =>
                          entry.id === updatedTask.id ? updatedTask : entry,
                        ),
                      },
                      syncItem: linkedRecord,
                      result: updatedTask,
                    };
                  },
                  "Failed to persist pushed draft field metadata.",
                );
                syncDetailCache(followupOutcome.detail);
              }
            }
          }

          const finishedMs = yield* Clock.currentTimeMillis;
          const finishedAt = formatIsoMs(finishedMs);
          const unsupportedFields = deduplicateUnsupported([
            ...collectUnsupportedFields(structure, remoteItems),
            ...extraUnsupported,
          ]);
          const summary = {
            pulled,
            pushed,
            createdRemote,
            conflicts: nextConflicts.length,
            skipped,
            failed,
            startedAt,
            finishedAt,
          };

          let finalStatus: BoardSyncState["status"] = "idle";
          let lastErrorCode: BoardSyncErrorCode | null = null;
          let lastErrorMessage: string | null = null;
          let nextRetryAt: string | null = null;
          let consecutiveFailures = 0;

          if (abortedError !== null) {
            finalStatus = abortedError.syncStatus;
            lastErrorCode = abortedError.syncErrorCode;
            lastErrorMessage = abortedError.message;
            nextRetryAt = abortedError.retryAt;
            consecutiveFailures = existingMeta.consecutiveFailures + 1;
          } else if (failed > 0) {
            finalStatus = "error";
            lastErrorCode = "partial-failure";
            lastErrorMessage = itemFailures[0]?.message ?? "Some items failed to sync.";
            nextRetryAt = backoffCooldownIso(finishedMs, existingMeta.consecutiveFailures);
            consecutiveFailures = existingMeta.consecutiveFailures + 1;
          } else if (nextConflicts.length > 0) {
            finalStatus = "conflict";
            lastErrorCode = "conflict";
            lastErrorMessage = `${nextConflicts.length} field conflict(s) require resolution.`;
            nextRetryAt = null;
            consecutiveFailures = 0;
          }

          const finalState: BoardSyncState = {
            boardId,
            mode,
            lastSyncedAt: finishedAt,
            cursor: baseState.cursor,
            status: finalStatus,
            queue: workingQueue,
            conflicts: nextConflicts,
          };
          const finalMeta: BoardSyncRepository.BoardSyncMeta = {
            ...existingMeta,
            lastErrorCode,
            lastErrorMessage,
            nextRetryAt,
            unsupportedFields,
            lastRunSummary: summary,
            projectUpdatedAt: structure.project.updatedAt,
            consecutiveFailures,
          };

          yield* boardRepo.sql
            .withTransaction(
              Effect.gen(function* () {
                yield* syncRepo.saveState(finalState);
                yield* syncRepo.saveMeta(boardId, finalMeta);
              }),
            )
            .pipe(Effect.mapError((error) => mapRepoError(error, "Failed to persist sync state.")));

          if (boardChanged || finalStatus !== baseState.status || nextConflicts.length > 0) {
            yield* boardService.notifyChange();
          }

          return {
            board: currentDetail.board,
            syncState: finalState,
            autoSync: {
              enabled: finalMeta.autoSyncEnabled,
              intervalMs: finalMeta.autoSyncIntervalMs,
            },
            summary,
            unsupportedFields,
            itemFailures,
            lastErrorCode,
            lastErrorMessage,
            nextRetryAt,
          };
        }).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              activeSyncs.delete(boardId);
            }),
          ),
        );
      }),
    );
  });

  const stopAutoSyncFiber = Effect.fn("GithubProjectsSyncService.stopAutoSyncFiber")(function* (
    boardId: BoardId,
  ) {
    const existing = autoFibers.get(boardId);
    if (!existing) return;
    autoFibers.delete(boardId);
    yield* Fiber.interrupt(existing);
  });

  const startAutoSyncFiber = Effect.fn("GithubProjectsSyncService.startAutoSyncFiber")(function* (
    boardId: BoardId,
    intervalMs: number,
  ) {
    yield* stopAutoSyncFiber(boardId);
    const fiber = yield* Effect.forkIn(
      Effect.forever(
        Effect.gen(function* () {
          yield* Effect.sleep(Duration.millis(intervalMs));
          if (activeSyncs.has(boardId)) return;
          const meta = yield* syncRepo.getMeta(boardId).pipe(Effect.orElseSucceed(() => null));
          if (!meta?.autoSyncEnabled) {
            autoFibers.delete(boardId);
            return yield* Effect.interrupt;
          }
          const boardDetail = yield* boardRepo.get(boardId).pipe(Effect.orElseSucceed(() => null));
          if (
            !boardDetail ||
            !boardDetail.board.githubLink ||
            boardDetail.board.archivedAt !== null
          ) {
            autoFibers.delete(boardId);
            return yield* Effect.interrupt;
          }
          if (meta.nextRetryAt !== null) {
            const nowMs = yield* Clock.currentTimeMillis;
            const retryMs = Date.parse(meta.nextRetryAt);
            if (Number.isFinite(retryMs) && retryMs > nowMs) return;
          }
          yield* runSync(boardId, false).pipe(
            Effect.catch((error) => {
              if (error.code === "not-found" || error.code === "not-linked") {
                autoFibers.delete(boardId);
                return Effect.interrupt;
              }
              return Effect.void;
            }),
          );
        }),
      ),
      scope,
    );
    autoFibers.set(boardId, fiber);
  });

  // Recover any boards left in "syncing" state if the server crashed mid-sync.
  yield* syncRepo.resetStaleSyncingStates().pipe(Effect.orElseSucceed(() => 0));

  const enabledBoards = yield* syncRepo.listAutoSyncBoards().pipe(Effect.orElseSucceed(() => []));
  for (const entry of enabledBoards) {
    yield* startAutoSyncFiber(entry.boardId, entry.meta.autoSyncIntervalMs);
  }

  const sync = Effect.fn("GithubProjectsSyncService.sync")(function* (
    input: GithubProjectsSyncInput,
  ) {
    return yield* runSync(input.boardId, input.force ?? false);
  });

  const status = Effect.fn("GithubProjectsSyncService.status")(function* (
    input: GithubProjectsStatusInput,
  ): Effect.fn.Return<GithubProjectsStatusResult, GithubProjectsSyncRpcError> {
    const detail = yield* boardRepo
      .get(input.boardId)
      .pipe(Effect.mapError((error) => mapRepoError(error, "Failed to load board.")));
    if (!detail.board.githubLink) {
      return {
        boardId: input.boardId,
        linked: false,
        syncState: null,
        autoSync: { enabled: false, intervalMs: BOARD_AUTO_SYNC_DEFAULT_INTERVAL_MS },
        lastErrorCode: null,
        lastErrorMessage: null,
        nextRetryAt: null,
        unsupportedFields: [],
        lastRunSummary: null,
      };
    }
    const rawSyncState = yield* syncRepo
      .getState(input.boardId)
      .pipe(Effect.mapError((error) => mapRepoError(error, "Failed to load sync state.")));
    const syncState: BoardSyncState | null =
      rawSyncState === null
        ? null
        : activeSyncs.has(input.boardId)
          ? { ...rawSyncState, status: "syncing" }
          : rawSyncState.status === "syncing"
            ? {
                ...rawSyncState,
                status: rawSyncState.conflicts.length > 0 ? "conflict" : "idle",
              }
            : rawSyncState;
    const meta =
      (yield* syncRepo
        .getMeta(input.boardId)
        .pipe(Effect.mapError((error) => mapRepoError(error, "Failed to load sync metadata.")))) ??
      BoardSyncRepository.defaultBoardSyncMeta();
    return {
      boardId: input.boardId,
      linked: true,
      syncState,
      autoSync: { enabled: meta.autoSyncEnabled, intervalMs: meta.autoSyncIntervalMs },
      lastErrorCode: meta.lastErrorCode,
      lastErrorMessage: meta.lastErrorMessage,
      nextRetryAt: meta.nextRetryAt,
      unsupportedFields: meta.unsupportedFields,
      lastRunSummary: meta.lastRunSummary,
    };
  });

  const resolveConflict = Effect.fn("GithubProjectsSyncService.resolveConflict")(function* (
    input: GithubProjectsResolveConflictInput,
  ): Effect.fn.Return<GithubProjectsResolveConflictResult, GithubProjectsSyncRpcError> {
    return yield* lockFor(input.boardId).withPermits(1)(
      Effect.gen(function* () {
        const { detail, link } = yield* loadLinkedBoard(input.boardId);
        const state = yield* syncRepo
          .getState(input.boardId)
          .pipe(Effect.mapError((error) => mapRepoError(error, "Failed to load sync state.")));
        const meta =
          (yield* syncRepo
            .getMeta(input.boardId)
            .pipe(
              Effect.mapError((error) => mapRepoError(error, "Failed to load sync metadata.")),
            )) ?? BoardSyncRepository.defaultBoardSyncMeta();
        if (!state) {
          return yield* new GithubProjectsSyncRpcError({
            code: "not-found",
            message: "No sync state exists for this board.",
          });
        }
        const conflict = state.conflicts.find(
          (entry) => entry.taskId === input.taskId && entry.field === input.field,
        );
        if (!conflict) {
          return yield* new GithubProjectsSyncRpcError({
            code: "not-found",
            message: `No conflict found for task ${input.taskId} field "${input.field}".`,
          });
        }

        const task = detail.tasks.find((entry) => entry.id === input.taskId);
        const records = yield* syncRepo
          .listItems(input.boardId)
          .pipe(Effect.mapError((error) => mapRepoError(error, "Failed to load sync items.")));
        const record = records.find((entry) => entry.taskId === input.taskId);
        if (!task || !record) {
          return yield* new GithubProjectsSyncRpcError({
            code: "not-found",
            message: "Task or sync baseline record not found.",
          });
        }

        if (
          input.resolution === "local" &&
          (state.mode === "readonly" || detail.board.source === "github-readonly")
        ) {
          return yield* new GithubProjectsSyncRpcError({
            code: "read-only",
            message: "Read-only boards cannot push local conflict resolutions to GitHub.",
          });
        }

        const nowMs = yield* Clock.currentTimeMillis;
        const nowIso = formatIsoMs(nowMs);
        let nextRecord = record;
        let updatedRemoteHash: string | undefined;

        if (input.resolution === "remote") {
          const nextBase = setSnapshotField(record.baseSnapshot, conflict.field, conflict.remote);
          nextRecord = {
            ...record,
            baseSnapshot: nextBase,
            baseHash: BoardSyncRepository.hashSyncSnapshot(nextBase),
            lastSyncedAt: nowIso,
          };
        } else if (state.mode === "sync") {
          if (!record.githubItemId) {
            return yield* new GithubProjectsSyncRpcError({
              code: "validation",
              message: "Task is not linked to a remote GitHub item.",
            });
          }
          const host = link.host ?? link.accountId ?? "github.com";
          const client = yield* resolveClient(host);
          const pushOutcome = yield* pushSingleField({
            host,
            client,
            link,
            githubItemId: record.githubItemId,
            githubContentId: record.githubContentId,
            contentType: record.contentType,
            field: conflict.field,
            value: conflict.local,
          }).pipe(Effect.result);

          if (pushOutcome._tag === "Failure") {
            if (isSyncRpcError(pushOutcome.failure)) return yield* pushOutcome.failure;
            const classified = classifyGithubError(
              pushOutcome.failure,
              nowMs,
              meta.consecutiveFailures,
            );
            return yield* toRpcError(classified);
          }

          const updatedRemote = pushOutcome.success;
          updatedRemoteHash = updatedRemote?.contentHash;
          const nextBase = setSnapshotField(record.baseSnapshot, conflict.field, conflict.local);
          nextRecord = {
            ...record,
            baseSnapshot: nextBase,
            baseHash: BoardSyncRepository.hashSyncSnapshot(nextBase),
            remoteUpdatedAt: updatedRemote?.updatedAt ?? record.remoteUpdatedAt,
            lastSyncedAt: nowIso,
          };
        } else {
          // Import mode never writes to GitHub: keep the local value and advance the
          // baseline to the remote value so future pulls do not re-conflict on it.
          const nextBase = setSnapshotField(record.baseSnapshot, conflict.field, conflict.remote);
          nextRecord = {
            ...record,
            baseSnapshot: nextBase,
            baseHash: BoardSyncRepository.hashSyncSnapshot(nextBase),
            lastSyncedAt: nowIso,
          };
        }

        const remainingConflicts = state.conflicts.filter(
          (entry) => !(entry.taskId === input.taskId && entry.field === input.field),
        );
        const nextStatus: BoardSyncState["status"] =
          remainingConflicts.length === 0 && state.status === "conflict" ? "idle" : state.status;
        const nextState: BoardSyncState = {
          ...state,
          status: nextStatus,
          conflicts: remainingConflicts,
        };
        const nextMeta: BoardSyncRepository.BoardSyncMeta =
          remainingConflicts.length === 0 && meta.lastErrorCode === "conflict"
            ? { ...meta, lastErrorCode: null, lastErrorMessage: null }
            : meta;

        const resolvedOutcome = yield* commitBoardChange(
          input.boardId,
          detail,
          (latest) => {
            const latestTask = latest.tasks.find((entry) => entry.id === input.taskId);
            const latestLink = latest.board.githubLink ?? link;
            let nextDetail = latest;
            if (latestTask) {
              if (input.resolution === "remote") {
                nextDetail = applyTaskFieldLocally({
                  detail: latest,
                  task: latestTask,
                  link: latestLink,
                  field: conflict.field,
                  value: conflict.remote,
                  now: nowIso,
                }).detail;
              } else if (state.mode === "sync") {
                const updatedTask: BoardTask = {
                  ...latestTask,
                  lastSyncedAt: nowIso,
                  ...(updatedRemoteHash !== undefined ? { remoteHash: updatedRemoteHash } : {}),
                };
                nextDetail = {
                  ...latest,
                  tasks: latest.tasks.map((entry) =>
                    entry.id === updatedTask.id ? updatedTask : entry,
                  ),
                };
              }
            }
            return {
              next: nextDetail,
              syncItem: nextRecord,
              syncState: nextState,
              syncMeta: nextMeta,
              result: undefined,
            };
          },
          "Failed to persist conflict resolution.",
        );
        yield* boardService.notifyChange();

        return {
          board: resolvedOutcome.detail.board,
          syncState: nextState,
          remainingConflicts: remainingConflicts.length,
        };
      }),
    );
  });

  const setSyncMode = Effect.fn("GithubProjectsSyncService.setSyncMode")(function* (
    input: GithubProjectsSetSyncModeInput,
  ): Effect.fn.Return<GithubProjectsSetSyncModeResult, GithubProjectsSyncRpcError> {
    return yield* lockFor(input.boardId).withPermits(1)(
      Effect.gen(function* () {
        const { detail } = yield* loadLinkedBoard(input.boardId);
        const existingState = yield* syncRepo
          .getState(input.boardId)
          .pipe(Effect.mapError((error) => mapRepoError(error, "Failed to load sync state.")));
        const existingMeta =
          (yield* syncRepo
            .getMeta(input.boardId)
            .pipe(
              Effect.mapError((error) => mapRepoError(error, "Failed to load sync metadata.")),
            )) ?? BoardSyncRepository.defaultBoardSyncMeta();
        const nowIso = formatIsoMs(yield* Clock.currentTimeMillis);

        const nextSource = sourceForSyncMode(input.mode);
        const nextState: BoardSyncState = existingState
          ? { ...existingState, mode: input.mode }
          : {
              boardId: input.boardId,
              mode: input.mode,
              lastSyncedAt: null,
              cursor: null,
              status: "idle",
              queue: [],
              conflicts: [],
            };
        const nextMeta: BoardSyncRepository.BoardSyncMeta = {
          ...existingMeta,
          autoSyncEnabled: input.autoSyncEnabled ?? existingMeta.autoSyncEnabled,
          autoSyncIntervalMs: input.autoSyncIntervalMs ?? existingMeta.autoSyncIntervalMs,
        };

        const modeOutcome = yield* commitBoardChange(
          input.boardId,
          detail,
          (latest) => ({
            next: {
              ...latest,
              board: {
                ...latest.board,
                source: nextSource,
                updatedAt: nowIso,
                version: latest.board.version + 1,
              },
            },
            syncState: nextState,
            syncMeta: nextMeta,
            result: undefined,
          }),
          "Failed to save sync mode.",
        );

        if (nextMeta.autoSyncEnabled && modeOutcome.detail.board.archivedAt === null) {
          yield* startAutoSyncFiber(input.boardId, nextMeta.autoSyncIntervalMs);
        } else {
          yield* stopAutoSyncFiber(input.boardId);
        }

        yield* boardService.notifyChange();

        return {
          board: modeOutcome.detail.board,
          syncState: nextState,
          autoSync: {
            enabled: nextMeta.autoSyncEnabled,
            intervalMs: nextMeta.autoSyncIntervalMs,
          },
        };
      }),
    );
  });

  return GithubProjectsSyncService.of({ sync, status, resolveConflict, setSyncMode });
});

export const layer = Layer.effect(GithubProjectsSyncService, make);
