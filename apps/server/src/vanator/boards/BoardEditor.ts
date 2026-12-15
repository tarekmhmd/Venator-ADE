import {
  BoardId,
  BoardColumnId,
  BoardTaskId,
  BoardTemplateId,
  BoardFilterId,
  BoardFieldId,
  BoardError,
  type Board,
  type BoardInput,
  type BoardTask,
  type BoardColumn,
  type BoardDetail,
  type BoardTaskDraft,
  type BoardTaskPatch,
  type BoardCustomField,
  type BoardActivity,
} from "@t3tools/contracts";
import * as SecureRandom from "effect/crypto/SecureRandom";
import * as Struct from "effect/Struct";
import { orderBetween } from "./order.ts";

const defaults = [
  ["Backlog", "backlog", "#64748b"],
  ["To Do", "todo", "#3b82f6"],
  ["In Progress", "in-progress", "#eab308"],
  ["In Review", "review", "#a855f7"],
  ["Blocked", "blocked", "#ef4444"],
  ["Done", "done", "#22c55e"],
] as const;

function fail(reason: BoardError["reason"]): never {
  throw new BoardError({ reason });
}

export function requireItem<T extends { readonly id: string }>(
  items: ReadonlyArray<T>,
  id: string,
) {
  return items.find((item) => item.id === id) ?? fail("not-found");
}
function byOrder(a: { order: string }, b: { order: string }) {
  return a.order < b.order ? -1 : a.order > b.order ? 1 : 0;
}
export function insertionOrder(
  items: ReadonlyArray<{ id: string; order: string }>,
  before?: string,
) {
  const index = before === undefined ? items.length : items.findIndex((item) => item.id === before);
  if (index < 0) fail("invalid-position");
  return orderBetween(items[index - 1]?.order ?? null, items[index]?.order ?? null);
}

