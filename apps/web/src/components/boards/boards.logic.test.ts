import {
  BoardColumnId,
  BoardFieldId,
  BoardId,
  BoardTaskId,
  PositiveInt,
  ProjectId,
  ProviderInstanceId,
  ThreadId,
  type Board,
  type BoardColumn,
  type BoardTask,
} from "@t3tools/contracts";
import { describe, expect, it } from "vite-plus/test";

import {
  DEFAULT_BOARD_FILTER,
  buildBoardRunConfig,
  buildReadinessMap,
  canRetryTaskExecution,
  columnWipStatus,
  computeAdjacentColumnTarget,
  computeAdjacentTaskTarget,
  computeColumnDropTarget,
  computeRoadmapLayout,
  computeTaskDropTarget,
  defaultBoardFormScope,
  defaultBoardViewState,
  filterTasks,
  formatConflictValue,
  formatEstimateMinutes,
  formatShortCommitSha,
  groupTasks,
  isBoardScopeValid,
  isTaskExecutionActive,
  isTaskInDoneColumn,
  parseConflictFieldKey,
  prefsToViewState,
  selectReadyRunnableTasks,
  sortBoardsForSwitcher,
  sortColumnsByOrder,
  sortTasks,
  syncModeForBoardSource,
  viewStateToPrefs,
  wouldCreateDependencyCycle,
} from "./boards.logic";

const BOARD_ID = BoardId.make("00000000-0000-4000-8000-000000000001");
const COL_TODO = BoardColumnId.make("00000000-0000-4000-8000-000000000011");
const COL_PROGRESS = BoardColumnId.make("00000000-0000-4000-8000-000000000012");
const COL_DONE = BoardColumnId.make("00000000-0000-4000-8000-000000000013");

const TASK_1 = BoardTaskId.make("00000000-0000-4000-8000-000000000101");
const TASK_2 = BoardTaskId.make("00000000-0000-4000-8000-000000000102");
const TASK_3 = BoardTaskId.make("00000000-0000-4000-8000-000000000103");

const FIELD_TEAM = BoardFieldId.make("00000000-0000-4000-8000-000000000201");

function makeColumn(
  overrides: Partial<BoardColumn> & { id: BoardColumnId; name: string; order: string },
): BoardColumn {
  return {
    boardId: BOARD_ID,
    color: "#3b82f6",
    wipLimit: null,
    collapsed: false,
    role: "custom",
    ...overrides,
  };
}

function makeTask(
  overrides: Partial<BoardTask> & {
    id: BoardTaskId;
    title: string;
    columnId: BoardColumnId;
    order: string;
  },
): BoardTask {
  return {
    boardId: BOARD_ID,
    descriptionMd: "",
    priority: "none",
    labels: [],
    assigneeLogin: null,
    assignedAgent: null,
    projectId: null,
    repo: null,
    startDate: null,
    dueDate: null,
    estimateMinutes: null,
    parentTaskId: null,
    checklist: [],
    blockedByTaskIds: [],
    references: [],
    customFields: {},
    links: { threadIds: [], commits: [], pullRequests: [] },
    executionState: "idle",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    version: PositiveInt.make(1),
    ...overrides,
  };
}

function makeBoard(overrides: Partial<Board> & { id: BoardId; name: string }): Board {
  return {
    description: "",
    icon: "",
    color: "#3b82f6",
    scope: "workspace",
    projectId: null,
    pinned: false,
    favorite: false,
    archivedAt: null,
    columns: [],
    defaultView: "kanban",
    viewPrefs: {},
    executionMapping: {},
    source: "native",
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
    version: PositiveInt.make(1),
    ...overrides,
  };
}

