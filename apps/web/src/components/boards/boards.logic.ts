import type {
  Board,
  BoardColumn,
  BoardColumnId,
  BoardCustomField,
  BoardFieldId,
  BoardPriority,
  BoardReadiness,
  BoardRunConfig,
  BoardScope,
  BoardSyncMode,
  BoardTask,
  BoardTaskId,
  BoardView,
  BoardViewPrefs,
  EnvironmentId,
  ExecutionState,
  ModelSelection,
  ProjectId,
  ProviderInteractionMode,
  RuntimeMode,
  ThreadId,
} from "@t3tools/contracts";

export type BoardViewMode = typeof BoardView.Type;
export type BoardGroupBy = "none" | "column" | "priority" | "assignee" | "label" | "executionState";
export type BoardSortField =
  | "manual"
  | "priority"
  | "dueDate"
  | "startDate"
  | "title"
  | "updatedAt"
  | "createdAt"
  | "estimateMinutes";
export type BoardSortDirection = "asc" | "desc";
export type BoardReadinessFilter = "all" | "ready" | "blocked";
export type RoadmapZoom = "day" | "week" | "month";

export interface BoardFilterState {
  readonly query: string;
  readonly priorities: ReadonlyArray<typeof BoardPriority.Type>;
  readonly labels: ReadonlyArray<string>;
  readonly assignees: ReadonlyArray<string>;
  readonly columnIds: ReadonlyArray<BoardColumnId>;
  readonly readiness: BoardReadinessFilter;
  readonly showSubtasks: boolean;
}

export interface BoardViewState {
  readonly view: BoardViewMode;
  readonly groupBy: BoardGroupBy;
  readonly sortField: BoardSortField;
  readonly sortDirection: BoardSortDirection;
  readonly filter: BoardFilterState;
}

export interface BoardTaskGroup {
  readonly key: string;
  readonly kind: BoardGroupBy;
  readonly label: string;
  readonly color?: string;
  readonly columnId?: BoardColumnId;
  readonly tasks: ReadonlyArray<BoardTask>;
}

export interface RoadmapTick {
  readonly label: string;
  readonly leftPct: number;
}

export interface RoadmapItemLayout {
  readonly task: BoardTask;
  readonly startMs: number;
  readonly endMs: number;
  readonly leftPct: number;
  readonly widthPct: number;
  readonly hasStart: boolean;
  readonly hasDue: boolean;
}

export interface RoadmapLayout {
  readonly rangeStartMs: number;
  readonly rangeEndMs: number;
  readonly todayPct: number | null;
  readonly ticks: ReadonlyArray<RoadmapTick>;
  readonly items: ReadonlyArray<RoadmapItemLayout>;
  readonly unscheduled: ReadonlyArray<BoardTask>;
}

export type BoardReadinessEntry = typeof BoardReadiness.Type;

export interface BoardTaskExecutionExtensionProps {
  readonly board: Board;
  readonly task: BoardTask;
  readonly readOnly: boolean;
  readonly environmentId?: EnvironmentId | null;
  readonly canRun?: boolean;
  readonly cancelling?: boolean;
  readonly onOpenThread?: (environmentId: EnvironmentId, threadId: ThreadId) => void;
  readonly onRunTask?: (task: BoardTask) => void;
  readonly onCancelRun?: (task: BoardTask) => void;
}

export interface BoardHeaderSyncExtensionProps {
  readonly board: Board;
  readonly readOnly: boolean;
  readonly environmentId?: EnvironmentId | null;
  readonly canSync?: boolean;
  readonly tasks?: ReadonlyArray<BoardTask>;
  readonly customFields?: ReadonlyArray<BoardCustomField>;
  readonly onSelectTask?: (taskId: BoardTaskId) => void;
}

export const BOARD_PRIORITIES: ReadonlyArray<typeof BoardPriority.Type> = [
  "urgent",
  "high",
  "medium",
  "low",
  "none",
];

export const BOARD_COLUMN_ROLES: ReadonlyArray<BoardColumn["role"]> = [
  "backlog",
  "todo",
  "in-progress",
  "review",
  "blocked",
  "done",
  "custom",
];