export function createBoard(input: BoardInput<"create">, now: string): BoardDetail {
  const id = BoardId.make(SecureRandom.uuidV4Unsafe());
  const columns = defaults.map(([name, role, color], i) => ({
    id: BoardColumnId.make(SecureRandom.uuidV4Unsafe()),
    boardId: id,
    name,
    role,
    color,
    collapsed: false,
    wipLimit: null,
    order: String(i + 1),
  }));
  const board: Board = {
    description: "",
    icon: "",
    color: "#64748b",
    scope: "personal",
    projectId: null,
    pinned: false,
    favorite: false,
    defaultView: "kanban",
    viewPrefs: {},
    ...input,
    id,
    columns,
    executionMapping: { running: columns[2]!.id, "awaiting-review": columns[3]!.id },
    source: "native",
    archivedAt: null,
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
  return { board, tasks: [], templates: [], customFields: [], savedFilters: [] };
}

function cloneFields(fields: ReadonlyArray<BoardCustomField>, boardId: BoardId) {
  const ids = new Map<string, BoardFieldId>();
  const customFields = fields.map((f) => {
    const id = BoardFieldId.make(SecureRandom.uuidV4Unsafe());
    ids.set(f.id, id);
    return { ...f, boardId, id };
  });
  const remap = (values: BoardTask["customFields"]) =>
    Object.fromEntries(
      Object.entries(values).map(([id, value]) => [ids.get(id) ?? fail("invalid-field"), value]),
    );
  return { customFields, remap };
}

function detachedTask(task: BoardTask, now: string): BoardTask {
  return {
    ...Struct.omit(task, [
      "githubItemId",
      "githubContentId",
      "githubNodeId",
      "lastSyncedAt",
      "remoteHash",
      "lastRunId",
      "lastThreadId",
      "lastError",
    ]),
    id: BoardTaskId.make(SecureRandom.uuidV4Unsafe()),
    executionState: "idle",
    links: { threadIds: [], commits: [], pullRequests: [] },
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

export function duplicateBoard(detail: BoardDetail, name: string, now: string): BoardDetail {
  const id = BoardId.make(SecureRandom.uuidV4Unsafe());
  const { board } = detail;
  const columns = board.columns.map((c) => ({
    ...c,
    id: BoardColumnId.make(SecureRandom.uuidV4Unsafe()),
    boardId: id,
  }));
  const columnIds = new Map(board.columns.map((c, i) => [c.id, columns[i]!.id]));
  const taskIds = new Map(
    detail.tasks.map((t) => [t.id, BoardTaskId.make(SecureRandom.uuidV4Unsafe())]),
  );
  const fields = cloneFields(detail.customFields, id);
  return {
    board: {
      ...Struct.omit(board, ["githubLink"]),
      id,
      name,
      columns,
      executionMapping: Object.fromEntries(
        Object.entries(board.executionMapping).map(([k, v]) => [k, v ? columnIds.get(v) : null]),
      ),
      pinned: false,
      favorite: false,
      source: "native",
      archivedAt: null,
      createdAt: now,
      updatedAt: now,
      version: 1,
    },
    tasks: detail.tasks.map((t) => ({
      ...detachedTask(t, now),
      id: taskIds.get(t.id)!,
      boardId: id,
      columnId: columnIds.get(t.columnId)!,
      parentTaskId: t.parentTaskId ? taskIds.get(t.parentTaskId)! : null,
      blockedByTaskIds: t.blockedByTaskIds.map((dep) => taskIds.get(dep)!),
      customFields: fields.remap(t.customFields),
    })),
    customFields: fields.customFields,
    templates: detail.templates.map((t) => ({
      ...t,
      id: BoardTemplateId.make(SecureRandom.uuidV4Unsafe()),
      boardId: id,
      task: { ...t.task, customFields: fields.remap(t.task.customFields ?? {}) },
    })),
    savedFilters: detail.savedFilters.map((f) => ({
      ...f,
      id: BoardFilterId.make(SecureRandom.uuidV4Unsafe()),
      boardId: id,
    })),
  };
}

function validateGraph(tasks: ReadonlyArray<BoardTask>, kind: "parent" | "dependency") {
  const pending = new Map<BoardTaskId, number>();
  const edges = new Map<BoardTaskId, BoardTaskId[]>();
  const ready: BoardTaskId[] = [];
  for (const task of tasks) {
    const ids =
      kind === "dependency" ? task.blockedByTaskIds : task.parentTaskId ? [task.parentTaskId] : [];
    if (ids.length === 0) ready.push(task.id);
    pending.set(task.id, ids.length);
    for (const id of ids) {
      const children = edges.get(id) ?? [];
      children.push(task.id);
      edges.set(id, children);
    }
  }
  for (const id of edges.keys())
    if (!pending.has(id)) fail(kind === "parent" ? "invalid-parent" : "invalid-dependency");
  for (const id of ready) {
    for (const child of edges.get(id) ?? []) {
      const remaining = pending.get(child)! - 1;
      pending.set(child, remaining);
      if (remaining === 0) ready.push(child);
    }
  }
  if (ready.length !== tasks.length) fail("cycle");
}

export function validate(detail: BoardDetail) {
  const { board, tasks, customFields, templates } = detail;
  if (board.scope === "workspace" && !board.projectId) fail("invalid-project");
  for (const id of Object.values(board.executionMapping)) {
    if (!id) continue;
    const column = requireItem(board.columns, id);
    if (column.role === "done") fail("invalid-position");
  }
  const fields = new Map<string, BoardCustomField>(customFields.map((f) => [f.id, f]));
  for (const item of [...tasks, ...templates.map((t) => t.task)]) {
    for (const [key, value] of Object.entries(item.customFields ?? {})) {
      const field = fields.get(key);
      if (!field) fail("invalid-field");
      if (value === null) continue;
      if (field.type === "number" ? typeof value !== "number" : typeof value !== "string")
        fail("invalid-field");
      if (
        (field.type === "select" || field.type === "iteration") &&
        !field.options.includes(String(value))
      )
        fail("invalid-field");
      if (field.type === "date" && !/^\d{4}-\d{2}-\d{2}$/.test(String(value)))
        fail("invalid-field");
    }
  }
  validateGraph(tasks, "parent");
  validateGraph(tasks, "dependency");
}

export function readiness({ board, tasks }: BoardDetail) {
  const done = new Set(board.columns.filter((c) => c.role === "done").map((c) => c.id));
  const complete = new Set(tasks.filter((t) => done.has(t.columnId)).map((t) => t.id));
  return tasks.map((t) => {
    const unresolved = t.blockedByTaskIds.filter((id) => !complete.has(id));
    return { taskId: t.id, ready: !complete.has(t.id) && unresolved.length === 0, unresolved };
  });
}

export function newTask(
  draft: BoardTaskDraft,
  columnId: BoardColumnId,
  parentTaskId: BoardTaskId | null,
  editor: BoardEditor,
  before?: BoardTaskId,
): BoardTask {
  const { board, now } = editor;
  return {
    descriptionMd: "",
    labels: [],
    priority: "none",
    assignedAgent: null,
    assigneeLogin: null,
    projectId: board.projectId,
    repo: null,
    startDate: null,
    dueDate: null,
    estimateMinutes: null,
    checklist: [],
    references: [],
    customFields: {},
    ...draft,
    id: BoardTaskId.make(SecureRandom.uuidV4Unsafe()),
    boardId: board.id,
    columnId,
    parentTaskId,
    order: editor.position(columnId, before),
    blockedByTaskIds: [],
    links: { threadIds: [], commits: [], pullRequests: [] },
    executionState: "idle",
    createdAt: now,
    updatedAt: now,
    version: 1,
  };
}

// A draft lives for one transaction. Unchanged rows keep their identity so the
// repository writes only the rows touched by this operation.
export class BoardEditor implements BoardDetail {
  board: Board;
  tasks: BoardDetail["tasks"];
  templates: BoardDetail["templates"];
  customFields: BoardDetail["customFields"];
  savedFilters: BoardDetail["savedFilters"];
  readonly events = new Map<BoardTaskId, BoardActivity["kind"]>();
  readonly now: string;
  constructor(detail: BoardDetail, now: string) {
    this.now = now;
    this.board = { ...detail.board, version: detail.board.version + 1, updatedAt: now };
    this.tasks = detail.tasks;
    this.templates = detail.templates;
    this.savedFilters = detail.savedFilters;
    this.customFields = detail.customFields;
  }
  columns(columns: ReadonlyArray<BoardColumn>) {
    this.board = { ...this.board, columns: columns.toSorted(byOrder) };
  }
  position(columnId: BoardColumnId, before?: BoardTaskId) {
    requireItem(this.board.columns, columnId);
    return insertionOrder(
      this.tasks.filter((t) => t.columnId === columnId).toSorted(byOrder),
      before,
    );
  }
  add(task: BoardTask, kind: BoardActivity["kind"]) {
    this.tasks = [...this.tasks, task];
    this.events.set(task.id, kind);
  }
  change(
    ids: ReadonlyArray<BoardTaskId>,
    patch: BoardTaskPatch | { blockedByTaskIds: ReadonlyArray<BoardTaskId> },
    kind: BoardActivity["kind"] = "updated",
  ) {
    const selected = new Set(ids);
    this.tasks = this.tasks.map((t) => {
      if (!selected.delete(t.id)) return t;
      this.events.set(t.id, kind);
      return { ...t, ...patch, updatedAt: this.now, version: t.version + 1 };
    });
    if (selected.size) fail("not-found");
  }
  move(ids: ReadonlyArray<BoardTaskId>, columnId: BoardColumnId, before?: BoardTaskId) {
    const selected = new Set(ids);
    const moving = new Map(this.tasks.filter((t) => selected.has(t.id)).map((t) => [t.id, t]));
    this.tasks = this.tasks.filter((t) => !selected.has(t.id));
    requireItem(this.board.columns, columnId);
    const others = this.tasks.filter((t) => t.columnId === columnId).toSorted(byOrder);
    let order = insertionOrder(others, before);
    const right = before ? requireItem(others, before).order : null;
    const moved = Array.from(selected, (id) => {
      const task = moving.get(id) ?? fail("not-found");
      this.events.set(id, "moved");
      const result = { ...task, columnId, order, updatedAt: this.now, version: task.version + 1 };
      order = orderBetween(order, right);
      return result;
    });
    this.tasks = [...this.tasks, ...moved];
  }
  remove(ids: ReadonlyArray<BoardTaskId>) {
    const selected = new Set(ids);
    this.tasks = this.tasks
      .filter((t) => {
        if (!selected.has(t.id)) return true;
        this.events.set(t.id, "deleted");
        return false;
      })
      .map((t) => {
        const parentTaskId = t.parentTaskId && selected.has(t.parentTaskId) ? null : t.parentTaskId;
        const blockedByTaskIds = t.blockedByTaskIds.filter((id) => !selected.has(id));
        if (
          t.parentTaskId === parentTaskId &&
          t.blockedByTaskIds.length === blockedByTaskIds.length
        )
          return t;
        this.events.set(t.id, "updated");
        return {
          ...t,
          parentTaskId,
          blockedByTaskIds,
          version: t.version + 1,
          updatedAt: this.now,
        };
      });
    for (const id of selected) if (this.events.get(id) !== "deleted") fail("not-found");
  }
  receive(source: BoardDetail, input: BoardInput<"copyTask">, copy: boolean) {
    const task = requireItem(source.tasks, input.taskId);
    const imported = cloneFields(
      source.customFields.filter((f) => Object.hasOwn(task.customFields, f.id)),
      this.board.id,
    );
    this.customFields = [...this.customFields, ...imported.customFields];
    const base = copy
      ? detachedTask(task, this.now)
      : { ...task, updatedAt: this.now, version: task.version + 1 };
    this.add(
      {
        ...base,
        boardId: this.board.id,
        columnId: input.columnId,
        order: this.position(input.columnId, input.beforeTaskId),
        parentTaskId: null,
        blockedByTaskIds: [],
        customFields: imported.remap(task.customFields),
      },
      copy ? "copied" : "moved",
    );
    return base.id;
  }
  deleteField(id: BoardFieldId) {
    requireItem(this.customFields, id);
    this.customFields = this.customFields.filter((f) => f.id !== id);
    this.tasks = this.tasks.map((t) => {
      if (!Object.hasOwn(t.customFields, id)) return t;
      this.events.set(t.id, "updated");
      return {
        ...t,
        customFields: Struct.omit(t.customFields, [id]),
        version: t.version + 1,
        updatedAt: this.now,
      };
    });
    this.templates = this.templates.map((t) =>
      t.task.customFields
        ? { ...t, task: { ...t.task, customFields: Struct.omit(t.task.customFields, [id]) } }
        : t,
    );
  }
}