describe("boards.logic", () => {
  const columns = [
    makeColumn({ id: COL_DONE, name: "Done", order: "3", role: "done" }),
    makeColumn({ id: COL_TODO, name: "To Do", order: "1", role: "todo" }),
    makeColumn({
      id: COL_PROGRESS,
      name: "In Progress",
      order: "2",
      role: "in-progress",
      wipLimit: PositiveInt.make(2),
    }),
  ];

  const tasks = [
    makeTask({
      id: TASK_1,
      title: "Build kanban drag and drop",
      columnId: COL_TODO,
      order: "1",
      priority: "urgent",
      labels: ["ui", "dnd"],
      assigneeLogin: "alice",
      startDate: "2026-12-01",
      dueDate: "2026-12-10",
      estimateMinutes: 90,
      customFields: { [FIELD_TEAM]: "frontend" },
    }),
    makeTask({
      id: TASK_2,
      title: "Wire GitHub import",
      columnId: COL_PROGRESS,
      order: "2",
      priority: "high",
      labels: ["github"],
      assigneeLogin: "bob",
      blockedByTaskIds: [TASK_1],
      dueDate: "2026-12-05",
      estimateMinutes: 120,
    }),
    makeTask({
      id: TASK_3,
      title: "Write subtask",
      columnId: COL_TODO,
      order: "3",
      priority: "low",
      parentTaskId: TASK_1,
      blockedByTaskIds: [TASK_2],
    }),
  ];

  it("filters by query, labels, priority, readiness, and subtasks", () => {
    const readiness = buildReadinessMap([
      { taskId: TASK_1, ready: true, unresolved: [] },
      { taskId: TASK_2, ready: false, unresolved: [TASK_1] },
      { taskId: TASK_3, ready: false, unresolved: [TASK_2] },
    ]);

    expect(
      filterTasks(tasks, { ...DEFAULT_BOARD_FILTER, query: "frontend" }, readiness).map(
        (t) => t.id,
      ),
    ).toEqual([TASK_1]);

    expect(
      filterTasks(tasks, { ...DEFAULT_BOARD_FILTER, readiness: "blocked" }, readiness).map(
        (t) => t.id,
      ),
    ).toEqual([TASK_2, TASK_3]);

    expect(
      filterTasks(tasks, { ...DEFAULT_BOARD_FILTER, showSubtasks: false }, readiness).map(
        (t) => t.id,
      ),
    ).toEqual([TASK_1, TASK_2]);

    expect(
      filterTasks(
        tasks,
        { ...DEFAULT_BOARD_FILTER, priorities: ["urgent", "high"], labels: ["github"] },
        readiness,
      ).map((t) => t.id),
    ).toEqual([TASK_2]);
  });

  it("sorts tasks by priority, due date, and manual order", () => {
    expect(sortTasks(tasks, "priority", "desc").map((t) => t.id)).toEqual([TASK_1, TASK_2, TASK_3]);
    expect(sortTasks(tasks, "dueDate", "asc").map((t) => t.id)).toEqual([TASK_2, TASK_1, TASK_3]);
    expect(sortTasks(tasks, "manual", "asc").map((t) => t.id)).toEqual([TASK_1, TASK_2, TASK_3]);
  });

  it("groups tasks by column in column order and by priority", () => {
    const byColumn = groupTasks(tasks, columns, "column");
    expect(byColumn.map((g) => g.label)).toEqual(["To Do", "In Progress", "Done"]);
    expect(byColumn[0]?.tasks.map((t) => t.id)).toEqual([TASK_1, TASK_3]);

    const byPriority = groupTasks(tasks, columns, "priority");
    expect(byPriority.map((g) => g.key)).toEqual(["urgent", "high", "low"]);
  });

  it("computes column and task drag-and-drop and keyboard move targets", () => {
    expect(sortColumnsByOrder(columns).map((c) => c.id)).toEqual([
      COL_TODO,
      COL_PROGRESS,
      COL_DONE,
    ]);
    expect(computeColumnDropTarget(columns, COL_TODO, COL_DONE)).toEqual({
      beforeColumnId: undefined,
    });
    expect(computeColumnDropTarget(columns, COL_DONE, COL_TODO)).toEqual({
      beforeColumnId: COL_TODO,
    });
    expect(computeAdjacentColumnTarget(columns, COL_TODO, "left")).toBeNull();
    expect(computeAdjacentColumnTarget(columns, COL_TODO, "right")).toEqual({
      beforeColumnId: COL_DONE,
    });

    expect(computeTaskDropTarget(tasks, TASK_1, COL_TODO, TASK_3)).toEqual({
      columnId: COL_TODO,
      beforeTaskId: undefined,
    });
    expect(computeTaskDropTarget(tasks, TASK_2, COL_TODO, TASK_1)).toEqual({
      columnId: COL_TODO,
      beforeTaskId: TASK_1,
    });
    expect(computeAdjacentTaskTarget(tasks, TASK_1, "down")).toEqual({
      columnId: COL_TODO,
      beforeTaskId: undefined,
    });
    expect(computeAdjacentTaskTarget(tasks, TASK_1, "up")).toBeNull();
  });

  it("detects dependency cycles and computes WIP status", () => {
    expect(wouldCreateDependencyCycle(tasks, TASK_1, TASK_3)).toBe(true);
    expect(wouldCreateDependencyCycle(tasks, TASK_1, TASK_1)).toBe(true);
    expect(wouldCreateDependencyCycle(tasks, TASK_3, TASK_1)).toBe(false);

    expect(columnWipStatus(1, 2)).toBe("normal");
    expect(columnWipStatus(2, 2)).toBe("at-limit");
    expect(columnWipStatus(3, 2)).toBe("over-limit");
    expect(columnWipStatus(5, null)).toBe("normal");
  });

  it("round-trips view state through BoardViewPrefs", () => {
    const initial = {
      ...defaultBoardViewState("table"),
      groupBy: "priority" as const,
      sortField: "dueDate" as const,
      sortDirection: "desc" as const,
      filter: {
        ...DEFAULT_BOARD_FILTER,
        query: "import",
        priorities: ["high" as const],
        readiness: "blocked" as const,
        showSubtasks: false,
      },
    };
    const prefs = viewStateToPrefs(initial);
    expect(prefsToViewState(prefs, "table")).toEqual(initial);
  });

  it("computes roadmap bar positions and separates unscheduled tasks", () => {
    const nowMs = Date.UTC(2026, 11, 6);
    const layout = computeRoadmapLayout(tasks, "week", nowMs);
    expect(layout.items.map((i) => i.task.id)).toEqual([TASK_1, TASK_2]);
    expect(layout.unscheduled.map((t) => t.id)).toEqual([TASK_3]);
    expect(layout.todayPct).not.toBeNull();
    expect(layout.items[0]!.widthPct).toBeGreaterThan(layout.items[1]!.widthPct);
    expect(layout.ticks.length).toBeGreaterThan(2);
  });

  it("sorts boards by active, pinned, favorite, and recency and formats estimates", () => {
    const b1 = makeBoard({
      id: BoardId.make("00000000-0000-4000-8000-000000000002"),
      name: "Archived",
      archivedAt: "2026-10-05T00:00:00.000Z",
      pinned: true,
    });
    const b2 = makeBoard({
      id: BoardId.make("00000000-0000-4000-8000-000000000003"),
      name: "Pinned",
      pinned: true,
    });
    const b3 = makeBoard({
      id: BoardId.make("00000000-0000-4000-8000-000000000004"),
      name: "Favorite",
      favorite: true,
    });
    const b4 = makeBoard({
      id: BoardId.make("00000000-0000-4000-8000-000000000005"),
      name: "Regular",
    });

    expect(sortBoardsForSwitcher([b1, b4, b3, b2]).map((b) => b.name)).toEqual([
      "Pinned",
      "Favorite",
      "Regular",
      "Archived",
    ]);
    expect(formatEstimateMinutes(90)).toBe("1h 30m");
    expect(formatEstimateMinutes(60)).toBe("1h");
    expect(formatEstimateMinutes(25)).toBe("25m");
    expect(formatEstimateMinutes(null)).toBe("");
  });

  it("identifies runnable ready tasks, execution states, and commit shas", () => {
    const board = makeBoard({ id: BOARD_ID, name: "Exec Board", columns });
    const doneTask = makeTask({
      id: BoardTaskId.make("00000000-0000-4000-8000-000000000104"),
      title: "Already done",
      columnId: COL_DONE,
      order: "4",
    });
    const runningTask = makeTask({
      id: BoardTaskId.make("00000000-0000-4000-8000-000000000105"),
      title: "Currently running",
      columnId: COL_PROGRESS,
      order: "5",
      executionState: "running",
    });
    const readiness = buildReadinessMap([
      { taskId: TASK_1, ready: true, unresolved: [] },
      { taskId: TASK_2, ready: false, unresolved: [TASK_1] },
      { taskId: TASK_3, ready: false, unresolved: [TASK_2] },
      { taskId: doneTask.id, ready: true, unresolved: [] },
      { taskId: runningTask.id, ready: true, unresolved: [] },
    ]);

    expect(
      selectReadyRunnableTasks(board, [...tasks, doneTask, runningTask], readiness).map(
        (t) => t.id,
      ),
    ).toEqual([TASK_1]);

    expect(isTaskExecutionActive("running")).toBe(true);
    expect(isTaskExecutionActive("waiting-approval")).toBe(true);
    expect(isTaskExecutionActive("awaiting-review")).toBe(false);
    expect(canRetryTaskExecution("failed")).toBe(true);
    expect(canRetryTaskExecution("cancelled")).toBe(true);
    expect(canRetryTaskExecution("awaiting-review")).toBe(true);
    expect(canRetryTaskExecution("running")).toBe(false);
    expect(isTaskInDoneColumn(board, doneTask)).toBe(true);
    expect(isTaskInDoneColumn(board, tasks[0]!)).toBe(false);
    expect(formatShortCommitSha("abcdef1234567890")).toBe("abcdef12");
  });

  it("parses and formats GitHub sync conflict fields and status values", () => {
    const board = makeBoard({
      id: BOARD_ID,
      name: "Synced Board",
      source: "github-sync",
      columns,
      githubLink: {
        accountId: "github.com",
        owner: "acme",
        projectId: "PVT_1",
        number: PositiveInt.make(4),
        url: "https://github.com/orgs/acme/projects/4",
        columnOptionMap: {
          [COL_TODO]: "opt_todo",
          [COL_PROGRESS]: "opt_prog",
        },
      },
    });
    const customFields = [
      { id: FIELD_TEAM, boardId: BOARD_ID, name: "Team", type: "text" as const, options: [] },
    ];

    expect(syncModeForBoardSource("github-sync")).toBe("sync");
    expect(syncModeForBoardSource("github-readonly")).toBe("readonly");
    expect(syncModeForBoardSource("github-import")).toBe("import");

    expect(parseConflictFieldKey("title", customFields)).toEqual({ kind: "title" });
    expect(parseConflictFieldKey("descriptionMd", customFields)).toEqual({
      kind: "descriptionMd",
    });
    expect(parseConflictFieldKey("status", customFields)).toEqual({ kind: "status" });
    expect(parseConflictFieldKey(`customField:${FIELD_TEAM}`, customFields)).toEqual({
      kind: "customField",
      customFieldName: "Team",
    });

    expect(formatConflictValue("status", "opt_prog", board)).toBe("In Progress");
    expect(formatConflictValue("title", "New title", board)).toBe("New title");
    expect(formatConflictValue("title", "", board)).toBeNull();
    expect(formatConflictValue("descriptionMd", null, board)).toBeNull();
  });

  it("defaults new board scope to personal and requires a project for workspace scope", () => {
    const projectId = ProjectId.make("project-1");
    expect(defaultBoardFormScope()).toBe("personal");
    expect(defaultBoardFormScope(null)).toBe("personal");
    expect(defaultBoardFormScope({ scope: "workspace" })).toBe("workspace");
    expect(isBoardScopeValid("personal", null)).toBe(true);
    expect(isBoardScopeValid("global", null)).toBe(true);
    expect(isBoardScopeValid("workspace", null)).toBe(false);
    expect(isBoardScopeValid("workspace", projectId)).toBe(true);
  });

  it("forwards startFromOrigin for new worktree runs and strips worktree options for existing threads", () => {
    const modelSelection = {
      instanceId: ProviderInstanceId.make("codex"),
      model: "gpt-5",
    };
    const projectId = ProjectId.make("project-1");
    const threadId = ThreadId.make("thread-existing");

    const newWorktree = buildBoardRunConfig({
      modelSelection,
      runtimeMode: "auto-accept-edits",
      interactionMode: "default",
      usingExistingThread: false,
      selectedThreadId: threadId,
      useWorktree: true,
      baseRef: " origin/main ",
      startFromOrigin: true,
      selectedProjectId: projectId,
      instructions: " Run tests ",
    });
    expect(newWorktree).toEqual({
      modelSelection,
      runtimeMode: "auto-accept-edits",
      interactionMode: "default",
      useWorktree: true,
      baseRef: "origin/main",
      startFromOrigin: true,
      projectId,
      instructions: "Run tests",
    });

    const existingThread = buildBoardRunConfig({
      modelSelection,
      runtimeMode: "approval-required",
      interactionMode: "plan",
      usingExistingThread: true,
      selectedThreadId: threadId,
      useWorktree: true,
      baseRef: "origin/main",
      startFromOrigin: true,
      selectedProjectId: projectId,
      instructions: "",
    });
    expect(existingThread).toEqual({
      modelSelection,
      runtimeMode: "approval-required",
      interactionMode: "plan",
      useWorktree: false,
      threadId,
    });
  });
});