export const BOARD_COLUMN_COLORS: ReadonlyArray<string> = [
  "#64748b",
  "#3b82f6",
  "#8b5cf6",
  "#f59e0b",
  "#ef4444",
  "#10b981",
  "#ec4899",
  "#06b6d4",
];

const PRIORITY_RANK: Record<typeof BoardPriority.Type, number> = {
  urgent: 4,
  high: 3,
  medium: 2,
  low: 1,
  none: 0,
};

const VALID_GROUP_BY = new Set<BoardGroupBy>([
  "none",
  "column",
  "priority",
  "assignee",
  "label",
  "executionState",
]);

const VALID_SORT_FIELDS = new Set<BoardSortField>([
  "manual",
  "priority",
  "dueDate",
  "startDate",
  "title",
  "updatedAt",
  "createdAt",
  "estimateMinutes",
]);

const VALID_PRIORITIES = new Set<typeof BoardPriority.Type>(BOARD_PRIORITIES);

export const DEFAULT_BOARD_FILTER: BoardFilterState = {
  query: "",
  priorities: [],
  labels: [],
  assignees: [],
  columnIds: [],
  readiness: "all",
  showSubtasks: true,
};

export function defaultBoardViewState(view: BoardViewMode = "kanban"): BoardViewState {
  return {
    view,
    groupBy: "column",
    sortField: "manual",
    sortDirection: "asc",
    filter: DEFAULT_BOARD_FILTER,
  };
}

export function isFilterActive(filter: BoardFilterState): boolean {
  return (
    filter.query.trim().length > 0 ||
    filter.priorities.length > 0 ||
    filter.labels.length > 0 ||
    filter.assignees.length > 0 ||
    filter.columnIds.length > 0 ||
    filter.readiness !== "all" ||
    !filter.showSubtasks
  );
}

export function countActiveFilters(filter: BoardFilterState): number {
  let count = 0;
  if (filter.query.trim().length > 0) count += 1;
  if (filter.priorities.length > 0) count += 1;
  if (filter.labels.length > 0) count += 1;
  if (filter.assignees.length > 0) count += 1;
  if (filter.columnIds.length > 0) count += 1;
  if (filter.readiness !== "all") count += 1;
  if (!filter.showSubtasks) count += 1;
  return count;
}

export function viewStateToPrefs(state: BoardViewState): typeof BoardViewPrefs.Type {
  const filters: Record<string, unknown> = {};
  if (state.filter.query.trim().length > 0) filters.query = state.filter.query;
  if (state.filter.priorities.length > 0) filters.priorities = [...state.filter.priorities];
  if (state.filter.labels.length > 0) filters.labels = [...state.filter.labels];
  if (state.filter.assignees.length > 0) filters.assignees = [...state.filter.assignees];
  if (state.filter.columnIds.length > 0) filters.columnIds = [...state.filter.columnIds];
  if (state.filter.readiness !== "all") filters.readiness = state.filter.readiness;
  if (!state.filter.showSubtasks) filters.showSubtasks = false;
  return {
    grouping: state.groupBy,
    sort: [{ field: state.sortField, direction: state.sortDirection }],
    filters: filters as Record<string, never>,
  };
}

function readStringArray(value: unknown): ReadonlyArray<string> {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.length > 0);
}

export function prefsToViewState(
  prefs: typeof BoardViewPrefs.Type | undefined,
  view: BoardViewMode,
): BoardViewState {
  if (!prefs) return defaultBoardViewState(view);
  const groupBy =
    typeof prefs.grouping === "string" && VALID_GROUP_BY.has(prefs.grouping as BoardGroupBy)
      ? (prefs.grouping as BoardGroupBy)
      : "column";
  const primarySort = prefs.sort?.[0];
  const sortField =
    primarySort && VALID_SORT_FIELDS.has(primarySort.field as BoardSortField)
      ? (primarySort.field as BoardSortField)
      : "manual";
  const sortDirection: BoardSortDirection = primarySort?.direction === "desc" ? "desc" : "asc";
  const rawFilters = prefs.filters ?? {};
  const query = typeof rawFilters.query === "string" ? rawFilters.query : "";
  const priorities = readStringArray(rawFilters.priorities).filter(
    (p): p is typeof BoardPriority.Type => VALID_PRIORITIES.has(p as typeof BoardPriority.Type),
  );
  const labels = readStringArray(rawFilters.labels);
  const assignees = readStringArray(rawFilters.assignees);
  const columnIds = readStringArray(rawFilters.columnIds) as ReadonlyArray<BoardColumnId>;
  const readiness: BoardReadinessFilter =
    rawFilters.readiness === "ready" || rawFilters.readiness === "blocked"
      ? rawFilters.readiness
      : "all";
  const showSubtasks = rawFilters.showSubtasks !== false;

  return {
    view,
    groupBy,
    sortField,
    sortDirection,
    filter: {
      query,
      priorities,
      labels,
      assignees,
      columnIds,
      readiness,
      showSubtasks,
    },
  };
}

export function compareOrderStrings(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function sortColumnsByOrder(
  columns: ReadonlyArray<BoardColumn>,
): ReadonlyArray<BoardColumn> {
  return [...columns].sort((a, b) => compareOrderStrings(a.order, b.order));
}

export function sortTasksByOrder(tasks: ReadonlyArray<BoardTask>): ReadonlyArray<BoardTask> {
  return [...tasks].sort((a, b) => compareOrderStrings(a.order, b.order));
}

export function buildReadinessMap(
  entries: ReadonlyArray<BoardReadinessEntry> | null | undefined,
): ReadonlyMap<BoardTaskId, BoardReadinessEntry> {
  const map = new Map<BoardTaskId, BoardReadinessEntry>();
  if (!entries) return map;
  for (const entry of entries) {
    map.set(entry.taskId, entry);
  }
  return map;
}

export function filterTasks(
  tasks: ReadonlyArray<BoardTask>,
  filter: BoardFilterState,
  readinessMap: ReadonlyMap<BoardTaskId, BoardReadinessEntry>,
): ReadonlyArray<BoardTask> {
  const query = filter.query.trim().toLowerCase();
  const prioritySet = filter.priorities.length > 0 ? new Set(filter.priorities) : null;
  const labelSet = filter.labels.length > 0 ? new Set(filter.labels) : null;
  const assigneeSet = filter.assignees.length > 0 ? new Set(filter.assignees) : null;
  const columnSet = filter.columnIds.length > 0 ? new Set(filter.columnIds) : null;

  return tasks.filter((task) => {
    if (!filter.showSubtasks && task.parentTaskId !== null) return false;
    if (prioritySet !== null && !prioritySet.has(task.priority)) return false;
    if (columnSet !== null && !columnSet.has(task.columnId)) return false;
    if (labelSet !== null && !task.labels.some((label) => labelSet.has(label))) return false;
    if (assigneeSet !== null) {
      const key = task.assigneeLogin ?? "__unassigned__";
      if (!assigneeSet.has(key)) return false;
    }
    if (filter.readiness !== "all") {
      const readiness = readinessMap.get(task.id);
      const isBlocked = readiness ? !readiness.ready : task.blockedByTaskIds.length > 0;
      if (filter.readiness === "blocked" && !isBlocked) return false;
      if (filter.readiness === "ready" && isBlocked) return false;
    }
    if (query.length > 0) {
      const haystack = [
        task.title,
        task.descriptionMd,
        task.assigneeLogin ?? "",
        task.repo ?? "",
        ...task.labels,
        ...Object.values(task.customFields).map((value) => (value === null ? "" : String(value))),
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

function compareNullableDate(
  a: string | null,
  b: string | null,
  direction: BoardSortDirection,
): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return direction === "asc" ? a.localeCompare(b) : b.localeCompare(a);
}

function compareNullableNumber(
  a: number | null,
  b: number | null,
  direction: BoardSortDirection,
): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return direction === "asc" ? a - b : b - a;
}

export function sortTasks(
  tasks: ReadonlyArray<BoardTask>,
  sortField: BoardSortField,
  direction: BoardSortDirection,
): ReadonlyArray<BoardTask> {
  const factor = direction === "asc" ? 1 : -1;
  return [...tasks].sort((a, b) => {
    let cmp = 0;
    switch (sortField) {
      case "manual":
        cmp = compareOrderStrings(a.order, b.order) * factor;
        break;
      case "priority":
        cmp = (PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]) * factor;
        break;
      case "dueDate":
        cmp = compareNullableDate(a.dueDate, b.dueDate, direction);
        break;
      case "startDate":
        cmp = compareNullableDate(a.startDate, b.startDate, direction);
        break;
      case "title":
        cmp = a.title.localeCompare(b.title, undefined, { sensitivity: "base" }) * factor;
        break;
      case "updatedAt":
        cmp = a.updatedAt.localeCompare(b.updatedAt) * factor;
        break;
      case "createdAt":
        cmp = a.createdAt.localeCompare(b.createdAt) * factor;
        break;
      case "estimateMinutes":
        cmp = compareNullableNumber(a.estimateMinutes, b.estimateMinutes, direction);
        break;
    }
    if (cmp !== 0) return cmp;
    return compareOrderStrings(a.order, b.order);
  });
}

export function groupTasks(
  tasks: ReadonlyArray<BoardTask>,
  columns: ReadonlyArray<BoardColumn>,
  groupBy: BoardGroupBy,
): ReadonlyArray<BoardTaskGroup> {
  if (groupBy === "none") {
    return [{ key: "all", kind: "none", label: "all", tasks }];
  }

  if (groupBy === "column") {
    const orderedColumns = sortColumnsByOrder(columns);
    const byColumn = new Map<BoardColumnId, Array<BoardTask>>();
    for (const column of orderedColumns) byColumn.set(column.id, []);
    for (const task of tasks) {
      const bucket = byColumn.get(task.columnId);
      if (bucket) bucket.push(task);
    }
    return orderedColumns.map((column) => ({
      key: column.id,
      kind: "column" as const,
      label: column.name,
      color: column.color,
      columnId: column.id,
      tasks: byColumn.get(column.id) ?? [],
    }));
  }

  if (groupBy === "priority") {
    const byPriority = new Map<typeof BoardPriority.Type, Array<BoardTask>>();
    for (const priority of BOARD_PRIORITIES) byPriority.set(priority, []);
    for (const task of tasks) byPriority.get(task.priority)?.push(task);
    return BOARD_PRIORITIES.filter((priority) => (byPriority.get(priority)?.length ?? 0) > 0).map(
      (priority) => ({
        key: priority,
        kind: "priority" as const,
        label: priority,
        tasks: byPriority.get(priority) ?? [],
      }),
    );
  }

  if (groupBy === "assignee") {
    const byAssignee = new Map<string, Array<BoardTask>>();
    for (const task of tasks) {
      const key = task.assigneeLogin ?? "__unassigned__";
      const list = byAssignee.get(key) ?? [];
      list.push(task);
      byAssignee.set(key, list);
    }
    const keys = [...byAssignee.keys()].sort((a, b) => {
      if (a === "__unassigned__") return 1;
      if (b === "__unassigned__") return -1;
      return a.localeCompare(b);
    });
    return keys.map((key) => ({
      key,
      kind: "assignee" as const,
      label: key,
      tasks: byAssignee.get(key) ?? [],
    }));
  }

  if (groupBy === "label") {
    const byLabel = new Map<string, Array<BoardTask>>();
    for (const task of tasks) {
      if (task.labels.length === 0) {
        const list = byLabel.get("__unlabeled__") ?? [];
        list.push(task);
        byLabel.set("__unlabeled__", list);
      } else {
        for (const label of task.labels) {
          const list = byLabel.get(label) ?? [];
          list.push(task);
          byLabel.set(label, list);
        }
      }
    }
    const keys = [...byLabel.keys()].sort((a, b) => {
      if (a === "__unlabeled__") return 1;
      if (b === "__unlabeled__") return -1;
      return a.localeCompare(b);
    });
    return keys.map((key) => ({
      key,
      kind: "label" as const,
      label: key,
      tasks: byLabel.get(key) ?? [],
    }));
  }

  const byState = new Map<ExecutionState, Array<BoardTask>>();
  for (const task of tasks) {
    const list = byState.get(task.executionState) ?? [];
    list.push(task);
    byState.set(task.executionState, list);
  }
  return [...byState.entries()].map(([state, items]) => ({
    key: state,
    kind: "executionState" as const,
    label: state,
    tasks: items,
  }));
}

export function computeColumnDropTarget(
  columns: ReadonlyArray<BoardColumn>,
  activeColumnId: BoardColumnId,
  overColumnId: BoardColumnId,
): { readonly beforeColumnId: BoardColumnId | undefined } | null {
  if (activeColumnId === overColumnId) return null;
  const ordered = sortColumnsByOrder(columns);
  const activeIndex = ordered.findIndex((c) => c.id === activeColumnId);
  const overIndex = ordered.findIndex((c) => c.id === overColumnId);
  if (activeIndex < 0 || overIndex < 0) return null;
  const withoutActive = ordered.filter((c) => c.id !== activeColumnId);
  const targetIndex = activeIndex < overIndex ? overIndex : overIndex;
  const before = withoutActive[targetIndex];
  return { beforeColumnId: before?.id };
}

export function computeAdjacentColumnTarget(
  columns: ReadonlyArray<BoardColumn>,
  columnId: BoardColumnId,
  direction: "left" | "right",
): { readonly beforeColumnId: BoardColumnId | undefined } | null {
  const ordered = sortColumnsByOrder(columns);
  const index = ordered.findIndex((c) => c.id === columnId);
  if (index < 0) return null;
  if (direction === "left") {
    if (index === 0) return null;
    return { beforeColumnId: ordered[index - 1]?.id };
  }
  if (index >= ordered.length - 1) return null;
  return { beforeColumnId: ordered[index + 2]?.id };
}

export function computeTaskDropTarget(
  tasks: ReadonlyArray<BoardTask>,
  activeTaskId: BoardTaskId,
  targetColumnId: BoardColumnId,
  overTaskId: BoardTaskId | null,
): { readonly columnId: BoardColumnId; readonly beforeTaskId: BoardTaskId | undefined } | null {
  const activeTask = tasks.find((t) => t.id === activeTaskId);
  if (!activeTask) return null;
  if (overTaskId === activeTaskId) return null;

  const columnTasks = sortTasksByOrder(
    tasks.filter((t) => t.columnId === targetColumnId && t.id !== activeTaskId),
  );

  if (overTaskId === null) {
    if (activeTask.columnId === targetColumnId) {
      const currentColumnTasks = sortTasksByOrder(
        tasks.filter((t) => t.columnId === targetColumnId),
      );
      if (currentColumnTasks.at(-1)?.id === activeTaskId) return null;
    }
    return { columnId: targetColumnId, beforeTaskId: undefined };
  }

  const overIndexInTarget = columnTasks.findIndex((t) => t.id === overTaskId);
  if (overIndexInTarget < 0) {
    return { columnId: targetColumnId, beforeTaskId: undefined };
  }

  if (activeTask.columnId === targetColumnId) {
    const fullColumn = sortTasksByOrder(tasks.filter((t) => t.columnId === targetColumnId));
    const activeFullIndex = fullColumn.findIndex((t) => t.id === activeTaskId);
    const overFullIndex = fullColumn.findIndex((t) => t.id === overTaskId);
    if (activeFullIndex < overFullIndex) {
      const afterOver = columnTasks[overIndexInTarget + 1];
      return { columnId: targetColumnId, beforeTaskId: afterOver?.id };
    }
  }

  return { columnId: targetColumnId, beforeTaskId: overTaskId };
}

export function computeAdjacentTaskTarget(
  tasks: ReadonlyArray<BoardTask>,
  taskId: BoardTaskId,
  direction: "up" | "down",
): { readonly columnId: BoardColumnId; readonly beforeTaskId: BoardTaskId | undefined } | null {
  const task = tasks.find((t) => t.id === taskId);
  if (!task) return null;
  const columnTasks = sortTasksByOrder(tasks.filter((t) => t.columnId === task.columnId));
  const index = columnTasks.findIndex((t) => t.id === taskId);
  if (index < 0) return null;
  if (direction === "up") {
    if (index === 0) return null;
    return { columnId: task.columnId, beforeTaskId: columnTasks[index - 1]?.id };
  }
  if (index >= columnTasks.length - 1) return null;
  return { columnId: task.columnId, beforeTaskId: columnTasks[index + 2]?.id };
}

export function columnWipStatus(
  taskCount: number,
  wipLimit: number | null,
): "normal" | "at-limit" | "over-limit" {
  if (wipLimit === null) return "normal";
  if (taskCount > wipLimit) return "over-limit";
  if (taskCount === wipLimit) return "at-limit";
  return "normal";
}

export function subtasksForTask(
  tasks: ReadonlyArray<BoardTask>,
  parentTaskId: BoardTaskId,
): ReadonlyArray<BoardTask> {
  return sortTasksByOrder(tasks.filter((task) => task.parentTaskId === parentTaskId));
}

export function wouldCreateDependencyCycle(
  tasks: ReadonlyArray<BoardTask>,
  taskId: BoardTaskId,
  blockedByTaskId: BoardTaskId,
): boolean {
  if (taskId === blockedByTaskId) return true;
  const byId = new Map<BoardTaskId, BoardTask>();
  for (const task of tasks) byId.set(task.id, task);
  const visited = new Set<BoardTaskId>();
  const stack: Array<BoardTaskId> = [blockedByTaskId];
  while (stack.length > 0) {
    const current = stack.pop()!;
    if (current === taskId) return true;
    if (visited.has(current)) continue;
    visited.add(current);
    const node = byId.get(current);
    if (!node) continue;
    for (const dep of node.blockedByTaskIds) {
      stack.push(dep);
    }
  }
  return false;
}

export function collectBoardLabels(tasks: ReadonlyArray<BoardTask>): ReadonlyArray<string> {
  const labels = new Set<string>();
  for (const task of tasks) {
    for (const label of task.labels) labels.add(label);
  }
  return [...labels].sort((a, b) => a.localeCompare(b));
}

export function collectBoardAssignees(tasks: ReadonlyArray<BoardTask>): ReadonlyArray<string> {
  const assignees = new Set<string>();
  for (const task of tasks) {
    if (task.assigneeLogin) assignees.add(task.assigneeLogin);
  }
  return [...assignees].sort((a, b) => a.localeCompare(b));
}

export function sortBoardsForSwitcher(boards: ReadonlyArray<Board>): ReadonlyArray<Board> {
  return [...boards].sort((a, b) => {
    const aArchived = a.archivedAt !== null ? 1 : 0;
    const bArchived = b.archivedAt !== null ? 1 : 0;
    if (aArchived !== bArchived) return aArchived - bArchived;
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    if (a.favorite !== b.favorite) return a.favorite ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });
}

export function formatEstimateMinutes(minutes: number | null): string {
  if (minutes === null || minutes <= 0) return "";
  const hours = Math.floor(minutes / 60);
  const rem = minutes % 60;
  if (hours === 0) return `${rem}m`;
  if (rem === 0) return `${hours}h`;
  return `${hours}h ${rem}m`;
}

const DAY_MS = 86_400_000;

function parseDateOnlyUtc(value: string): number {
  const [year, month, day] = value.split("-").map(Number);
  return Date.UTC(year ?? 1970, (month ?? 1) - 1, day ?? 1);
}

function formatTickLabel(ms: number, zoom: RoadmapZoom): string {
  const date = new Date(ms);
  const months = [
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
  ];
  const month = months[date.getUTCMonth()] ?? "";
  if (zoom === "month") {
    return `${month} ${date.getUTCFullYear()}`;
  }
  return `${month} ${date.getUTCDate()}`;
}

export function computeRoadmapLayout(
  tasks: ReadonlyArray<BoardTask>,
  zoom: RoadmapZoom,
  nowMs: number,
): RoadmapLayout {
  const scheduled: Array<{
    task: BoardTask;
    startMs: number;
    endMs: number;
    hasStart: boolean;
    hasDue: boolean;
  }> = [];
  const unscheduled: Array<BoardTask> = [];

  for (const task of tasks) {
    if (task.startDate === null && task.dueDate === null) {
      unscheduled.push(task);
      continue;
    }
    const rawStart = task.startDate !== null ? parseDateOnlyUtc(task.startDate) : null;
    const rawDue = task.dueDate !== null ? parseDateOnlyUtc(task.dueDate) : null;
    const startMs = rawStart ?? (rawDue as number);
    const endBase = rawDue ?? (rawStart as number);
    const endMs = Math.max(startMs, endBase) + DAY_MS;
    scheduled.push({
      task,
      startMs,
      endMs,
      hasStart: rawStart !== null,
      hasDue: rawDue !== null,
    });
  }

  const todayUtc = Math.floor(nowMs / DAY_MS) * DAY_MS;
  const paddingDays = zoom === "day" ? 3 : zoom === "week" ? 7 : 14;
  const minSpanDays = zoom === "day" ? 14 : zoom === "week" ? 42 : 120;

  let minMs = scheduled.length > 0 ? Math.min(...scheduled.map((s) => s.startMs)) : todayUtc;
  let maxMs = scheduled.length > 0 ? Math.max(...scheduled.map((s) => s.endMs)) : todayUtc + DAY_MS;
  minMs -= paddingDays * DAY_MS;
  maxMs += paddingDays * DAY_MS;
  if (maxMs - minMs < minSpanDays * DAY_MS) {
    maxMs = minMs + minSpanDays * DAY_MS;
  }

  const totalSpan = Math.max(DAY_MS, maxMs - minMs);
  const clampPct = (value: number) => Math.max(0, Math.min(100, value));

  const stepDays = zoom === "day" ? 2 : zoom === "week" ? 7 : 30;
  const ticks: Array<RoadmapTick> = [];
  for (let cursor = minMs; cursor <= maxMs; cursor += stepDays * DAY_MS) {
    const leftPct = clampPct(((cursor - minMs) / totalSpan) * 100);
    ticks.push({ label: formatTickLabel(cursor, zoom), leftPct });
  }

  const todayPct =
    todayUtc >= minMs && todayUtc <= maxMs
      ? clampPct(((todayUtc - minMs) / totalSpan) * 100)
      : null;

  const items: Array<RoadmapItemLayout> = scheduled
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs)
    .map((entry) => {
      const leftPct = clampPct(((entry.startMs - minMs) / totalSpan) * 100);
      const rawWidth = ((entry.endMs - entry.startMs) / totalSpan) * 100;
      const widthPct = Math.max(1.5, Math.min(100 - leftPct, rawWidth));
      return {
        ...entry,
        leftPct,
        widthPct,
      };
    });

  return {
    rangeStartMs: minMs,
    rangeEndMs: maxMs,
    todayPct,
    ticks,
    items,
    unscheduled,
  };
}

const BOARD_VIEW_PREFS_STORAGE_PREFIX = "venator:boards:view-prefs:";

export function readStoredBoardViewState(
  boardId: string,
  fallbackView: BoardViewMode,
): BoardViewState | null {
  try {
    const raw = localStorage.getItem(`${BOARD_VIEW_PREFS_STORAGE_PREFIX}${boardId}`);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    const record = parsed as Record<string, unknown>;
    const view: BoardViewMode =
      record.view === "kanban" ||
      record.view === "table" ||
      record.view === "list" ||
      record.view === "roadmap"
        ? record.view
        : fallbackView;
    const prefs = record.prefs as typeof BoardViewPrefs.Type | undefined;
    return prefsToViewState(prefs, view);
  } catch {
    return null;
  }
}

export function writeStoredBoardViewState(boardId: string, state: BoardViewState): void {
  try {
    localStorage.setItem(
      `${BOARD_VIEW_PREFS_STORAGE_PREFIX}${boardId}`,
      JSON.stringify({ view: state.view, prefs: viewStateToPrefs(state) }),
    );
  } catch {}
}

export const ACTIVE_EXECUTION_STATES: ReadonlySet<ExecutionState> = new Set([
  "queued",
  "running",
  "waiting-approval",
  "waiting-input",
  "blocked-by-dependency",
]);

export function isTaskExecutionActive(state: ExecutionState): boolean {
  return ACTIVE_EXECUTION_STATES.has(state);
}

export function canRetryTaskExecution(state: ExecutionState): boolean {
  return (
    state === "failed" ||
    state === "cancelled" ||
    state === "awaiting-review" ||
    state === "completed" ||
    state === "paused"
  );
}

export function isTaskInDoneColumn(board: Board, task: BoardTask): boolean {
  const column = board.columns.find((col) => col.id === task.columnId);
  return column?.role === "done";
}

export function selectReadyRunnableTasks(
  board: Board,
  tasks: ReadonlyArray<BoardTask>,
  readinessMap: ReadonlyMap<BoardTaskId, BoardReadinessEntry>,
): ReadonlyArray<BoardTask> {
  const doneColumnIds = new Set(
    board.columns.filter((col) => col.role === "done").map((col) => col.id),
  );
  return tasks.filter((task) => {
    if (doneColumnIds.has(task.columnId)) return false;
    if (task.executionState !== "idle") return false;
    const entry = readinessMap.get(task.id);
    return entry ? entry.ready : task.blockedByTaskIds.length === 0;
  });
}

export function formatShortCommitSha(sha: string): string {
  const trimmed = sha.trim();
  return trimmed.length > 8 ? trimmed.slice(0, 8) : trimmed;
}

export const BOARD_AUTO_SYNC_INTERVAL_OPTIONS: ReadonlyArray<number> = [
  60_000, 300_000, 900_000, 1_800_000, 3_600_000,
];

export function syncModeForBoardSource(source: Board["source"]): BoardSyncMode {
  if (source === "github-sync") return "sync";
  if (source === "github-readonly") return "readonly";
  return "import";
}

const CUSTOM_FIELD_CONFLICT_PREFIX = "customField:";

export function parseConflictFieldKey(
  field: string,
  customFields: ReadonlyArray<BoardCustomField>,
): {
  readonly kind: "title" | "descriptionMd" | "status" | "customField" | "unknown";
  readonly customFieldName?: string;
} {
  if (field === "title") return { kind: "title" };
  if (field === "descriptionMd") return { kind: "descriptionMd" };
  if (field === "status") return { kind: "status" };
  if (field.startsWith(CUSTOM_FIELD_CONFLICT_PREFIX)) {
    const fieldId = field.slice(CUSTOM_FIELD_CONFLICT_PREFIX.length) as BoardFieldId;
    const match = customFields.find((entry) => entry.id === fieldId);
    return match ? { kind: "customField", customFieldName: match.name } : { kind: "customField" };
  }
  return { kind: "unknown" };
}

export function formatConflictValue(field: string, value: unknown, board: Board): string | null {
  if (value === null || value === undefined) return null;
  if (field === "status" && typeof value === "string") {
    const optionMap = board.githubLink?.columnOptionMap;
    if (optionMap) {
      for (const [columnId, optionId] of Object.entries(optionMap)) {
        if (optionId === value) {
          const column = board.columns.find((col) => col.id === columnId);
          if (column) return column.name;
        }
      }
    }
    return value.trim().length > 0 ? value : null;
  }
  if (typeof value === "string") {
    return value.length > 0 ? value : null;
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

export function defaultBoardFormScope(
  initialBoard?: Pick<Board, "scope"> | null,
): typeof BoardScope.Type {
  return initialBoard?.scope ?? "personal";
}

export function isBoardScopeValid(
  scope: typeof BoardScope.Type,
  projectId: ProjectId | null,
): boolean {
  return scope !== "workspace" || projectId !== null;
}

export function buildBoardRunConfig(input: {
  readonly modelSelection: ModelSelection;
  readonly runtimeMode: RuntimeMode;
  readonly interactionMode: ProviderInteractionMode;
  readonly usingExistingThread: boolean;
  readonly selectedThreadId: ThreadId | null;
  readonly useWorktree: boolean;
  readonly baseRef: string;
  readonly startFromOrigin: boolean;
  readonly selectedProjectId: ProjectId | null;
  readonly instructions: string;
}): BoardRunConfig {
  const trimmedBaseRef = input.baseRef.trim();
  const trimmedInstructions = input.instructions.trim();
  return {
    modelSelection: input.modelSelection,
    runtimeMode: input.runtimeMode,
    interactionMode: input.interactionMode,
    useWorktree: input.usingExistingThread ? false : input.useWorktree,
    ...(!input.usingExistingThread && input.useWorktree && trimmedBaseRef
      ? { baseRef: trimmedBaseRef }
      : {}),
    ...(!input.usingExistingThread && input.useWorktree && input.startFromOrigin
      ? { startFromOrigin: true }
      : {}),
    ...(!input.usingExistingThread && input.selectedProjectId !== null
      ? { projectId: input.selectedProjectId }
      : {}),
    ...(trimmedInstructions ? { instructions: trimmedInstructions } : {}),
    ...(input.usingExistingThread && input.selectedThreadId !== null
      ? { threadId: input.selectedThreadId }
      : {}),
  };
}
